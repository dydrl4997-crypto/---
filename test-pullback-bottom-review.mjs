import assert from 'node:assert/strict';
import {inspectBottomFrame,reviewBottoms,routeBottomReview} from './pullback-bottom-review.mjs';
const t=Date.parse('2026-12-31T20:00:00+09:00'), Q=900000, checks=[];
const check=(name,fn)=>{fn();checks.push(name);};
function fixture(tf='15m',opts={}){
 const u=tf==='1h'?4*Q:Q, n=48;
 // Controlled geometry: no other strict local lows except the indicated valleys.
 const prices=Array(n).fill(104), lows=opts.triple?[25,31,37]:[25,37];
 for(const i of lows){prices[i]=100;prices[i-1]=102;prices[i+1]=102;}
 prices[43]=104;prices[44]=104;prices[45]=104;prices[46]=104;prices[47]=opts.last??105;
 if(opts.broken){prices[43]=98;prices[44]=98;prices[45]=104;}
 if(opts.unconfirmed){prices[46]=99;prices[47]=100;}
 const bars=prices.map((close,i)=>({time:t-(n-i)*u,end:t-(n-i-1)*u,open:close-.1,close,high:close+.2,low:close-.2,volume:i===47?(opts.vol??180):100,turnover:i===47?(opts.turnover??(opts.vol??180)*close):100*close}));
 const health={tf,sourceFresh:true,latest:true,expected:t,count:bars.length,gaps:[]};
 return {bars,health};
}
const inspect=f=>inspectBottomFrame(f.bars,f.health,f.health.tf,t);
check('double_bottom_neckline_volume',()=>{const r=inspect(fixture());assert.equal(r.pattern.kind,'DOUBLE_BOTTOM');assert.equal(r.state,'NECKLINE_VOLUME_CONFIRMED');assert(r.activity.recovered);assert(r.pattern.confirmedAt<t-Q);});
check('triple_not_double',()=>{const r=inspect(fixture('15m',{triple:true}));assert.equal(r.pattern.kind,'TRIPLE_BOTTOM');assert.equal(r.pattern.pivotTimes.length,3);assert.equal(r.state,'NECKLINE_VOLUME_CONFIRMED');});
check('low_volume_wait',()=>assert.equal(inspect(fixture('15m',{vol:100})).state,'NECKLINE_VOLUME_WAIT'));
check('volume_without_turnover_wait',()=>assert.equal(inspect(fixture('15m',{turnover:10000})).state,'NECKLINE_VOLUME_WAIT'));
check('rebound_below_neckline',()=>{const f=fixture('15m',{last:104.1});assert.equal(inspect(f).state,'REBOUND_VOLUME_CONFIRMED');});
check('rebound_without_volume',()=>assert.equal(inspect(fixture('15m',{last:104.1,vol:100})).state,'REBOUND_VOLUME_WAIT'));
check('volume_without_rebound',()=>{const f=fixture('15m',{last:104});assert.equal(inspect(f).state,'BOTTOM_WATCH');});
check('broken_support',()=>assert.equal(inspect(fixture('15m',{broken:true})).state,'STRUCTURE_BROKEN'));
check('unconfirmed_recent_low_not_pivot',()=>{const r=inspect(fixture('15m',{unconfirmed:true}));assert(r.pattern.pivotTimes.every(x=>x<=t-3*Q));assert.equal(r.state,'STRUCTURE_BROKEN');});
check('gap_no_fabricated_candle',()=>{const f=fixture();f.bars.splice(30,1);f.health.count--;assert.equal(inspect(f).state,'UNVERIFIED');});
check('stale_source',()=>{const f=fixture();f.health.sourceFresh=false;assert.equal(inspect(f).state,'UNVERIFIED');});
check('future_bar',()=>{const f=fixture();f.bars.at(-1).time+=Q;f.bars.at(-1).end+=Q;assert.equal(inspect(f).state,'UNVERIFIED');});
check('duplicate_bar',()=>{const f=fixture();f.bars[20]={...f.bars[19]};assert.equal(inspect(f).state,'UNVERIFIED');});
check('flat_no_pattern',()=>{const f=fixture();f.bars.forEach(b=>Object.assign(b,{open:104,close:104,high:104.2,low:103.8}));assert.equal(inspect(f).state,'NO_PATTERN');});
check('extension_recheck',()=>assert.equal(inspect(fixture('15m',{last:112})).state,'EXTENSION_RECHECK'));
function context(){
 const a=fixture('1h'),b=fixture('15m'),frames={'1h':a.bars,'15m':b.bars};
 const source={marketWarning:'NONE',dataStatus:'OK',turnover24h:1e9,initialTicker:{status:'FRESH'},dataHealth:[a.health,b.health],specialResearch:{currentDay7:{verified:true,qualified:true},surge:{discovered:true,low:98,chasing:false}}};
 const quality={strategies:{PULLBACK:{state:'REAL_WINDOW_READY'}},frames:{'1h':{state:'REAL_WINDOW_READY'},'4h':{state:'REAL_WINDOW_READY'}}};
 return {frames,source,quality,asOf:t};
}
const branch={facts:{trendSupport:true,verifiedSurge:true}};
function routes(c,b=branch){const before=JSON.stringify(c),p=reviewBottoms(c),rows=['PULLBACK','SURGE_PULLBACK'].map(k=>routeBottomReview(k,p,b,c.source,c.frames['15m'].at(-1)));assert.equal(JSON.stringify(c),before);assert.equal(p.sharedComputations,1);assert(rows.every(r=>r.grade===null&&r.scoreBonus===0&&!r.entryAllowed&&!r.ordersEnabled&&!r.alertsEnabled));return {p,rows};}
check('both_routes_one_computation',()=>{const {p,rows}=routes(context());assert(p.hourPattern15m.knownBefore15m);assert(rows.every(r=>r.state==='PATTERN_VOLUME_RESEARCH'));assert.equal(p.evidenceFamilies.length,2);});
check('independent_surge_context',()=>{const c=context();c.source.specialResearch.currentDay7.qualified=false;const {rows}=routes(c);assert.equal(rows[0].state,'PATTERN_VOLUME_RESEARCH');assert.equal(rows[1].state,'CONTEXT_RECHECK');});
check('chasing_block',()=>{const c=context();c.source.specialResearch.surge.chasing=true;assert.equal(routes(c).rows[1].state,'CONTEXT_RECHECK');});
check('surge_support_loss',()=>{const c=context();c.source.specialResearch.surge.low=106;assert.equal(routes(c).rows[1].state,'CONTEXT_RECHECK');});
check('hour_trend_required',()=>assert(routes(context(),{facts:{trendSupport:false,verifiedSurge:true}}).rows.every(r=>r.state==='CONTEXT_RECHECK')));
check('warning_block',()=>{const c=context();c.source.marketWarning='CAUTION';assert(routes(c).rows.every(r=>r.state==='OBSERVATION_ONLY'));});
check('liquidity_block',()=>{const c=context();c.source.turnover24h=1e7;assert(routes(c).rows.every(r=>r.state==='OBSERVATION_ONLY'));});
check('higher_timeframe_unverified',()=>{const c=context();c.quality.frames['4h'].state='CORE_UNKNOWN';assert(routes(c).rows.every(r=>r.state==='UNVERIFIED'));});
check('no_trade_not_fabricated',()=>{const c=context();c.quality.strategies.PULLBACK.state='NO_TRADE_OBSERVATION_ONLY';assert(routes(c).rows.every(r=>r.state==='UNVERIFIED'));});
console.log(JSON.stringify({marker:'DARK_PULLBACK_BOTTOM_REVIEW_PASS',source:'SYNTHETIC',checks:checks.length,results:checks,productionChanged:false,actualPerformanceVerified:false}));
