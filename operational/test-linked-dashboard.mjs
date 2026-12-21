// Offline integration of exact archived scanner report -> DB receipt -> existing dashboard reader.
// Injected fetcher; never writes to the deployed dashboard or reclassifies historical input as live.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createDashboard,validate} from './dashboard.mjs';
const [reportFile,receiptFile]=process.argv.slice(2);
assert(reportFile&&receiptFile,'usage: test-linked-dashboard.mjs EXACT_REPORT DB_LINK_RECEIPT');
const raw=readFileSync(reportFile),r=JSON.parse(raw),db=JSON.parse(readFileSync(receiptFile));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const bound=(bytes,receipt)=>{const d=JSON.parse(bytes);return receipt.schema==='dark-scanner-db-link-v1'&&receipt.reportSha256===sha(bytes)&&receipt.runId===d.runId&&receipt.asOf===d.asOf&&receipt.stateSha256===d.stateReceipt.sha256&&receipt.marketScope===d.detailScope&&receipt.publicationAuthorized===false;};
assert(bound(raw,db));assert(!bound(Buffer.from(JSON.stringify({...r,runId:'0'})),db));assert(!bound(raw,{...db,stateSha256:'0'}));
assert.equal(db.mode,'HISTORICAL_REPLAY');
const clock=()=>r.asOf+1800000;assert(validate(r,clock()));
const fetcher=async u=>u.includes('attempt-status')?new Response('not found',{status:404}):new Response(raw,{status:200});
const dashboard=createDashboard(fetcher,clock);
const api=await dashboard.fetch(new Request('https://offline.invalid/api/integration-result'));
assert.equal(api.status,200);const j=await api.json();assert.equal(j.status,'HISTORICAL_RUN');assert.deepEqual(j.report,r);
const page=await dashboard.fetch(new Request('https://offline.invalid/dashboard?q=KRW-BTC'));
assert.equal(page.status,200);const html=await page.text();assert(html.includes('이전 검색 결과 · 현재 신호 아님'));assert(html.includes('KRW-BTC'));assert(html.includes(r.runId));
assert.equal((await dashboard.fetch(new Request('https://offline.invalid/dashboard',{method:'POST'}))).status,405);
console.log('PASS exact report SHA, matching DB run/state/scope, mismatched receipt rejection, existing dashboard API equality, historical warning, BTC search, write denial');
console.log(JSON.stringify({runId:r.runId,scope:r.detailScope,valid:r.valid,partial:r.partial,invalid:r.invalid,dbCandleVariants:db.candleVariantsChecked,dbTradePages:db.tradePagesChecked,dbGaps:db.activeGapsChecked,mode:db.mode}));
