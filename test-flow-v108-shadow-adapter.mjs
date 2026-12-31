import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Q,M,hash,buildFlow,at} from './trade-flow-research.mjs';
import {snapshotShadow,outcomeFor,assessSnapshots} from './flow-v108-shadow-adapter.mjs';
const {approvedGrades,POLICY}=await import(pathToFileURL(resolve(process.env.DARK_OPERATIONAL_DIR??'frozen-operational','approved-grades-v108.mjs')).href);
const t=Date.parse('2026-12-31T20:00:00+09:00'),market='KRW-TEST',start=t-2*Q,safe={entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
const pack=a=>{const body=JSON.stringify(a);return {body,sha256:hash(body)};};
function fixture(){
 const tick=[],mins=[];let id=9007199254740993n;
 for(let i=0;i<30;i++){
  const x=start+i*M,b=i<15?30:150,s=i<15?70:50;
  tick.push({market,timestamp:x+1,sequential_id:String(id++),trade_price:99,trade_volume:s,ask_bid:'ASK'},{market,timestamp:x+2,sequential_id:String(id++),trade_price:100,trade_volume:b,ask_bid:'BID'});
  mins.push({start:x,end:x+M,open:99,high:100,low:99,close:100,volume:b+s,turnover:99*s+100*b});
 }
 const sets={};for(const [tf,u] of Object.entries({'15m':Q,'30m':2*Q,'1h':4*Q,'4h':16*Q})){
  const end=Math.floor((t+32400000)/u)*u-32400000;sets[tf]=Array.from({length:200},(_,i)=>({time:end-(200-i)*u,end:end-(199-i)*u,open:99,high:100,low:99,close:100,volume:1e6,turnover:99.5e6}));
 }
 for(let i=0;i<2;i++){const a=mins.slice(i*15,i*15+15),b=sets['15m'][198+i];b.volume=a.reduce((n,x)=>n+x.volume,0);b.turnover=a.reduce((n,x)=>n+x.turnover,0);}
 const sourceRow={symbol:market,marketWarning:'NONE',dataStatus:'OK',turnover24h:1e9,initialTicker:{status:'FRESH'},approvedMinute:{status:'RECONCILED',asOf:t,state:'RECOVERY'},dataHealth:Object.entries(sets).map(([tf,b])=>({tf,expected:b.at(-1).end,sourceFresh:true,count:b.length,latest:true,gaps:[]})),specialResearch:{currentDay7:{verified:true,qualified:true},surge:{discovered:true,low:98,trigger:true,volumeRecovery:true,chasing:false}}};
 const pull={state:'PREPARING',trend:{up:true,atr:2,ma20:98},signals:[{id:'P01',defended:true,continuous:true,level:98}],evidence:{trigger15:true,volumeRecovery:true}};
 const reb={state:'PREPARING',context:{hadDecline:true,drawdownATR:3.5,defended:true,slowSellCandleProxy:true,fourHourCollapse:false,fourHourHeavy:false,fourHourRecovery:true},signals:[{id:'R01',level:98}],evidence:{trigger15:true,volumeRecovery:true}};
 const mom={state:'PREPARING',context:{hourAvailable:true,hourBearish:false},signals:[{id:'M01',level:99}],selectedSignal:'M01',evidence:{breakout15:true,retest15:false,leading:true,volumeRecovery:true}};
 const branches=Object.fromEntries(Object.entries({PULLBACK:pull,REBOUND:reb,MOMENTUM:mom}).map(([k,v])=>[k,{sensitive:v,balanced:v,conservative:v}]));
 const approvalPlans=Object.fromEntries(['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'].map(k=>[k,{plan:{referenceEntry:100,stopTrigger:98,target1:106,netRR:2},errors:[]}]));
 const row={symbol:market,branches:Object.fromEntries(Object.keys(branches).map(k=>[k,{sourceScore:85,corePass:true,review:true,earlyWatch:{watch:true},sourceHard:[],executionGates:[]} ])),context:{flow:{status:'RECONCILED_SUMMARY',side:'BUY'},geometry:{support:{level:99.5,confirmedAt:t-Q},resistance:{level:99.8,confirmedAt:t-Q},supportLoss:false,defended:true,reclaim:true,breakout:false,retest:true}},approvalPlans};
 const bundle=approvedGrades({asOf:t,rows:[{source:sourceRow,sets,branches}]},{report:{asOf:t,rows:[row],...safe},tracking:{}},null);
 const source={analysisAsOf:t,slot:t,finishedAt:t+M,dataRevision:'synthetic-fixture',results:[sourceRow]},archive={schema:1,dataRevision:source.dataRevision,savedAt:t+M,markets:{[market]:sets}};
 const raw={market,start,end:t,source:'SYNTHETIC',pages:[pack(tick)],candles:mins};
 return {bundle,source,archive,market,raw,trade:at(buildFlow(raw),t),tradeSource:'SYNTHETIC'};
}
const f=fixture(),before=JSON.stringify(f.bundle),shadow=snapshotShadow(f);
assert.equal(f.bundle.report.approvedPolicy,POLICY);assert.equal(f.bundle.report.approvedCounts.A,5);
assert.equal(shadow.crossReconciled,true);assert.equal(shadow.rows.length,5);assert.equal(JSON.stringify(f.bundle),before);
for(const r of shadow.rows){assert.equal(r.originalGrade,'A');assert.equal(r.baselineCandidate,true);assert.equal(r.overlay,'SUPPORTS_RESEARCH',r.strategy+':'+r.reason);assert.equal(r.grade,null);assert.equal(r.entryAllowed,false);}
assert.equal(shadow.earliestOutcomeStart,t+Q);
const conflict=structuredClone(f);conflict.trade.current.ohlc.high=105;const p=snapshotShadow(conflict);assert.equal(p.crossReconciled,false);assert(p.rows.every(r=>r.overlay==='UNVERIFIED'&&r.originalGrade==='A'));
const warn=structuredClone(f);warn.source.results[0].marketWarning='CAUTION';assert(snapshotShadow(warn).rows.every(r=>r.overlay==='UNVERIFIED'));
const stale=structuredClone(f);stale.source.results[0].dataHealth[0].sourceFresh=false;assert(snapshotShadow(stale).rows.every(r=>r.overlay==='UNVERIFIED'));
const unverified=structuredClone(f);unverified.bundle.report.rows[0].approvedBranches.PULLBACK={...unverified.bundle.report.rows[0].approvedBranches.PULLBACK,grade:null,validGrade:null,status:'DATA_UNVERIFIED',coreQuality:'UNKNOWN'};assert.equal(snapshotShadow(unverified).rows.find(r=>r.strategy==='PULLBACK').baselineCandidate,null);
const bad=structuredClone(f);bad.bundle.report.rows[0].approvedBranches.PULLBACK.entryAllowed=true;assert.throws(()=>snapshotShadow(bad),/APPROVED_BRANCHES_REQUIRED/);
const future=structuredClone(f);future.archive.markets[market]['15m'].push({...future.archive.markets[market]['15m'].at(-1),time:t,end:t+Q});assert.throws(()=>snapshotShadow(future),/FUTURE/);
const wrong=structuredClone(f);wrong.trade.asOf=t-Q;assert.throws(()=>snapshotShadow(wrong),/CUTOFF/);
const row=shadow.rows[0],a=t+Q,bar=(i,o=100,h=101,l=99,c=100)=>({time:a+i*Q,end:a+(i+1)*Q,open:o,high:h,low:l,close:c,volume:1,turnover:c});
assert.equal(outcomeFor(row,a,[bar(0,100,107,99,106)]).outcome,true);
assert.equal(outcomeFor(row,a,[bar(0,100,103,97,98)]).outcome,false);
assert.equal(outcomeFor(row,a,[bar(0,100,107,97,100)]).reason,'SAME_BAR_ORDER_AMBIGUOUS');
assert.equal(outcomeFor(row,a,[bar(0),bar(2)]).reason,'OUTCOME_GAP_OR_PENDING');
assert.equal(outcomeFor(row,a,[bar(0,107,108,106,107)]).reason,'OPEN_OUTSIDE_PLAN');
assert.equal(outcomeFor(row,a,[bar(0,100,107,99,106)],{costBps:20}).netReturnPct.toFixed(2),'5.80');
const complete=Array.from({length:16},(_,i)=>bar(i));assert.equal(outcomeFor(row,a,complete).reason,'TARGET_NOT_REACHED_IN_HORIZON');
const res=assessSnapshots([shadow],{[market]:[bar(0,100,107,99,106)]},{costBps:20});assert.equal(res.detail.length,5);assert.equal(res.comparison.byStrategy.PULLBACK.overlay.tp,1);assert.equal(res.wholeMarketRecallVerified,false);
assert.throws(()=>assessSnapshots([shadow,shadow],{}),/DUPLICATE/);
assert.throws(()=>assessSnapshots([shadow,{...shadow,source:'BITHUMB_PUBLIC_RAW'}],{}),/MIXED/);
const second={...shadow,asOf:t+Q,earliestOutcomeStart:a+Q};assert.equal(assessSnapshots([shadow,second],{}).coverage.excludedPriorOverlap,5);
console.log(JSON.stringify({marker:'DARK_V108_FLOW_SHADOW_PASS',source:'SYNTHETIC',existingApprovedGrades:f.bundle.report.approvedCounts,shadowRoutes:shadow.rows.map(r=>({kind:r.strategy,overlay:r.overlay,originalGrade:r.originalGrade})),coverage:res.coverage,productionChanged:false,actualMarketVerified:false}));
