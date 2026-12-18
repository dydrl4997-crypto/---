import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {boot,seal,verifyReceipt,compareArchive,capturePages,validateOps} from './state-continuity.mjs';
const base=process.argv[2]??'../../integration-live-work/dark-r14/scanner';
const {inspectBars}=await import('file://'+resolve(base,'js/data-health.mjs'));
const {sameBar}=await import('file://'+resolve(base,'server/quality-v104.mjs'));
const slot=1797603300000,market='KRW-BTC',tf='15m';
const bar={time:slot-900000,end:slot,open:10,high:11,low:9,close:10,volume:2,turnover:20};
const q={symbol:market,tf,time:slot-1800000,end:slot-900000,firstSeen:slot,attempts:1,nextCheck:slot+900000};
const operations={queue:{[market+'|'+tf+'|'+q.time]:q}};
const candles={schema:1,version:'8.9',dataRevision:'10.4',savedAt:slot+1000,markets:{[market]:{[tf]:[bar]}},verified:{[market]:{[tf]:slot}}};
const payload={runId:'456',asOf:slot,candles,operations,tracking:{events:[]},tradePages:{},rawSamples:[]};
test('actual bootstrap recovers all 2494 original gap queue entries',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'dark-'));try{
 const report=resolve(dir,'report.json');await writeFile(report,JSON.stringify({runId:'50316212446',asOf:slot+900000}));
 const s=await boot({reportFile:report,stateFile:resolve(dir,'notfound'),seedFile:resolve('bootstrap-operations.json'),slot:slot+1800000,inspectBars});
 assert.equal(s.mode,'BOOTSTRAP_ACTUAL_QUEUE');assert.equal(Object.keys(s.operations.queue).length,2494);assert.equal(Object.keys(s.archive).length,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('close/reopen, exact checksum, verified bars and gap attempt continuity',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'dark-'));try{
 const state=resolve(dir,'state.json.gz'),report=resolve(dir,'report.json');
 const receipt=await seal({path:state,...payload});await writeFile(report,JSON.stringify({runId:'456',asOf:slot,stateReceipt:receipt}));
 const old=await boot({reportFile:report,stateFile:state,slot:slot+900000,inspectBars});
 assert.equal(old.mode,'RESTORED');assert.deepEqual(old.archive,candles.markets);assert.deepEqual(old.verified,candles.verified);assert.deepEqual(old.operations,operations);assert.deepEqual(old.previous,{events:[]});
 const next=await seal({path:resolve(dir,'next.gz'),...payload,runId:'457',asOf:slot+900000,candles:{...candles,savedAt:slot+901000},operations:{queue:{[market+'|'+tf+'|'+q.time]:{...q,attempts:2}}}});
 assert.equal((await verifyReceipt(resolve(dir,'next.gz'),next)).operations.queue[market+'|'+tf+'|'+q.time].attempts,2);
 await writeFile(state,Buffer.from('tampered'));await assert.rejects(boot({reportFile:report,stateFile:state,slot:slot+900000,inspectBars}),/STATE_CHECKSUM/);
 await rm(state);await assert.rejects(boot({reportFile:report,stateFile:state,slot:slot+900000,inspectBars}),/ENOENT/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('bad queue identity rejected',()=>assert.throws(()=>validateOps({queue:{x:q}}),/INVALID_QUEUE_RECORD/));
test('same bar overlap and conflict quarantine without modifying input',()=>{
 const altered={...bar,close:10.5};const next={[market]:{[tf]:[altered]}};
 assert.equal(compareArchive(candles.markets,candles.markets,sameBar).length,0);
 assert.equal(compareArchive(candles.markets,next,sameBar).length,1);
 assert.equal(candles.markets[market][tf][0].close,10);
});
test('exact page duplicate across runs, same ID multiplicity preserved, cap fail-safe',()=>{
 const raw='[{"sequential_id":90071992547409931234},{"sequential_id":90071992547409931234}]';
 const a=capturePages({},slot,1024);a.capture({market,status:200,raw});a.capture({market,status:200,raw});
 const x=a.finish();assert.equal(x.tradeAudit.added,1);assert.equal(x.tradeAudit.repeated,1);assert.equal(x.rawSamples[0].raw,raw);
 const b=capturePages(x.tradePages,slot+900000,1024);b.capture({market,status:200,raw});b.capture({market,status:200,raw:raw.replace('}]','},{"sequential_id":42}]')});
 const y=b.finish();assert.equal(y.tradeAudit.repeated,1);assert.equal(y.tradeAudit.added,1);
 const c=capturePages({},slot,1);c.capture({market,status:200,raw});assert.equal(c.finish().tradeAudit.omitted,1);
});
test('96 synthetic slots, state reload, no duplicate page aggregation and no queue reset',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'dark-'));try{
 let old={...payload},last=0;
 for(let i=0;i<96;i++){
  const at=slot+i*900000,runId=String(456+i),state=resolve(dir,'state-'+i+'.gz'),report=resolve(dir,'report.json');
  const next={...old,runId,asOf:at,candles:{...candles,savedAt:at+1000},operations:{queue:{[market+'|'+tf+'|'+q.time]:{...q,attempts:i+1,nextCheck:at+900000}}}};
  const receipt=await seal({path:state,...next});await writeFile(report,JSON.stringify({runId,asOf:at,stateReceipt:receipt}));
  const restored=await boot({reportFile:report,stateFile:state,slot:at+900000,inspectBars});
  last=restored.operations.queue[market+'|'+tf+'|'+q.time].attempts;assert.equal(last,i+1);assert.equal(restored.operations.queue[market+'|'+tf+'|'+q.time].firstSeen,slot);
 }
 assert.equal(last,96);
 }finally{await rm(dir,{recursive:true,force:true});}
});
