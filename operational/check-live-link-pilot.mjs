// Independently check the DB receipt against the exact fresh scanner payload,
// using the real dashboard module with a local injected transport. No deploy.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createDashboard,validate} from './dashboard.mjs';
const [reportPath,dbPath,summaryPath]=process.argv.slice(2);const raw=readFileSync(reportPath),r=JSON.parse(raw),db=JSON.parse(readFileSync(dbPath));
assert.equal(db.mode,'LOCAL_DB_LINK');assert.equal(db.dbStatus,'IMPORTED_INCREMENTALLY');assert.equal(db.runId,r.runId);assert.equal(db.asOf,r.asOf);assert.equal(db.stateSha256,r.stateReceipt.sha256);assert.equal(db.reportSha256,createHash('sha256').update(raw).digest('hex'));assert.equal(db.marketScope,r.detailScope);assert.equal(db.publicationAuthorized,false);assert(db.candleVariantsChecked>0);assert(validate(r,Date.now()));assert(Date.now()<r.asOf+900000,'PILOT_SLOT_EXPIRED');
const fetcher=async u=>u.includes('attempt-status')?new Response('not available',{status:404}):new Response(raw,{status:200});
const w=createDashboard(fetcher,Date.now),url='https://offline.invalid';const api=await (await w.fetch(new Request(url+'/api/integration-result'))).json();assert.equal(api.status,'RECENT_RUN');assert.deepEqual(api.report,r);
const row=r.rows.find(x=>x.symbol==='KRW-BTC')??r.rows[0],h=await (await w.fetch(new Request(url+'/dashboard?q='+row.symbol))).text();assert(h.includes(row.symbol));assert(h.includes(r.runId));assert(h.includes('최근 확정봉 검색 결과'));
const old=createDashboard(fetcher,()=>r.asOf+900000),oldResult=await (await old.fetch(new Request(url+'/api/integration-result'))).json();assert.equal(oldResult.status,'HISTORICAL_RUN');
const summary={mode:'LIVE_PUBLIC_MARKET_ISOLATED_TEST',runId:r.runId,asOf:r.asOf,finishedAt:r.finishedAt,verifiedAt:Date.now(),scope:r.detailScope,valid:r.valid,partial:r.partial,invalid:r.invalid,sourceStatus:r.sourceStatus,requests:r.requests,requestErrors:r.requestErrors,scanElapsedMs:r.elapsedMs,quoteFresh:r.quoteFresh,quoteRequested:r.quoteRequested,receiptSchema:r.stateReceipt.schema,receiptBytes:r.stateReceipt.bytes,candles:db.candleVariantsChecked,tradePages:db.tradePagesChecked,gaps:db.activeGapsChecked,dbStatus:db.dbStatus,reportSha256:db.reportSha256,stateSha256:db.stateSha256,localDashboard:'RECENT_RUN_SAME_REPORT',staleGuard:'PASS',ordersEnabled:false,alertsEnabled:false,remoteDurabilityVerified:false,published:false,p1Present:!!r.p1,adaptivePresent:!!r.adaptive};
writeFileSync(summaryPath,JSON.stringify(summary));console.log('DARK_LIVE_LINK_PILOT_RESULT '+JSON.stringify(summary));
