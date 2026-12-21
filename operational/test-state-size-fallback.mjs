import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import * as candidate from './state-continuity.mjs';
let seed=123456;
const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const slot=1797855300000;
function payload(n){
 seed=123456;
 const markets={}, verified={};
 for(let i=0;i<n;i++){
  const m='KRW-T'+i; markets[m]={}; verified[m]={};
  for(const [t,ms] of Object.entries({'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000})){
   const end=Math.floor(slot/ms)*ms;
   markets[m][t]=Array.from({length:200},(_,j)=>{
     const a=+(100+rnd()*900).toFixed(6),c=+(100+rnd()*900).toFixed(6);
     return {time:end-(200-j)*ms,end:end-(199-j)*ms,open:a,high:+(Math.max(a,c)+rnd()*10).toFixed(6),low:+(Math.min(a,c)-rnd()*10).toFixed(6),close:c,volume:+(rnd()*100000).toFixed(8),turnover:+(rnd()*10000000).toFixed(6)}
   }); verified[m][t]=end;
  }
 }
 return {schema:'dark-continuity-v1',runId:'999',asOf:slot,candles:{schema:1,version:'8.9',dataRevision:'10.4',savedAt:slot+1000,markets,verified},operations:{queue:{}},tracking:{events:[]},tradePages:{},rawSamples:[],quarantined:[]};
}

const dir=await mkdtemp(resolve(tmpdir(),'dark-recovery-'));
try{
 const originalPath=resolve(dir,'original.mjs');
 const originalSource=process.argv[2]?await readFile(resolve(process.argv[2])):execFileSync('git',['show','94a9dc8c86635cd2207ba8c8984cdc5f26948425:operational/state-continuity.mjs']);
 await writeFile(originalPath,originalSource);
 const original=await import(pathToFileURL(originalPath).href);
 const path=resolve(dir,'state.json.gz');
 const small=payload(1);
 const initial=await candidate.seal({path,...small});
 assert.equal(initial.sha256,(await original.seal({path:resolve(dir,'original.gz'),...small})).sha256);
 assert.deepEqual(await candidate.verifyReceipt(path,initial),small);
 console.log('PASS normal states preserve original receipt and bytes');
 const near=payload(435);
 await assert.rejects(original.seal({path:resolve(dir,'original-limit.gz'),...near}),/STATE_SIZE_LIMIT/);
 const start=Date.now(), receipt=await candidate.seal({path,...near}); 
 const restored=await candidate.verifyReceipt(path,receipt);
 assert.deepEqual(restored,near);
 assert.equal(receipt.bytes,(await readFile(path)).length);
 assert.ok(receipt.bytes<=candidate.MAX_COMPRESSED);
 const priorBytes=await readFile(path);
 console.log('PASS near-cap fixture lossless recovery',JSON.stringify({bytes:receipt.bytes,sha256:receipt.sha256,elapsedMs:Date.now()-start,markets:435,synthetic:true}));
 const over=payload(489);
 await assert.rejects(candidate.seal({path,...over}),/STATE_SIZE_LIMIT/);
 assert.deepEqual(await readFile(path),priorBytes);
 assert.deepEqual(await candidate.verifyReceipt(path,receipt),near);
 console.log('PASS over-cap remains blocked, last good snapshot unchanged');
 await writeFile(path,Buffer.from('tampered'));
 await assert.rejects(candidate.verifyReceipt(path,receipt),/BAD_STATE_RECEIPT/);
 console.log('PASS tampered receipt rejected');
} finally {await rm(dir,{recursive:true,force:true});}
