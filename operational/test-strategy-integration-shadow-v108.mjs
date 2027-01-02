import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {analyzeCommonTrade,fetchFlowWithCommon,attachCommonFlowDiagnostics} from './common-trade-shadow-v108.mjs';
import {enrichEvidence} from './candidate-evidence-v108.mjs';
import {collectCurrent} from './current-v108-collect-daily.mjs';
import {run} from './current-v108-snapshot.mjs';
import {flowComparison,routeFlow} from './strategy-integration-shadow-v108.mjs';
import {compact} from './daily-v108-compact.mjs';
const root=resolve(process.env.DARK_R14_ROOT??'../r14/scanner'),imp=p=>import(pathToFileURL(resolve(root,p)).href);
const {normalizeTick,fetchFlow,reconcileTape}=await imp('server/flow-v84.mjs');
const {parseTradeRows}=await imp('server/trade-api-v83.mjs');
const Q=900000,t=Date.parse('2026-12-23T20:00:00+09:00'),market='KRW-TEST',now=t+61000;
const tick=(ts,id,p=100,q=1,side='BID',m=market)=>({timestamp:ts,sequential_id:String(id),market:m,trade_price:p,trade_volume:q,ask_bid:side});
function fixture(){const bars=[],ticks=[];let n=90071992547409990n;
 for(let j=0;j<4;j++){const start=t-(4-j)*Q;const a=Array.from({length:6},(_,i)=>tick(start+i*150000+1000,n++,100+i,1,i%2===0?'BID':'ASK'));ticks.push(...a);bars.push({time:start,end:start+Q,open:100,high:105,low:100,close:105,volume:6,turnover:615});}
 return {bars,ticks:ticks.reverse()};}
const evaluate=(f=fixture())=>analyzeCommonTrade({market,asOf:t,...f,tape:f.tape??reconcileTape(f.bars,f.ticks,market),normalizeTick});
test('verified full OHLCV, independent sums, KRW and volume, 3x5min, exact 1h CVD',()=>{const a=evaluate();assert.equal(a.status,'VERIFIED_SHADOW');assert.equal(a.latest.buyTurnover,306);assert.equal(a.latest.sellTurnover,309);assert.equal(a.latest.netTurnover,-3);assert.equal(a.latest.netVolume,0);assert.equal(a.latest.trades,6);assert.equal(a.segments.length,3);assert.equal(a.segments.reduce((n,x)=>n+x.turnover,0),615);assert.deepEqual(a.cvd1h,[0,0,0,0]);assert.equal(a.largeTrade,null);assert.equal(a.entryAllowed,false);assert.equal(a.gradeOverride,false);});
test('exact int64 preservation and stable identity',()=>{const v=parseTradeRows('[{"sequential_id":90071992547409991}]');assert.equal(v[0].sequential_id,'90071992547409991');assert.equal(evaluate().evidenceId,evaluate().evidenceId);});
test('future trades not counted',()=>{const f=fixture();f.ticks.unshift(tick(t,999,100,999));assert.equal(evaluate(f).evidenceId,evaluate().evidenceId);});
test('identical duplicate and conflicting ID rejected, legacy unchanged',()=>{for(const q of [1,2]){const f=fixture();f.ticks.push({...f.ticks.at(-1),trade_volume:q});const old=reconcileTape(f.bars,f.ticks,market);const a=evaluate({...f,tape:old});assert.equal(a.status,'UNVERIFIED');assert.equal(a.latest,undefined);}});
test('unsafe numeric ID, wrong market, invalid side, missing and false OHLC rejected',()=>{for(const mut of [f=>f.ticks[0].sequential_id=9007199254740992,f=>f.ticks[0].market='KRW-OTHER',f=>f.ticks[0].ask_bid='UNKNOWN',f=>f.ticks.shift(),f=>f.bars.at(-1).open=104]){const f=fixture();mut(f);assert.equal(evaluate(f).status,'UNVERIFIED');}});
test('new shadow rejects incomplete legacy even if raw exists',()=>{const f=fixture();assert.equal(evaluate({...f,tape:{status:'UNVERIFIED'}}).status,'UNVERIFIED');});
test('same totals with fabricated close rejected while original V84 behavior preserved',()=>{const f=fixture();f.bars.at(-1).close=103;const old=reconcileTape(f.bars,f.ticks,market);assert.equal(old.status,'VERIFIED');assert.equal(evaluate({...f,tape:old}).status,'UNVERIFIED');});
test('empty verified segment is observation only, not a manufactured candle',()=>{const bars=[{time:t-Q,end:t,open:100,close:100,high:100,low:100,volume:2,turnover:200}],ticks=[tick(t-1000,1),tick(t-2000,2)];const a=evaluate({bars,ticks});assert.equal(a.status,'VERIFIED_SHADOW');assert.equal(a.segments[0].state,'NO_TRADES_IN_RECONCILED_TAPE');assert.equal(a.segments[0].buyShare,null);assert.equal(a.persistence,'INSUFFICIENT_ACTIVE_WINDOWS');});
test('active buying persistence, exploratory large-trade metric without whale identity',()=>{const ticks=Array.from({length:21},(_,i)=>tick(t-Q+1000+i*40000,i+1,100,i===20?20:1)).reverse(),bars=[{time:t-Q,end:t,open:100,close:100,high:100,low:100,volume:40,turnover:4000}];const a=evaluate({bars,ticks});assert.equal(a.persistence,'CONSISTENT_BUY');assert.equal(a.largeTrade.count,1);assert.equal(a.largeTrade.share,.5);assert.equal(a.latest.strength,null);});
test('bounded wrapper uses identical API calls and returns untouched legacy tape',async()=>{const f=fixture(),calls=[];const api=async(p,a)=>{calls.push([p,a]);return f.ticks;};const old=await fetchFlow(api,market,f.bars,()=>{},3);const baseline=structuredClone(calls);calls.length=0;const out=await fetchFlowWithCommon({fetchFlow,normalizeTick,api,market,bars:f.bars,guard:()=>{},maxPages:3,asOf:t});assert.deepEqual(calls,baseline);assert.deepEqual(out.tape,old);assert.equal(out.common.status,'VERIFIED_SHADOW');});
test('API error remains unknown, no retry added',async()=>{let calls=0;const out=await fetchFlowWithCommon({fetchFlow,normalizeTick,api:async()=>{calls++;throw Error('HTTP 429');},market,bars:fixture().bars,guard:()=>{},asOf:t});assert.equal(calls,1);assert.equal(out.tape.status,'UNVERIFIED');assert.equal(out.common.status,'UNVERIFIED');});
const K=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'];
test('five strategy refs share exactly one evidence ID and grade unchanged; final quality mismatch blocks',()=>{const f=fixture(),c=evaluate(f),tape=reconcileTape(f.bars,f.ticks,market),source={analysisAsOf:t,results:[{symbol:market,flow:{tape,common:c},dataHealth:[{tf:'15m',sourceFresh:true,latest:true}]}]},archive={markets:{[market]:{'15m':f.bars}}};const r={report:{rows:[{symbol:market,approvedBranches:Object.fromEntries(K.map(k=>[k,{grade:'B',entryAllowed:false}]))}]}};attachCommonFlowDiagnostics(r,source,archive);assert.equal(r.report.commonTradeShadow.verified,1);assert(new Set(Object.values(r.report.rows[0].approvedBranches).map(x=>x.commonTradeShadowRef.evidenceId)).size===1);assert(Object.values(r.report.rows[0].approvedBranches).every(x=>x.grade==='B'&&!x.entryAllowed));source.results[0].dataHealth[0].sourceFresh=false;attachCommonFlowDiagnostics(r,source,archive);assert.equal(r.report.commonTradeShadow.unverified,1);assert(Object.values(r.report.rows[0].approvedBranches).every(x=>x.commonTradeShadowRef.evidenceId===null));});
test('actual candidate enrichment caller reuses API and attaches diagnostics',async()=>{const f=fixture(),source={analysisAsOf:t,finishedAt:now,results:[{symbol:market,marketWarning:'NONE',dataStatus:'OK',turnover24h:4e8,dataHealth:[{tf:'15m',sourceFresh:true,latest:true}],flow:{tape:{status:'UNVERIFIED'}},initialTicker:{status:'FRESH'}}]},archive={markets:{[market]:{'15m':f.bars}}},preliminary={rows:[{symbol:market,branches:{PULLBACK:{currentGrade:'B',currentValidGrade:'B',corePass:true,status:'TRACK',profiles:{balanced:{state:'DISCOVERED'}},score:65}}}]};
 let calls=0;const api=async(p,a)=>{calls++;return p==='v1/ticker'?[{market,trade_price:105,trade_timestamp:now-1000,timestamp:now-500,acc_trade_price_24h:4e8}]:f.ticks;};const before=structuredClone(source);const x=await enrichEvidence(root,{source,archive,preliminary,api,now:()=>now,limit:1});assert.equal(calls,2);assert.deepEqual(source,before);assert.equal(x.source.results[0].flow.common.status,'VERIFIED_SHADOW');});
test('actual collection -> full V108 snapshot -> compact, one evidence/five refs, no API or grade/feed change',async()=>{
 const symbols=['KRW-BTC',market],calls=[];const iso=x=>new Date(x).toISOString().slice(0,19);
 const api=async(p,a)=>{calls.push([p,a]);if(p==='v1/market/all')return symbols.map(market=>({market,korean_name:market,market_warning:'NONE'}));if(p==='v1/ticker')return a.markets.split(',').map(market=>({market,trade_price:100,trade_timestamp:now-1000,timestamp:now-500,acc_trade_price_24h:1e9}));if(p==='v1/trades/ticks')return [tick(t-1000,1001,100,1,'BID',a.market),tick(t-2000,1000,100,1,'ASK',a.market)];
 const u=+p.split('/').at(-1),end=Date.parse(a.to.replace(' ','T')+'+09:00'),step=u*60000;return Array.from({length:a.count},(_,i)=>{const x=end-(i+1)*step;return {market:a.market,unit:u,candle_date_time_utc:iso(x),candle_date_time_kst:iso(x+32400000),opening_price:100,high_price:100,low_price:100,trade_price:100,candle_acc_trade_volume:2,candle_acc_trade_price:200};});};
 const baseCollect=(await import('../baseline/current-v108-collect-daily.mjs')).collectCurrent,baseRun=(await import('../baseline/current-v108-snapshot.mjs')).run;
 const opts={api,now:()=>now,flowSymbols:[market]};const a=await baseCollect(root,symbols,opts),baseCalls=structuredClone(calls);calls.length=0;const b=await collectCurrent(root,symbols,opts);assert.deepEqual(calls,baseCalls);assert.deepEqual(a.archive,b.archive);assert.deepEqual(a.stats,b.stats);assert.equal(b.source.results[1].flow.common.status,'VERIFIED_SHADOW');
 a.source.qualityPolicy=b.source.qualityPolicy='V108_RECENT_CORE_V1';
 const dir=await mkdtemp(join(tmpdir(),'dark-l01-'));try{const ar=await baseRun(root,a.source,a.archive,join(dir,'before.json')),br=await run(root,b.source,b.archive,join(dir,'after.json'));const clean=structuredClone(br);delete clean.report.strategyIntegrationShadow;for(const row of clean.report.rows){delete row.strategyIntegrationShadow;if(row.commonTradeShadow){delete row.commonTradeShadow.comparison;delete row.commonTradeShadow.cvdBarProofs;}}
 assert.equal(br.report.strategyIntegrationShadow.scope,2);for(const row of br.report.rows){assert.equal(Object.keys(row.strategyIntegrationShadow.routes).length,5);assert.equal(row.strategyIntegrationShadow.bottom.sharedComputations,1);assert(Object.values(row.strategyIntegrationShadow.routes).every(r=>!r.entryAllowed&&!r.gradeOverride));}
 assert.equal(br.report.strategyIntegrationShadow.actualPerformanceVerified,false);
 delete clean.report.commonTradeShadow.cvdInvalidated;assert.deepEqual(clean,ar);assert.equal(br.report.commonTradeShadow.verified,1);assert.equal(br.report.commonTradeShadow.notRequested,1);
 const selection=symbols.map(symbol=>({symbol,reason:'SYNTHETIC_TEST'}));const args=[selection,{universe:2},{calls:baseCalls.length},'fixture','frozen',now];
 assert.deepEqual(compact(ar,a.source,...args),compact(br,b.source,...args));}finally{await rm(dir,{recursive:true,force:true});}
});


test('L01 prior and last-minute evidence stays explicitly separate from 1m candle proof',()=>{
 const e=evaluate();assert.equal(e.comparison.previous.end,t-Q);assert.equal(e.comparison.previous.buyTurnover,306);assert.equal(e.comparison.minute.basis,'RECONCILED_15M_TAPE_SUBWINDOW_NOT_INDEPENDENT_1M_OHLC');assert.equal(flowComparison(e,null,t),null); // last minute truly has no trades
 const f=fixture();f.ticks=f.ticks.filter(x=>x.timestamp>=t-Q);assert.equal(evaluate(f).comparison.previous,null);
});
const b={facts:{structure:true},status:'TRACK',hard:[]},g={reclaim:true,defended:true,breakout:true},f={buyShare:.7,priorBuyShare:.35,shareChange:.35,bidUp:true,askDown:true,askUp:false,activityRatio:1.5,minuteBuyShare:.8,minuteBelowWindowAverage:false,minuteOHLCStatus:'SEPARATE_1M_AGGREGATE_RECONCILED'};
test('five distinct flow routes and safe evidence',()=>{for(const k of K){const x=routeFlow(k,b,g,f,true,{status:'BREAKOUT_RESEARCH'});assert.equal(x.state,'SUPPORTS_RESEARCH');assert.deepEqual(x.evidenceFamilies,['ACTUAL_TRADE_FLOW']);assert.equal(x.gradeOverride,false);}});
test('share alone, ASK increase in rebound, retest, last-minute, compression and absent proof do not confirm',()=>{
 assert.equal(routeFlow('PULLBACK',b,g,{...f,bidUp:false},true).state,'MIXED_FLOW_REVIEW');
 assert.equal(routeFlow('REBOUND',b,g,{...f,askUp:true},true).state,'MIXED_FLOW_REVIEW');
 assert.equal(routeFlow('BREAKOUT',b,{...g,breakout:false,retest:true},f,true).state,'RETEST_REVIEW');
 assert.equal(routeFlow('PULLBACK',b,g,{...f,minuteBelowWindowAverage:true},true).state,'FLOW_NOT_CONFIRMED');
 assert.equal(routeFlow('MOMENTUM',b,g,f,true,{status:'NO_COMPRESSION'}).state,'CONTEXT_RECHECK');
 assert.equal(routeFlow('PULLBACK',b,g,{...f,minuteOHLCStatus:'UNVERIFIED'},true).state,'UNVERIFIED');
 assert.equal(routeFlow('PULLBACK',b,g,f,false).state,'UNVERIFIED');
 assert.equal(routeFlow('SURGE_PULLBACK',{...b,facts:{verifiedSurge:false}},g,f,true).state,'CONTEXT_RECHECK');
});
