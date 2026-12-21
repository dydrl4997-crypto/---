import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {randomBytes} from 'node:crypto';
import {seal,verifyReceipt,boot,BUNDLE_SCHEMA,SCHEMA} from './state-continuity.mjs';
const slot=1797855300000,market='KRW-TEST',key=market+'|15m|'+(slot-900000);
const payload={runId:'123',asOf:slot,candles:{schema:1,version:'8.9',dataRevision:'10.4',savedAt:slot+1000,markets:{[market]:{'15m':[{time:slot-900000,end:slot,open:1,high:1,low:1,close:1,volume:1,turnover:1}]}},verified:{[market]:{'15m':slot}}},operations:{queue:{[key]:{symbol:market,tf:'15m',time:slot-900000,end:slot,firstSeen:slot,attempts:3,nextCheck:slot+900000}}},tradePages:{},tracking:{events:[]},rawSamples:[],quarantined:[]};
const temp=await mkdtemp(resolve(tmpdir(),'dark-v2-'));
try{
 const v1=resolve(temp,'v1','state.json.gz'),rc1=await seal({path:v1,...payload});
 assert.equal(rc1.schema,SCHEMA);assert.deepEqual(await verifyReceipt(v1,rc1),{schema:SCHEMA,...payload});
 const large={...payload,runId:'124',tracking:{events:[],syntheticNoise:randomBytes(20*1024*1024).toString('base64')}};
 const v2=resolve(temp,'v2','state.json.gz');
 await assert.rejects(seal({path:v2,...large}),/STATE_SIZE_LIMIT/);
 const receipt=await seal({path:v2,...large,allowBundle:true});assert.equal(receipt.schema,BUNDLE_SCHEMA);assert.ok(receipt.bytes>18*1024*1024);
 const output=await verifyReceipt(v2,receipt);assert.deepEqual(output,{schema:SCHEMA,...large});
 const report=resolve(temp,'report.json');await writeFile(report,JSON.stringify({runId:'124',asOf:slot,stateReceipt:receipt}));
 const restored=await boot({reportFile:report,stateFile:v2,slot:slot+900000,inspectBars:()=>{}});assert.equal(restored.mode,'RESTORED');assert.equal(restored.operations.queue[key].attempts,3);assert.equal(restored.operations.queue[key].firstSeen,slot);assert.equal(restored.previous.syntheticNoise,large.tracking.syntheticNoise);
 const part=resolve(temp,'v2','state.bundle','part-000.gz');await rm(part);await assert.rejects(boot({reportFile:report,stateFile:v2,slot:slot+900000,inspectBars:()=>{}}),/BUNDLE_OPERATION_FAILED/);
 assert.deepEqual(await verifyReceipt(v1,rc1),{schema:SCHEMA,...payload});
 console.log('PASS v1 unchanged, v2 gated opt-in, oversize lossless runtime seal/boot, missing chunk fails closed, firstSeen/attempts preserved',receipt.bytes);
 // Optional real backup: provided archive and reference receipt, no scanner API used.
 if(process.argv[2]){
  const base=resolve(process.argv[2]),actual=JSON.parse(await readFile(resolve(base,'latest.json'),'utf8'));
  const a=await verifyReceipt(resolve(base,'state.json.gz'),actual.stateReceipt);assert.equal(a.runId,actual.runId);
  const b=await boot({reportFile:resolve(base,'latest.json'),stateFile:resolve(base,'state.json.gz'),slot:actual.asOf+900000,inspectBars:()=>{}});
  assert.equal(Object.keys(b.archive).length,489);assert.equal(Object.keys(b.operations.queue).length,1515);
  console.log('PASS real archived v1 receipt + runtime restore identity, 489 markets, 1515 queue entries; inspectBars mocked, no full scanner/live execution');
 }
}finally{await rm(temp,{recursive:true,force:true});}
