// Independent expected outcomes, no live data; compare reference V84 and hand-calculated values.
import assert from 'node:assert/strict';
import {M,STRATEGIES,hash,parseTickPage,buildFlow,at,summarize,strategyObservations,compare} from './trade-flow-research.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.DARK_SCANNER_DIR??'frozen-r14/scanner';
const {parseTradeRows}=await import(pathToFileURL(resolve(root,'server/trade-api-v83.mjs')).href);
const {reconcileTape}=await import(pathToFileURL(resolve(root,'server/flow-v84.mjs')).href);
const market='KRW-TEST',start=Date.parse('2026-12-31T12:00:00+09:00'),end=start+30*M;
const pack=rows=>{const body=JSON.stringify(rows);return {body,sha256:hash(body)};};
const make=(currentBuy=150,currentSell=50,previousBuy=30,previousSell=70)=>{
 const raw=[],candles=[];for(let i=0;i<30;i++){
  const t=start+i*M,b=i<15?previousBuy:currentBuy,s=i<15?previousSell:currentSell;
  const a={market,timestamp:t+1,sequential_id:(9007199254740993n+BigInt(i*2)).toString(),trade_price:1,trade_volume:b,ask_bid:'BID'};
  const z={...a,timestamp:t+2,sequential_id:(BigInt(a.sequential_id)+1n).toString(),trade_volume:s,ask_bid:'ASK'};
  raw.push(a,z);candles.push({start:t,end:t+M,open:1,close:1,low:1,high:1,volume:b+s,turnover:b+s});
 }
 return {raw,candles};
};
const build=(x,pages=[pack(x.raw)],extra={})=>buildFlow({market,start,end,source:'SYNTHETIC',pages,candles:x.candles,...extra});
const contexts=Object.fromEntries(STRATEGIES.map(k=>[k,{asOf:end,baselineCandidate:true,priceVerified:true,supportHeld:true,reclaimed:true,priorSurge:true,higherTimeframeVerified:true,confirmedBreakout:true,aboveResistance:true,compressed:true,notExtended:true}]));
const good=make(),flow=build(good),common=at(flow,end);
assert.equal(common.current.metrics.buyTurnover,2250);
assert.equal(common.current.metrics.sellTurnover,750);
assert.equal(common.current.metrics.buyTurnoverShare,.75);
assert.equal(common.current.metrics.turnoverStrength,300);
assert.equal(common.current.metrics.deltaVolume,1500);
assert.equal(common.halfHour.metrics.deltaVolume,900);
assert.equal(common.hour.status,'UNVERIFIED');
const old=reconcileTape([{time:end-15*M,end,volume:3000,turnover:3000,low:1,high:1}],good.raw,market);
assert.equal(old.status,'VERIFIED');assert.equal(old.buyShare,common.current.metrics.buyTurnoverShare);assert.equal(old.deltaVolume,common.current.metrics.deltaVolume);
const literal='[{"market":"KRW-TEST","timestamp":'+(start+1)+',"sequential_id":9007199254740993,"trade_price":1,"trade_volume":1,"ask_bid":"BID"}]';
assert.equal(parseTickPage(literal,market)[0].id,'9007199254740993');assert.equal(parseTradeRows(literal)[0].sequential_id,'9007199254740993');
const duplicate=build(good,[pack(good.raw),pack([good.raw[1]])]);assert.equal(duplicate.duplicates,1);assert.deepEqual(duplicate.rows,flow.rows);
assert.throws(()=>build(good,[pack(good.raw),pack([{...good.raw[0],ask_bid:'ASK'}])]),/CONFLICTING_ID/);
assert.throws(()=>build(good,[{...pack(good.raw),sha256:'bad'}]),/RAW_DIGEST/);
assert.throws(()=>build(good,[pack([...good.raw,{...good.raw[0],timestamp:end,sequential_id:'1'}])]),/FUTURE/);
assert.throws(()=>build(good,[pack([{...good.raw[0],market:'KRW-OTHER'}])]),/TICK_INVALID/);
assert.throws(()=>build(good,[pack([{...good.raw[0],ask_bid:'UNKNOWN'}])]),/TICK_INVALID/);
const missing=build(good,[pack(good.raw.slice(0,-1))]);assert.equal(at(missing,end).current.status,'UNVERIFIED');
const missingCandle=build({...good,candles:good.candles.slice(1)});assert.equal(at(missingCandle,end).previous.status,'UNVERIFIED');
const partial=build(good,[pack(good.raw)],{coverageStart:start+M});assert.equal(at(partial,end).previous.status,'UNVERIFIED');
const alteredCandle=structuredClone(good);alteredCandle.candles.at(-1).high=2;assert.equal(at(build(alteredCandle),end).current.status,'UNVERIFIED');
const zero=structuredClone(good);zero.raw=zero.raw.slice(0,-2);zero.candles.at(-1).volume=0;zero.candles.at(-1).turnover=0;const noTrade=build(zero);assert.equal(at(noTrade,end).minute.status,'VERIFIED_NO_TRADE');assert.equal(at(noTrade,end).minute.metrics.turnoverStrength,null);
const allBid=make(150,1);allBid.raw=allBid.raw.filter(x=>x.ask_bid==='BID'||x.timestamp<end-15*M);for(const c of allBid.candles.slice(15)){c.volume=150;c.turnover=150;}assert.equal(at(build(allBid),end).current.metrics.turnoverStrength,null);
const goodObs=strategyObservations(common,contexts),badObs=strategyObservations(at(build(make(30,170)),end),contexts),unknownObs=strategyObservations(at(missing,end),contexts);
const flags={PULLBACK:'supportHeld',SURGE_PULLBACK:'priorSurge',REBOUND:'higherTimeframeVerified',BREAKOUT:'confirmedBreakout',EARLY_SURGE:'compressed'};
const cases=[];
for(const k of STRATEGIES){
 assert.equal(goodObs.strategies[k].state,'SUPPORTS_RESEARCH');
 assert.equal(badObs.strategies[k].state,'DOES_NOT_CONFIRM');
 assert.equal(unknownObs.strategies[k].state,'UNVERIFIED');
 assert.deepEqual(goodObs.strategies[k].evidenceFamilies,['ACTUAL_TRADE_FLOW']);
 assert.equal(goodObs.strategies[k].grade,null);assert.equal(goodObs.strategies[k].entryAllowed,false);
 const reject=strategyObservations(common,{...contexts,[k]:{...contexts[k],[flags[k]]:false}});assert.equal(reject.strategies[k].state,'DOES_NOT_CONFIRM');
 const stale=strategyObservations(common,{...contexts,[k]:{...contexts[k],asOf:end-M}});assert.equal(stale.strategies[k].state,'UNVERIFIED');
 // Deliberately include both a true case with adverse flow and a false case
 // with apparently supportive flow. These pre-labelled hypothetical outcomes
 // are not evidence of strategy improvement.
 const examples=[
  ['good',true,true,goodObs.strategies[k].state],
  ['false-adverse',true,false,badObs.strategies[k].state],
  ['false-supportive',true,false,goodObs.strategies[k].state],
  ['true-adverse',true,true,badObs.strategies[k].state],
  ['no-baseline',false,false,strategyObservations(common,{...contexts,[k]:{...contexts[k],baselineCandidate:false}}).strategies[k].state],
  ['unknown',true,true,unknownObs.strategies[k].state],
  ['pending',true,null,goodObs.strategies[k].state]
 ];
 for(const [id,baselineCandidate,outcome,state] of examples)cases.push({id,strategy:k,baselineCandidate,outcome,state});
}
// Compare at historical prefix; altering a later minute cannot alter earlier result.
const revised=make(150,50);revised.raw.at(-1).trade_volume=999;revised.candles.at(-1).volume=1149;revised.candles.at(-1).turnover=1149;
assert.deepEqual(at(build(revised),end-M),at(flow,end-M));
const result=compare(cases);
for(const k of STRATEGIES){
 const r=result.byStrategy[k];assert.equal(r.total,7);assert.equal(r.unresolved,2);
 assert.deepEqual([r.baseline.tp,r.baseline.fp,r.baseline.fn,r.baseline.tn],[2,2,0,1]);
 assert.deepEqual([r.overlay.tp,r.overlay.fp,r.overlay.fn,r.overlay.tn],[1,1,1,2]);
 assert.equal(r.baseline.recall,1);assert.equal(r.overlay.recall,.5);assert.equal(r.overlay.falsePositiveRate,1/3);
}
assert.throws(()=>compare([...cases,cases[0]]),/COMPARISON_INPUT/);
console.log(JSON.stringify({marker:'DARK_TRADE_FLOW_SYNTHETIC_PASS',source:'SYNTHETIC',strategies:STRATEGIES.length,comparisonCases:cases.length,reference:'V83/V84 exact ID + reconciled same-window turnover and delta',comparison:result,realMarketVerified:false}));
