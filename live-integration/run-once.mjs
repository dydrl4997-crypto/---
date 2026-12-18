// Read-only end-to-end sample. Original r14 strategy and scan engine are not modified.
// Entire KRW ticker universe is queried, but detailed technical scan is explicitly scoped.
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [root,out]=process.argv.slice(2);
if(!root||!out)throw Error('usage: run-once.mjs EXTRACTED_R14_SCANNER OUTPUT');
const load=n=>import(pathToFileURL(resolve(root,'server',n)).href);
const {scanV104,paceApi}=await load('stability-v104.mjs'),{makeApiV83}=await load('trade-api-v83.mjs');
const api=paceApi(makeApiV83(fetch),undefined,100);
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
const symbols=['KRW-BTC','KRW-ETH','KRW-SOL'].filter(s=>seen.has(s));
for(const t of tickers.filter(x=>!symbols.includes(x.market)&&x.acc_trade_price_24h>=3e8).sort((a,b)=>b.acc_trade_price_24h-a.acc_trade_price_24h).slice(0,2))symbols.push(t.market);
if(!symbols.length)throw Error('NO_SAMPLE');
const selected=list.filter(x=>symbols.includes(x.market));
const requestedAt=Date.now();
const archive={},verified={};
const scoped=async(path,params)=>path==='v1/market/all'?selected:api(path,params);
scoped.legacy=api.legacy;
// Data-quality gates and trading research are unchanged. Short run budget only.
const result=await scanV104({api:scoped,archive,verified,budgetMs:180000,collectOfficialNotices:false});
const saved={schema:1,version:'8.9',dataRevision:'10.4',savedAt:Date.now(),markets:archive,verified};
await mkdir(out,{recursive:true});
await writeFile(resolve(out,'latest.json'),JSON.stringify(result));
await writeFile(resolve(out,'candles.json'),JSON.stringify(saved));
await writeFile(resolve(out,'scope.json'),JSON.stringify({mode:'LIVE_SAMPLE',requestedAt,fullTickerUniverse:list.length,tickersSeen:seen.size,detailSample:symbols,quoteMarketCount:seen.size,source:'BITHUMB_PUBLIC_REST',ordersEnabled:false,alertsEnabled:false}));
console.log('DARK_SCAN_SCOPE '+JSON.stringify({universe:list.length,tickers:seen.size,detail:symbols,status:result.status,valid:result.valid,partial:result.partial,invalid:result.invalid,fullSampleCoverage:result.metrics?.fullCoverage,requests:result.metrics?.requests}));
if(!['OK','PARTIAL'].includes(result.status)||result.results?.length!==symbols.length||!result.metrics?.fullCoverage||!(result.valid||result.partial)||result.analysisAsOf+900000<=Date.now())throw Error('SOURCE_INCOMPLETE_OR_STALE');
