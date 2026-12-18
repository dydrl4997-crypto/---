// Full-market read-only runtime; unchanged pinned r14 analysis engine.
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {boot,capturePages,compareArchive} from './state-continuity.mjs';
const [root,out,priorReport,statePath,seedPath]=process.argv.slice(2);
if(!root||!out)throw Error('usage: run-once.mjs EXTRACTED_R14_SCANNER OUTPUT');
const load=n=>import(pathToFileURL(resolve(root,'server',n)).href);
const {scanV104,paceApi}=await load('stability-v104.mjs'),{makeApiV83}=await load('trade-api-v83.mjs');
const inspect=await import(pathToFileURL(resolve(root,'js','data-health.mjs')).href);
const {sameBar}=await load('quality-v104.mjs');
const slotStart=Math.floor(Date.now()/900000)*900000;
if(!priorReport||!statePath||!seedPath)throw Error('CONTINUITY_INPUT_REQUIRED');
const prior=await boot({reportFile:priorReport,stateFile:statePath,seedFile:seedPath,slot:slotStart,inspectBars:inspect.inspectBars});
const pages=capturePages(prior.tradePages,slotStart);
const api=paceApi(makeApiV83(fetch,pages.capture),undefined,100);
const m=await api('v1/market/all',{isDetails:'true'});
const list=[...new Map(m.filter(x=>/^KRW-[A-Z0-9]+$/.test(x.market)).map(x=>[x.market,x])).values()];
if(!list.length)throw Error('MARKET_LIST_EMPTY');
const tickers=[];
for(let i=0;i<list.length;i+=100)tickers.push(...await api('v1/ticker',{markets:list.slice(i,i+100).map(x=>x.market).join(',')}));
const seen=new Map();
for(const t of tickers){
 if(!list.some(x=>x.market===t.market)||seen.has(t.market)||!Number.isFinite(t.trade_price)||t.trade_price<=0||!Number.isFinite(t.acc_trade_price_24h)||t.acc_trade_price_24h<0)throw Error('INVALID_TICKER_COVERAGE');
 seen.set(t.market,t);
}
if(seen.size!==list.length)throw Error('INCOMPLETE_TICKER_COVERAGE');
const symbols=list.map(m=>m.market);
const requestedAt=Date.now(),slot=Math.floor(requestedAt/900000)*900000;
if(slot+900000-requestedAt<500000)throw Error('INSUFFICIENT_SLOT_BUDGET');
if(slot!==slotStart)throw Error('SLOT_CHANGED_DURING_PRECHECK');
const archive=structuredClone(prior.archive),verified=structuredClone(prior.verified),cache=structuredClone(prior.archive);
const started=Date.now();
const result=await scanV104({api,cache,archive,verified,operations:prior.operations,budgetMs:420000,collectOfficialNotices:true});
const conflicts=compareArchive(prior.archive,archive,sameBar);
if(conflicts.length){await mkdir(out,{recursive:true});await writeFile(resolve(out,'conflicts.json'),JSON.stringify(conflicts.slice(0,10000)));throw Error('CANDLE_CONFLICT_QUARANTINED '+conflicts.length);}
const pageState=pages.finish();
const saved={schema:1,version:'8.9',dataRevision:'10.4',savedAt:Date.now(),markets:archive,verified};
await mkdir(out,{recursive:true});
await writeFile(resolve(out,'latest.json'),JSON.stringify(result));
await writeFile(resolve(out,'candles.json'),JSON.stringify(saved));
await writeFile(resolve(out,'continuity-input.json'),JSON.stringify({mode:prior.mode,priorRunId:prior.priorRunId,priorAsOf:prior.priorAsOf,priorQueue:Object.keys(prior.operations.queue).length,previous:prior.previous,quarantined:prior.quarantined,...pageState}));
if(prior.previous)await writeFile(resolve(out,'previous-tracking.json'),JSON.stringify(prior.previous));
await writeFile(resolve(out,'scope.json'),JSON.stringify({mode:'LIVE_FULL_MARKET',requestedAt,fullTickerUniverse:list.length,tickersSeen:seen.size,detailSample:symbols,expectedSlot:slot,quoteMarketCount:seen.size,source:'BITHUMB_PUBLIC_REST',ordersEnabled:false,alertsEnabled:false}));
console.log('DARK_FULL_SCOPE '+JSON.stringify({universe:list.length,tickers:seen.size,detail:symbols.length,status:result.status,valid:result.valid,partial:result.partial,invalid:result.invalid,fullCoverage:result.metrics?.fullCoverage,primary:result.metrics?.primaryCompletedMarkets,primaryFrames:result.metrics?.primaryFrames,requests:result.metrics?.requests,requestErrors:result.metrics?.requestErrors,elapsedMs:Date.now()-started,flowVerified:result.metrics?.flowVerified,flowMarkets:result.metrics?.flowMarkets,notices:result.officialNotices?.status}));
if(!['OK','PARTIAL'].includes(result.status)||result.results?.length!==symbols.length||new Set(result.results.map(r=>r.symbol)).size!==symbols.length||result.results.some(r=>!seen.has(r.symbol))||result.metrics?.tickerCoverage!==symbols.length||!result.metrics?.fullCoverage||result.metrics?.primaryCompletedMarkets!==symbols.length||result.analysisAsOf!==slot||!(result.valid||result.partial)||result.analysisAsOf+900000<=Date.now())throw Error('SOURCE_INCOMPLETE_OR_STALE');
