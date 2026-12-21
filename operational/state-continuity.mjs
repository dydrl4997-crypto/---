// Read-only continuity adapter; no changes to pinned strategy logic.
import {readFile,writeFile,rename,mkdir,stat,mkdtemp,rm} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
export const SCHEMA='dark-continuity-v1', MAX_COMPRESSED=18*1024*1024, MAX_RAW=150*1024*1024;
const sha=b=>createHash('sha256').update(b).digest('hex');
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const assert=(v,msg)=>{if(!v)throw Error(msg);};
// v2 is a bounded opt-in experiment; v1 is unchanged by default.
export const BUNDLE_SCHEMA='dark-continuity-bundle-v2';
const bundleDir=p=>resolve(dirname(p),'state.bundle');
const bundleTool=fileURLToPath(new URL('./continuity_bundle.py',import.meta.url));
const exec=promisify(execFile);
async function bundleCommand(args){
 try{return (await exec('python3',[bundleTool,...args],{maxBuffer:16384,timeout:90000})).stdout;}
 catch(e){throw Error('BUNDLE_OPERATION_FAILED '+String(e.stderr??e.message).slice(-800));}
}
async function readBundled(path,receipt){
 assert(receipt.stateSchema===SCHEMA&&receipt.cacheKey==='dark-continuity-v2-'+receipt.sha256,'STATE_RECEIPT_MISMATCH');
 const tmp=await mkdtemp(resolve(tmpdir(),'dark-bundle-read-'));
 try{
  const rc=resolve(tmp,'receipt.json'),raw=resolve(tmp,'state.raw');
  await writeFile(rc,JSON.stringify(receipt),{flag:'wx'});
  await bundleCommand(['unpack',bundleDir(path),rc,raw]);
  const s=await stat(raw);assert(s.size<=MAX_RAW,'STATE_RAW_LIMIT');
  const data=validateState(JSON.parse(await readFile(raw,'utf8')));
  assert(data.runId===receipt.runId&&data.asOf===receipt.asOf,'STATE_RECEIPT_MISMATCH');
  return data;
 }finally{await rm(tmp,{recursive:true,force:true});}
}
async function writeBundled(path,raw){
 await mkdir(dirname(path),{recursive:true});
 const tmp=await mkdtemp(resolve(tmpdir(),'dark-bundle-write-'));
 try{
  const rawPath=resolve(tmp,'state.raw');await writeFile(rawPath,raw,{flag:'wx'});
  const receipt=JSON.parse(await bundleCommand(['pack',rawPath,bundleDir(path)]));
  const result={...receipt,artifact:'dark-auto-publication',cacheKey:'dark-continuity-v2-'+receipt.sha256};
  const back=await readBundled(path,result);assert(sha(Buffer.from(JSON.stringify(back)))===sha(raw),'STATE_READBACK_MISMATCH');
  return result;
 }finally{await rm(tmp,{recursive:true,force:true});}
}
const tfUnits={'15m':15,'30m':30,'1h':60,'4h':240};
export function validateOps(o){
 assert(object(o)&&object(o.queue)&&Object.keys(o.queue).length<=10000,'INVALID_REPAIR_QUEUE');
 for(const [k,v] of Object.entries(o.queue)){
  assert(object(v)&&/^KRW-[A-Z0-9]+$/.test(v.symbol)&&tfUnits[v.tf]&&Number.isSafeInteger(v.time)&&v.end===v.time+tfUnits[v.tf]*60000&&k===v.symbol+'|'+v.tf+'|'+v.time&&Number.isSafeInteger(v.firstSeen)&&Number.isSafeInteger(v.attempts)&&v.attempts>=0&&Number.isSafeInteger(v.nextCheck),'INVALID_QUEUE_RECORD '+k);
 }
 return o;
}
export function validateState(s,receipt){
 assert(object(s)&&s.schema===SCHEMA&&/^\d+$/.test(s.runId)&&Number.isSafeInteger(s.asOf)&&s.asOf%900000===0&&object(s.candles)&&object(s.candles.markets)&&object(s.candles.verified)&&object(s.operations)&&object(s.tradePages)&&Array.isArray(s.rawSamples)&&Array.isArray(s.quarantined),'STATE_SCHEMA');
 validateOps(s.operations);
 assert(s.candles.schema===1&&s.candles.version==='8.9'&&s.candles.dataRevision==='10.4'&&Number.isSafeInteger(s.candles.savedAt)&&s.candles.savedAt>=s.asOf&&s.candles.savedAt<s.asOf+900000,'STATE_CANDLE_SCHEMA');
 assert(Object.keys(s.tradePages).length<=20000&&s.rawSamples.length<=600&&s.quarantined.length<=10000,'STATE_BOUNDS');
 if(receipt)assert(receipt.schema===SCHEMA&&s.asOf===receipt.asOf&&s.runId===receipt.runId,'STATE_RECEIPT_MISMATCH');
 return s;
}
export async function boot({reportFile,stateFile,seedFile,slot,inspectBars}){
 const report=JSON.parse(await readFile(reportFile,'utf8'));
 const receipt=report.stateReceipt;
 if(receipt){
  const s=receipt.schema===BUNDLE_SCHEMA?await readBundled(stateFile,receipt):await (async()=>{
   const info=await stat(stateFile);assert(info.size<=MAX_COMPRESSED&&info.size===receipt.bytes,'STATE_CHECKSUM_MISMATCH');
   const raw=await readFile(stateFile);assert(sha(raw)===receipt.sha256,'STATE_CHECKSUM_MISMATCH');
   return validateState(JSON.parse(gunzipSync(raw,{maxOutputLength:MAX_RAW})),receipt);
  })();
  assert(s.asOf===report.asOf&&s.runId===report.runId&&s.asOf<slot,'PRIOR_STATE_SLOT_MISMATCH');
  const archive={},verified={};
  for(const [m,frames] of Object.entries(s.candles.markets)){
   assert(/^KRW-[A-Z0-9]+$/.test(m)&&object(frames),'INVALID_ARCHIVE_MARKET');
   for(const [tf,bars] of Object.entries(frames)){
    assert(tfUnits[tf]&&Array.isArray(bars),'INVALID_ARCHIVE_FRAME');
    if(!bars.length)continue;
    inspectBars(bars,tfUnits[tf],s.asOf,tf);
    (archive[m]??={})[tf]=structuredClone(bars);
    if(s.candles.verified[m]?.[tf]===bars.at(-1).end)(verified[m]??={})[tf]=bars.at(-1).end;
   }
  }
  return {mode:'RESTORED',archive,verified,operations:s.operations,tradePages:s.tradePages,previous:s.tracking??null,quarantined:s.quarantined,priorRunId:s.runId,priorAsOf:s.asOf};
 }
 // First activation only, from exact archived 23:15 recovery metadata; do not fabricate candles.
 assert(report.runId==='50316212446','BOOTSTRAP_NOT_ALLOWED_FOR_THIS_PUBLICATION');
 const seed=JSON.parse(await readFile(seedFile,'utf8')), bytes=gunzipSync(Buffer.from(seed.payload,'base64'),{maxOutputLength:8*1024*1024});
 assert(seed.encoding==='gzip-base64'&&sha(bytes)===seed.sha256,'BOOTSTRAP_HASH');
 const s=JSON.parse(bytes);assert(s.schema==='dark-operations-bootstrap-v1'&&s.asOf<=report.asOf&&s.asOf<slot,'BOOTSTRAP_SLOT');
 return {mode:'BOOTSTRAP_ACTUAL_QUEUE',archive:{},verified:{},operations:validateOps(s.operations),tradePages:{},previous:null,quarantined:[],priorRunId:s.sourceRunId,priorAsOf:s.asOf};
}
// Identity is page payload hash, not sequential_id. Preserve multiplicity of same ID.
// Store only bounded raw samples, never use old pages to inflate strategy tape.
export function capturePages(previous={},at,limit=4*1024*1024){
 const seen={...previous},rawSamples=[];let bytes=0,repeated=0,added=0,omitted=0;
 const capture=x=>{
  if(x.status!==200||!/^KRW-[A-Z0-9]+$/.test(x.market)||typeof x.raw!=='string')return;
  const hash=sha(Buffer.from(x.raw));const key=x.market+'|'+hash;
  if(seen[key]){repeated++;return;}
  if(bytes+Buffer.byteLength(x.raw)>limit||rawSamples.length>=600){omitted++;return;}
  seen[key]={market:x.market,sha256:hash,observedAt:at};
  rawSamples.push({market:x.market,cursor:x.cursor??null,raw:x.raw,sha256:hash});bytes+=Buffer.byteLength(x.raw);added++;
 };
 return {capture,finish:()=>{
  const entries=Object.entries(seen).filter(([,v])=>Number.isSafeInteger(v.observedAt)&&v.observedAt>=at-2*86400000).sort((a,b)=>b[1].observedAt-a[1].observedAt).slice(0,20000);
  return {tradePages:Object.fromEntries(entries),rawSamples,tradeAudit:{added,repeated,omitted,bytes,retainedHashes:entries.length,scope:'bounded exact response hashes; no ID-based row deletion; not a full trade archive'}};
 }};
}
export function compareArchive(old,now,sameBar){
 const conflicts=[];
 for(const [m,frames] of Object.entries(old||{}))for(const [tf,bars] of Object.entries(frames)){
  const next=new Map((now[m]?.[tf]||[]).map(b=>[b.time,b]));
  for(const b of bars){const v=next.get(b.time);if(v&&!sameBar(b,v))conflicts.push({market:m,tf,time:b.time,old:b,new:v});}
 }
 return conflicts;
}
export async function seal({path,runId,asOf,candles,operations,tracking,tradePages,rawSamples,quarantined=[],allowBundle=false}){
 const state=validateState({schema:SCHEMA,runId:String(runId),asOf,candles,operations,tracking,tradePages,rawSamples,quarantined});
 const raw=Buffer.from(JSON.stringify(state));assert(raw.length<=MAX_RAW,'STATE_RAW_LIMIT');
 // Keep receipt format and hard size/restore limits unchanged. When the fast
 // gzip pass does not fit, retry a stronger lossless compression once.
 let zip=gzipSync(raw,{level:3});
 if(zip.length>MAX_COMPRESSED){
  const fastBytes=zip.length;
  zip=gzipSync(raw,{level:9});
  console.log('DARK_STATE_COMPRESSION '+JSON.stringify({rawBytes:raw.length,fastBytes,finalBytes:zip.length,maxBytes:MAX_COMPRESSED,level:9}));
 }
 if(zip.length>MAX_COMPRESSED&&allowBundle===true)return writeBundled(path,raw);
 assert(zip.length<=MAX_COMPRESSED,'STATE_SIZE_LIMIT');
 await mkdir(dirname(path),{recursive:true});
 await writeFile(path+'.tmp',zip,{flag:'wx'});await rename(path+'.tmp',path);
 const back=await readFile(path);
 assert(sha(back)===sha(zip),'STATE_READBACK_MISMATCH');
 validateState(JSON.parse(gunzipSync(back,{maxOutputLength:MAX_RAW})));
 return {schema:SCHEMA,runId:String(runId),asOf,bytes:zip.length,sha256:sha(zip),artifact:'dark-auto-publication',cacheKey:'dark-continuity-v1-'+sha(zip)};
}
export async function verifyReceipt(path,receipt){
 if(receipt.schema===BUNDLE_SCHEMA)return readBundled(path,receipt);
 const info=await stat(path);assert(info.size===receipt.bytes&&info.size<=MAX_COMPRESSED,'BAD_STATE_RECEIPT');
 const b=await readFile(path);assert(b.length===receipt.bytes&&b.length<=MAX_COMPRESSED&&sha(b)===receipt.sha256,'BAD_STATE_RECEIPT');
 return validateState(JSON.parse(gunzipSync(b,{maxOutputLength:MAX_RAW})),receipt);
}
