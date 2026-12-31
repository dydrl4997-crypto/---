// Original engine vs scoped memo shadow, separate fresh Node processes.
// Resident synthetic 4-frame dataset; no live API, scan service or production writes.
import {makeShadow} from './dedup-shadow.mjs';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {readFile,statfs} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
const MiB=1048576,Q=900000,t=Date.parse('2026-12-31T15:00:00+09:00'),units={'15m':15,'30m':30,'1h':60,'4h':240},profiles=['sensitive','balanced','conservative'];
const names=[['pullback-v901.mjs','inspectPullback'],['rebound-v911.mjs','inspectRebound'],['momentum-v92.mjs','inspectMomentum']];
const boundary=u=>Math.floor((t+32400000)/(u*60000))*u*60000-32400000;
const round=v=>Math.round(v*100)/100,peak=()=>round(process.resourceUsage().maxRSS/1024),mem=()=>{const m=process.memoryUsage();return {rssMiB:round(m.rss/MiB),heapUsedMiB:round(m.heapUsed/MiB),peakRssMiB:peak()};};
function fixture(i){
 const sets={},kind=i%12;
 for(const [tf,u] of Object.entries(units)){
  const end=boundary(u),n=200,price=j=>100+i*.02+Math.sin(j*.73)*(.2+(i%7)*.05)+(kind===1?j*.06:kind===2?-j*.10:0);
  sets[tf]=Array.from({length:n},(_,j)=>{const close=price(j),open=j?price(j-1):close,time=end-(n-j)*u*60000;return {time,end:time+u*60000,open,close,high:Math.max(open,close)+.18,low:Math.min(open,close)-.18,volume:100+(j%5)*10,turnover:(100+(j%5)*10)*close};});
 }
 const row={symbol:i===10?'KRW-USDC':'KRW-X'+i,koreanName:'가상',dataStatus:'OK',marketWarning:kind===9?'CAUTION':'NONE',initialTicker:{status:kind===8?'STALE':'FRESH'},candleEnds:{},dataHealth:[]};
 for(const [tf,a] of Object.entries(sets)){
  const gap=kind===3&&tf==='15m'||kind===4&&tf==='1h'||kind===5&&tf==='4h';
  const gaps=[];if(gap){const b=a.splice(175,1)[0];gaps.push({time:b.time,end:b.end,kind:kind===4?'UNKNOWN':'NO_TRADE_SUPPORTED'});}
  if(kind===6&&tf==='15m')a.pop();if(kind===7&&tf==='30m')a.splice(0,180);
  if(kind===11&&tf==='15m')a[185].volume=0;
  row.candleEnds[tf]=a.at(-1).end;row.dataHealth.push({tf,count:a.length,latest:a.at(-1).end===boundary(units[tf]),sourceFresh:true,error:null,gaps});
 }
 return {row,sets};
}
async function child(scope,variant,dir){
 assert([60,492].includes(scope)&&['baseline','dedup'].includes(variant)&&global.gc);
 const load=f=>import(pathToFileURL(join(dir,f)).href);
 const fns=[];for(const [f,n] of names)fns.push((await load(f))[n]);
 const scoped=variant==='dedup'?(await load('dedup-scope.mjs')).scoped:null;
 const data=Array.from({length:scope},(_,i)=>fixture(i)),out=[];
 global.gc();const before=mem(),start=performance.now();
 let count=0,avoided=0;
 for(const {row,sets} of data){
  const vals=[];
  for(const f of fns){
   const input=structuredClone(row);
   const run=()=>profiles.map(p=>f(input,sets,t,p));
   if(scoped){const x=scoped(input,sets,t,true,run);vals.push(x.result);avoided+=Object.values(x.hits).reduce((a,b)=>a+b,0);}
   else vals.push(run());
   count+=profiles.length;
  }
  out.push(vals);
 }
 const elapsedMs=round(performance.now()-start),after=mem();
 // Keep dataset and all outputs resident through the high-water measurement.
 assert.equal(data.length,scope);assert.equal(out.length,scope);assert.equal(count,scope*9);
 global.gc();const postGc=mem();
 const digest=createHash('sha256');for(const v of out){assert(v.flat().every(r=>r.entryAllowed===false&&r.grade===null));digest.update(JSON.stringify(v));}
 console.log(JSON.stringify({scope,variant,count,avoided,before,after,postGc,analysisPeakIncreaseMiB:round(after.peakRssMiB-before.peakRssMiB),elapsedMs,digest:digest.digest('hex')}));
}
async function guard(){
 if(Q-Date.now()%Q<300000)throw Error('NEXT_SCAN_TOO_CLOSE');
 const m=await readFile('/proc/meminfo','utf8'),available=Number(m.match(/^MemAvailable:\s+(\d+)/m)?.[1]??0),swap=Number(m.match(/^SwapFree:\s+(\d+)/m)?.[1]??0);
 if(available<450*1024||swap<512*1024)throw Error('MEMORY_GUARD');
 const fs=await statfs('/');if(Number(fs.bavail)*Number(fs.bsize)<768*MiB)throw Error('DISK_GUARD');
 for(const u of ['dark-live-scan','dark-repeat-check','dark-live-check','dark-live-check-speed','dark-test','dark-test2','dark-test3']){
  const r=spawnSync('systemctl',['is-active','--quiet',u+'.service'],{timeout:3000});
  if(r.error||![0,3,4].includes(r.status))throw Error('SERVICE_STATUS_UNKNOWN');if(r.status===0)throw Error('SCAN_ACTIVE');
 }
}
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)],range=a=>[Math.min(...a),Math.max(...a)];
function metrics(a){const p=a.map(x=>x.after.peakRssMiB),heap=a.map(x=>x.postGc.heapUsedMiB),inc=a.map(x=>x.analysisPeakIncreaseMiB),ms=a.map(x=>x.elapsedMs);return {peakRssMiB:p,peakMedianMiB:median(p),peakRangeMiB:range(p),analysisIncreaseMedianMiB:median(inc),retainedHeapMedianMiB:median(heap),timeMedianMs:median(ms)};}
async function main(){
 if(process.platform!=='linux')throw Error('LINUX_RSS_REQUIRED');
 const root=process.argv[2];if(!root)throw Error('SCANNER_ROOT_REQUIRED');
 const guards=process.argv.includes('--guard-ncp'),only=process.argv.find(x=>x.startsWith('--scope=')),scopes=only?[Number(only.split('=')[1])]:[60,492];
 assert(scopes.every(x=>[60,492].includes(x)));
 if(guards)await guard();
 const shadow=await makeShadow(root);const rows=[],summary=[];
 try{
  for(const scope of scopes){
   for(let i=0;i<3;i++)for(const variant of (i%2?['dedup','baseline']:['baseline','dedup'])){
    if(guards)await guard();
    const dir=variant==='baseline'?join(resolve(root),'js'):join(shadow.dir,'js');
    const r=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),'child',String(scope),variant,dir],{encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
    if(r.status!==0)throw Error('CHILD_FAILED '+(r.error?.message??r.stderr).slice(0,200));rows.push(JSON.parse(r.stdout));
   }
   const a=rows.filter(x=>x.scope===scope),b=metrics(a.filter(x=>x.variant==='baseline')),d=metrics(a.filter(x=>x.variant==='dedup'));
   assert.equal(new Set(a.map(x=>x.digest)).size,1,'OUTPUT_DIGEST_MISMATCH');
   summary.push({scope,trials:3,baseline:b,dedup:d,peakSavedMedianMiB:round(b.peakMedianMiB-d.peakMedianMiB),peakSavedPct:round((b.peakMedianMiB-d.peakMedianMiB)/b.peakMedianMiB*100),outputDigestMatch:true,avoided:a.find(x=>x.variant==='dedup').avoided});
  }
  const out={mode:'SYNTHETIC_RESIDENT_DATASET_NO_LIVE_ENGINE',node:process.version,guarded:guards,summary,rows};
  if(process.argv.includes('--json'))console.log(JSON.stringify(out,null,2));
  else for(const s of summary)console.log('DARK_DEDUP_RAM_PASS '+JSON.stringify({scope:s.scope,node:process.version,baselineMiB:s.baseline.peakRssMiB,dedupMiB:s.dedup.peakRssMiB,savedMedianMiB:s.peakSavedMedianMiB,savedPct:s.peakSavedPct,digestMatch:s.outputDigestMatch,baselineMs:s.baseline.timeMedianMs,dedupMs:s.dedup.timeMedianMs}));
 }finally{await shadow.cleanup();}
}
if(process.argv[2]==='child')child(Number(process.argv[3]),process.argv[4],process.argv[5]).catch(e=>{console.error(e);process.exitCode=1;});
else main().catch(e=>{console.error('DARK_DEDUP_RAM_STOP '+e.message);process.exitCode=1;});
