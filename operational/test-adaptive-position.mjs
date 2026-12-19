import assert from 'node:assert/strict';import {adaptiveExit} from './adaptive-position-review.mjs';
const t=1800000000000,now=t+1000,base={action:'MONITOR',ordersEnabled:false,alertsEnabled:false,highWater:104};
const p={symbol:'KRW-X',kind:'HYPOTHETICAL',strategy:'PULLBACK',entry:100,stop:95,quantity:2,openedAt:t-3600000,highWater:104,target1:110,target2:120,target1Taken:false,target2Taken:false,quote:{symbol:'KRW-X',price:104,verified:true,tradeAt:now}};
const m={symbol:p.symbol,exitStyle:'STRUCTURE_TRAIL_REVIEW',route:{asOf:t,current:'PULLBACK'},context:{valid:true,trends:{'1h':'UP','15m':'UP'},support:98,resistance:105}};
const r=(x=p,y=base,z=m)=>adaptiveExit(x,y,z,now,t);
assert.equal(r().action,'MONITOR');
assert.equal(r({...p,quote:{...p.quote,price:94}},base,{...m,route:{asOf:t,current:'REBOUND'}}).action,'STOP_REVIEW');
let out=r({...p,highWater:110,trailingStop:105,quote:{...p.quote,price:104}},base,{...m,route:{asOf:t,current:'REBOUND'}});assert.equal(out.action,'TRAIL_EXIT_REVIEW');assert.equal(out.protectionFloor,105);
assert.equal(r(p,base,{...m,context:{...m.context,resistanceFailure:true,weakActivity:true}}).action,'SHORT_PROFIT_REVIEW');
assert.equal(r(p,base,{...m,context:{...m.context,valid:false}}).action,'MONITOR_UNVERIFIED');
assert.equal(r(p,base,{...m,context:{...m.context,support:106,supportLoss:true}}).action,'DEFENSE_REVIEW');
assert.equal(r({...p,openedAt:t-3*3600000,quote:{...p.quote,price:101}},base,{...m,route:{asOf:t,current:'REBOUND'},context:{...m.context,weakActivity:true,trends:{'1h':'UP','15m':'DOWN'}}}).action,'TIME_EXIT_REVIEW');
assert.equal(r(p,{...base,action:'PARTIAL_PROFIT_REVIEW'},{...m,route:{asOf:t,current:'REBOUND'}}).action,'PARTIAL_PROFIT_REVIEW');
assert.equal(r({...p,quote:{...p.quote,tradeAt:now-31000}}).action,'UNVERIFIED');
assert.equal(r({...p,trailingStop:-1,quote:{...p.quote,price:94}}).action,'STOP_REVIEW');
assert.equal(r(p,{...base,action:'PARTIAL_PROFIT_REVIEW'},{...m,context:{...m.context,support:106,supportLoss:true}}).action,'DEFENSE_REVIEW');
assert.equal(r(null).action,'UNVERIFIED');for(const k of ['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'])assert.equal(r()[k],false);
console.log('PASS: 12 explicit hypothetical exit cases, no auto orders, monotonic defense and original V115 precedence');
if(process.argv[2]){
 const {reviewExplicit}=await import('./adaptive-position-review.mjs');const {pathToFileURL}=await import('node:url');const {resolve}=await import('node:path');
 const source={analysisAsOf:t,finishedAt:t};const flags={ordersEnabled:false,alertsEnabled:false};const wave={asOf:t,rows:[{symbol:p.symbol}],...flags};const strategy={asOf:t,rows:[],sourceComplete:true,...flags};const adaptive={schema:'dark-adaptive-research-v1',asOf:t,rows:{[p.symbol]:m},entryOverride:false,gradeOverride:false,...flags};
 const mod=pathToFileURL(resolve(process.argv[2])).href,stop={...p,quote:{...p.quote,price:94}};
 const rr=await reviewExplicit(source,wave,strategy,adaptive,{now,dailyBuys:1,positions:[stop]},mod);
 assert.equal(rr.rows[0].originalExit.action,'STOP_REVIEW');assert.equal(rr.rows[0].adaptiveExit.action,'STOP_REVIEW');
 assert.equal((await reviewExplicit(source,wave,strategy,adaptive,null,mod)).inputStatus,'NO_POSITION_INPUT');console.log('PASS: original V115 integration and no-position guard');
}
