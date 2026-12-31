// Isolated AMP research capture with immutable page checkpoints.
// A failed, rate-limited, or time-limited run retains downloaded raw pages.
// Never touches production services or scanner files.
import {mkdir,lstat,readFile,open,link,unlink,readdir,statfs} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {captureAmpTape,replayAmpTape} from './amp-tape-capture.mjs';
import {M,MAX_PAGES,hash} from './trade-flow-research.mjs';
const MARKET='KRW-AMP',KST=9*3600000,DAY=86400000,DAY_START=Date.parse('2026-12-31T00:00:00+09:00'),DAY_END=DAY_START+DAY;
const LIMIT=48*1024*1024,DEFAULT_CAP=16*1024*1024,PER_PAGE=1024*1024;
const kday=t=>Math.floor((t+KST)/DAY);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function atomicNew(dir,name,x){
 const temp=join(dir,'.pending-'+randomUUID()),dst=join(dir,name),fd=await open(temp,'wx',0o600);
 try{await fd.writeFile(JSON.stringify(x)+'\n');await fd.sync();}finally{await fd.close();}
 try{await link(temp,dst);const d=await open(dir,'r');try{await d.sync();}finally{await d.close();}}finally{await unlink(temp);}
}
async function readPrivate(path,max=2*PER_PAGE){
 const st=await lstat(path);if(!st.isFile()||st.isSymbolicLink()||st.size>max)throw Error('CHECKPOINT_FILE_INVALID');
 return JSON.parse(await readFile(path,'utf8'));
}
const allowed=(url)=>{const u=new URL(url);return u.protocol==='https:'&&u.hostname==='api.bithumb.com'&&!u.username&&!u.password&&!u.port&&!u.hash&&['/v1/candles/minutes/1','/v1/trades/ticks'].includes(u.pathname)&&u.searchParams.get('market')===MARKET;};
async function boundedText(r){
 if(r.body?.getReader){
  const reader=r.body.getReader(),chunks=[];let bytes=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>PER_PAGE){await reader.cancel();throw Error('RESPONSE_CAP');}chunks.push(Buffer.from(value));}return Buffer.concat(chunks).toString('utf8');}
  finally{reader.releaseLock();}
 }
 const s=await r.text();if(Buffer.byteLength(s)>PER_PAGE)throw Error('RESPONSE_CAP');return s;
}

async function assemble(dir,meta,names){
 const manifest=await readPrivate(join(dir,'complete.json'));
 if(manifest.schema!=='AMP_TAPE_COMPLETE_V1'||manifest.meta?.start!==meta.start||manifest.meta?.end!==meta.end||manifest.meta?.source!==meta.source||manifest.meta?.daysAgo!==meta.daysAgo||!Number.isInteger(manifest.candlePages)||manifest.candlePages<1||manifest.candlePages>9||!Number.isInteger(manifest.tradePages)||manifest.tradePages<1||manifest.tradePages>meta.maxPages||manifest.candlePages+manifest.tradePages!==names.length)throw Error('COMPLETE_IDENTITY');
 const raw=[];let bytes=0;
 for(const name of names){const p=await readPrivate(join(dir,name));if(!allowed(p.request)||typeof p.body!=='string'||hash(p.body)!==p.sha256)throw Error('CHECKPOINT_RAW_DIGEST');bytes+=Buffer.byteLength(p.body);if(bytes>meta.rawCap)throw Error('RAW_BYTE_CAP');raw.push(p);}
 const cap={...manifest.meta,candles:raw.slice(0,manifest.candlePages),pages:raw.slice(manifest.candlePages)};
 if(hash(JSON.stringify(cap))!==manifest.captureSha256)throw Error('COMPLETE_PAGE_CONFLICT');
 const report=replayAmpTape(cap);
 return {cap,report};
}
export async function readCompletedCheckpoint(dir){
 dir=resolve(dir);const meta=await readPrivate(join(dir,'manifest.json'));
 if(meta.schema!=='AMP_TAPE_CHECKPOINT_V1'||meta.market!==MARKET||!Number.isInteger(meta.rawCap)||meta.rawCap<PER_PAGE||meta.rawCap>LIMIT||!Number.isInteger(meta.maxPages)||meta.maxPages<1||meta.maxPages>MAX_PAGES)throw Error('CHECKPOINT_MANIFEST');
 const names=(await readdir(dir)).filter(x=>/^page-\d{4}\.json$/.test(x)).sort();
 if(names.some((x,i)=>x!=='page-'+String(i+1).padStart(4,'0')+'.json'))throw Error('CHECKPOINT_SEQUENCE');
 return assemble(dir,meta,names);
}

export async function checkpointCapture(dir,start,end,{get=fetch,now=Date.now,pace=wait,maxPages=MAX_PAGES,deadlineMs=120000,resourceCheck=async()=>{},rawCap=DEFAULT_CAP}={}){
 const daysAgo=kday(now())-kday(end-1),source=get===fetch?'BITHUMB_PUBLIC_RAW':'SYNTHETIC';
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start%M||end%M||start<DAY_START-DAY||end<=DAY_START||end>DAY_END||end<=start||end-start>DAY||daysAgo<1||daysAgo>7||!Number.isInteger(maxPages)||maxPages<1||maxPages>MAX_PAGES||!Number.isInteger(deadlineMs)||deadlineMs<15000||deadlineMs>180000||!Number.isInteger(rawCap)||rawCap<PER_PAGE||rawCap>LIMIT)throw Error('CAPTURE_BOUNDS');
 const meta={schema:'AMP_TAPE_CHECKPOINT_V1',market:MARKET,source,start,end,daysAgo,maxPages,rawCap};
 dir=resolve(dir);
 try{await mkdir(dir,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 const ds=await lstat(dir);if(!ds.isDirectory()||ds.isSymbolicLink()||ds.mode&0o077)throw Error('PRIVATE_DIRECTORY_REQUIRED');
 const lock=await open(join(dir,'capture.lock'),'wx',0o600);
 try{
  await lock.writeFile(String(process.pid)+'\n');await lock.sync();
  let old;try{old=await readPrivate(join(dir,'manifest.json'));}catch(e){if(e.code!=='ENOENT')throw e;}
  if(old&&!same(old,meta))throw Error('CHECKPOINT_SCOPE_OR_KST_DAY_CHANGED');
  if(!old)await atomicNew(dir,'manifest.json',meta);
  const names=(await readdir(dir)).filter(x=>/^page-\d{4}\.json$/.test(x)).sort();
  if(names.length>9+maxPages||names.some((x,i)=>x!=='page-'+String(i+1).padStart(4,'0')+'.json'))throw Error('CHECKPOINT_SEQUENCE');
  let total=0,position=0,network=0,cache=0,lastNetwork=false;
  for(const name of names){const p=await readPrivate(join(dir,name));if(!allowed(p.request)||typeof p.body!=='string'||hash(p.body)!==p.sha256||Buffer.byteLength(p.body)>PER_PAGE)throw Error('CHECKPOINT_RAW_DIGEST');total+=Buffer.byteLength(p.body);}
  if(total>rawCap)throw Error('CHECKPOINT_BYTE_CAP');
  // Existing completed result is read and revalidated, not overwritten.
  try{const {report}=await assemble(dir,meta,names);return {status:'ALREADY_CAPTURED',report:{coverage:report.coverage,tradeStop:report.tradeStop},network:0,cache:names.length,rawBytes:total,dir};
  }catch(e){if(e.code!=='ENOENT')throw e;}
  const deadline=now()+deadlineMs;
  const wrapped=async(url,options)=>{
   if(!allowed(url)||++position>9+maxPages)throw Error('REQUEST_SCOPE');
   const name='page-'+String(position).padStart(4,'0')+'.json';let existing;
   try{existing=await readPrivate(join(dir,name));}catch(e){if(e.code!=='ENOENT')throw e;}
   if(existing){if(existing.request!==url||hash(existing.body)!==existing.sha256)throw Error('CHECKPOINT_REQUEST_CONFLICT');cache++;lastNetwork=false;return {ok:true,text:async()=>existing.body};}
   if(position<=names.length)throw Error('CHECKPOINT_GAP');
   if(now()+12000>deadline)throw Error('TIME_BUDGET_CHECKPOINTED');
   if(total+PER_PAGE>rawCap)throw Error('RAW_BYTE_BUDGET_CHECKPOINTED');
   await resourceCheck(dir);
   lastNetwork=true;network++;
   const r=await get(url,options);if(!r.ok)return {ok:false,status:r.status};
   const body=await boundedText(r),size=Buffer.byteLength(body);
   if(total+size>rawCap)throw Error('RAW_BYTE_CAP');
   // Preserve the exact response before next page or interpretation. If raw
   // contents are malformed, resume will fail closed on the same immutable page.
   await atomicNew(dir,name,{request:url,body,sha256:hash(body)});
   total+=size;
   return {ok:true,text:async()=>body};
  };
  const cap=await captureAmpTape(start,end,{get:wrapped,now,maxPages,pace:async ms=>{if(lastNetwork)await pace(ms);}});
  cap.source=source; // wrapper was a checkpoint transport; only default fetch is actual source
  if(position<names.length)throw Error('CHECKPOINT_EXTRA_PAGES');
  const check=replayAmpTape(cap);
  // When raw cap or network interruption prevents completion there is no final
  // bundle. Page files remain and are replayed on the next same-day resume.
  const {candles,pages,...captureMeta}=cap;
  await atomicNew(dir,'complete.json',{schema:'AMP_TAPE_COMPLETE_V1',meta:captureMeta,candlePages:candles.length,tradePages:pages.length,captureSha256:hash(JSON.stringify(cap))});
  return {status:cap.tradeStop==='LOWER_BOUND_REACHED'&&cap.candleStop==='LOWER_BOUND_REACHED'?'BOUNDS_REACHED':'CAPTURE_PARTIAL',report:{coverage:check.coverage,tradeStop:check.tradeStop,candleStop:check.candleStop},network,cache,rawBytes:total,dir};
 }finally{await lock.close();await unlink(join(dir,'capture.lock'));}
}
// Conservative per-request check for NCP console runs. Never starts/stops service.
// Any unknown timer state stops requests; test injection never runs this check.
export async function ncpGuard(dir){
 const s=await statfs(dir),free=Number(s.bavail)*Number(s.bsize);
 const mi=await readFile('/proc/meminfo','utf8'),mem=Number(mi.match(/^MemAvailable:\s+(\d+)/m)?.[1]??0)*1024;
 if(free<768*1024*1024||mem<384*1024*1024)throw Error('RESOURCE_GUARD_CHECKPOINTED');
 const run=(...args)=>{const x=spawnSync('systemctl',args,{encoding:'utf8',timeout:3000});if(x.status!==0||x.error)throw Error('SYSTEMD_UNVERIFIED');return x.stdout.trim();};
 if(run('show','dark-live-scan.service','-p','ActiveState','--value')!=='inactive')throw Error('SCAN_NOT_IDLE_CHECKPOINTED');
 if(run('show','dark-live-scan.timer','-p','ActiveState','--value')!=='active')throw Error('TIMER_UNVERIFIED_CHECKPOINTED');
 const next=run('show','dark-live-scan.timer','-p','NextElapseUSecRealtime','--value');
 const d=spawnSync('date',['-d',next,'+%s'],{encoding:'utf8',timeout:1000}),ts=Number(d.stdout?.trim())*1000;
 if(d.status!==0||!Number.isSafeInteger(ts)||ts-Date.now()<180000)throw Error('NEXT_SCAN_TOO_CLOSE_CHECKPOINTED');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [dir,from,to]=process.argv.slice(2);
 if(!dir||!from||!to)throw Error('usage: node amp-tape-checkpoint.mjs NEW_PRIVATE_DIR FROM_ISO TO_ISO | replay DIR REPORT | export DIR RAW_JSON');
 try{if(dir==='replay'||dir==='export'){const x=await readCompletedCheckpoint(from);const out=resolve(to);await atomicNew(resolve(out,'..'),out.split('/').at(-1),dir==='replay'?x.report:x.cap);console.log('DARK_AMP_CHECKPOINT_READ '+JSON.stringify({mode:dir,source:x.cap.source,coverage:x.report.coverage}));}else{const result=await checkpointCapture(dir,Date.parse(from),Date.parse(to),{resourceCheck:ncpGuard});console.log('DARK_AMP_CHECKPOINT '+JSON.stringify(result));}}
 catch(e){console.error('DARK_AMP_CHECKPOINT_STOP '+String(e.message).slice(0,160)+'; verified raw pages already written are retained; not a complete result');process.exitCode=1;}
}
