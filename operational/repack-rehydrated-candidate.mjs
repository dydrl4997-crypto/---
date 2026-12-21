// Isolated exact-byte restoration bridge. Never replaces an existing delivery.
// Reconstituted state must regenerate the *existing* receipt, not a new one.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {boot,seal,verifyReceipt} from './state-continuity.mjs';
const [root,rawFile,reportFile,target]=process.argv.slice(2);
if(!target)throw Error('ARGS');
const sha=b=>createHash('sha256').update(b).digest('hex');
const raw=await readFile(rawFile),reportBytes=await readFile(reportFile);
const state=JSON.parse(raw),report=JSON.parse(reportBytes);
assert.equal(sha(Buffer.from(JSON.stringify(state))),sha(raw),'RAW_JSON_SERIALIZATION');
assert.equal(state.runId,report.runId);assert.equal(state.asOf,report.asOf);
await mkdir(target,{recursive:false});
const path=resolve(target,'state.json.gz');
const receipt=await seal({path,...state,allowBundle:true});
assert.deepEqual(receipt,report.stateReceipt,'TRANSPORT_RECEIPT_CHANGED');
const check=await verifyReceipt(path,receipt);
assert.equal(sha(Buffer.from(JSON.stringify(check))),sha(raw),'RESTORE_HASH_CHANGED');
await writeFile(resolve(target,'latest.json'),reportBytes,{flag:'wx'});
const {inspectBars}=await import(pathToFileURL(resolve(root,'js','data-health.mjs')).href);
const b=await boot({reportFile:resolve(target,'latest.json'),stateFile:path,slot:state.asOf+900000,inspectBars});
assert.equal(b.mode,'RESTORED');assert.equal(b.priorRunId,state.runId);
const result={runId:state.runId,slot:state.asOf,node:process.version,receiptSchema:receipt.schema,receiptSha256:receipt.sha256,transportBytes:receipt.bytes,rawSha256:sha(raw),reportSha256:sha(reportBytes),markets:Object.keys(b.archive).length,activeQueue:Object.keys(b.operations.queue).length,exactOriginalReceipt:true,bootMode:b.mode,providerVerified:false};
console.log(JSON.stringify(result));
