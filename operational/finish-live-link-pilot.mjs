// Isolated one-time cold-start live scanner pilot; never a deployed feed.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {seal,verifyReceipt} from './state-continuity.mjs';
const [src,reports,out]=process.argv.slice(2);
const read=async(d,n)=>JSON.parse(await readFile(resolve(d,n),'utf8'));
const r=await read(out,'latest.json'),s=await read(src,'latest.json'),candles=await read(src,'candles.json'),p=await read(src,'pilot-captured-pages.json'),tracking=await read(reports,'tracking-state.json');
assert.equal(r.asOf,s.analysisAsOf);assert.equal(r.runId,process.env.GITHUB_RUN_ID);assert.equal(r.commit,process.env.GITHUB_SHA);assert(Date.now()<r.asOf+900000);
const path=resolve(out,'state.json.gz');
const receipt=await seal({path,runId:r.runId,asOf:r.asOf,candles,operations:s.operations,tracking,tradePages:p.tradePages,rawSamples:p.rawSamples,quarantined:[],allowBundle:true});
await verifyReceipt(path,receipt);r.stateReceipt=receipt;
r.continuity={mode:'ISOLATED_COLD_START_LIVE_TEST',priorRunId:null,priorAsOf:null,priorQueue:0,nextQueue:Object.keys(s.operations.queue).length,cacheHits:s.metrics.cacheHits,tradeAudit:p.tradeAudit};
r.scannerCommit=process.env.GITHUB_SHA;r.workflowEvent=process.env.GITHUB_EVENT_NAME;
await writeFile(resolve(out,'latest.json'),JSON.stringify(r));
console.log('DARK_PILOT_SEALED',JSON.stringify({run:r.runId,slot:r.asOf,receiptSchema:receipt.schema,bytes:receipt.bytes}));
