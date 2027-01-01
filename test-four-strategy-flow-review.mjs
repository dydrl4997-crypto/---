import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Q,M,hash} from './trade-flow-research.mjs';
import {reviewFour,loadQuality,summarizeReviews,FOUR} from './four-strategy-flow-review.mjs';
const {approvedGrades,POLICY}=await import(pathToFileURL(resolve(process.env.DARK_OPERATIONAL_DIR??'frozen-operational','approved-grades-v108.mjs')).href);
const t=Date.parse('2026-12-31T20:00:00+09:00'),market='KRW-TEST',start=t-2*Q,safe={entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
const pack=a=>{const body=JSON.stringify(a);return {body,sha256:hash(body)};};
function fixture({prior=[30,70],current=[150,50],last=null,retest=false}={}){
 const tick=[],mins=[];let id=9007199254740993n;
 for(let i=0;i<30;i++){
  const x=start+i*M,[b,s]=i<15?prior:i===29&&last?last:current;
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
 const row={symbol:market,branches:Object.fromEntries(Object.keys(branches).map(k=>[k,{sourceScore:85,corePass:true,review:true,earlyWatch:{watch:true},sourceHard:[],executionGates:[]} ])),context:{flow:{status:'RECONCILED_SUMMARY',side:'BUY'},geometry:{support:{level:99.5,confirmedAt:t-Q},resistance:{level:99.8,confirmedAt:t-Q},supportLoss:false,defended:true,reclaim:true,breakout:!retest,retest}},approvalPlans};
 const bundle=approvedGrades({asOf:t,rows:[{source:sourceRow,sets,branches}]},{report:{asOf:t,rows:[row],...safe},tracking:{}},null);
 const source={analysisAsOf:t,slot:t,finishedAt:t+M,dataRevision:'synthetic-fixture',results:[sourceRow]},archive={schema:1,dataRevision:source.dataRevision,savedAt:t+M,markets:{[market]:sets}};
 const raw={market,start,end:t,source:'SYNTHETIC',pages:[pack(tick)],candles:mins};
 return {bundle,source,archive,market,raw,baselineProvenance:'SYNTHETIC'};
}

const decisionQuality=await loadQuality(process.env.DARK_OPERATIONAL_DIR??'frozen-operational');
const run=f=>{const before=JSON.stringify(f),r=reviewFour({...f,decisionQuality});assert.equal(JSON.stringify(f),before);assert.equal(r.rows.length,4);assert.equal(r.commonAggregations,1);assert.equal(r.bottomPatterns.sharedComputations,1);assert(r.rows.filter(x=>['PULLBACK','SURGE_PULLBACK'].includes(x.strategy)).every(x=>x.bottomPattern?.scoreBonus===0&&x.bottomPattern.grade===null&&!x.bottomPattern.entryAllowed&&!x.bottomPattern.ordersEnabled&&!x.bottomPattern.alertsEnabled));assert(r.rows.filter(x=>['REBOUND','BREAKOUT'].includes(x.strategy)).every(x=>!Object.hasOwn(x,'bottomPattern')));assert(r.rows.every(x=>x.grade===null&&!x.entryAllowed&&!x.ordersEnabled&&!x.alertsEnabled));return r;};
const checks=[];
const check=(name,f,fn)=>{const r=run(f);fn(r);checks.push({name,results:Object.fromEntries(r.rows.map(x=>[x.strategy,{state:x.state,reason:x.reason,originalGrade:x.originalGrade,originalOverlay:x.originalOverlay}]))});return r;};
const positive=check('positive',fixture(),r=>{assert(r.crossReconciled);assert(r.rows.every(x=>x.state==='SUPPORTS_RESEARCH'&&x.originalGrade==='A'));});
check('buy_share_up_absolute_bid_down',fixture({current:[20,5]}),r=>{assert(r.commonFlow.shareChange>.1&&!r.commonFlow.bidUp);assert(r.rows.every(x=>x.reason==='SHARE_UP_ABSOLUTE_BID_NOT_UP'));});
check('rebound_ask_increases',fixture({current:[220,100]}),r=>{assert(r.commonFlow.askUp);assert.equal(r.rows.find(x=>x.strategy==='REBOUND').reason,'REBOUND_ASK_TURNOVER_INCREASED');assert.equal(r.rows.find(x=>x.strategy==='REBOUND').originalOverlay,'SUPPORTS_RESEARCH');assert.equal(r.rows.find(x=>x.strategy==='PULLBACK').state,'FLOW_NOT_CONFIRMED');});
check('retest_not_fresh_breakout',fixture({retest:true}),r=>assert.equal(r.rows.find(x=>x.strategy==='BREAKOUT').state,'RETEST_REVIEW'));
check('thin_last_minute',fixture({last:[1.5,.5]}),r=>{assert(r.commonFlow.minuteBelowWindowAverage);assert(r.rows.every(x=>x.reason==='LAST_MINUTE_ACTIVITY_BELOW_WINDOW_AVERAGE'));});
const missing=fixture();missing.raw.candles.pop();check('missing_minute',missing,r=>{assert(!r.crossReconciled);assert(r.rows.every(x=>x.state==='UNVERIFIED'&&x.originalGrade==='A'));});
const stale=fixture();stale.source.results[0].dataHealth.find(h=>h.tf==='4h').sourceFresh=false;check('stale_four_hour',stale,r=>assert(r.rows.every(x=>x.reason==='UPPER_OR_CORE_WINDOW_UNVERIFIED')));
const weak=fixture();const row=weak.bundle.report.rows[0];row.approvedBranches.PULLBACK.grade=row.approvedBranches.PULLBACK.validGrade='B';row.approvedBranches.SURGE_PULLBACK.grade=row.approvedBranches.SURGE_PULLBACK.validGrade='BMINUS';
check('preparation_grades_preserved',weak,r=>{assert.equal(r.rows[0].state,'PREPARATION_REVIEW');assert.equal(r.rows[1].state,'PREPARATION_REVIEW');assert.equal(r.rows[0].originalGrade,'B');assert.equal(r.rows[1].originalGrade,'BMINUS');});
const not=fixture();not.bundle.report.rows[0].approvedBranches.BREAKOUT.grade=not.bundle.report.rows[0].approvedBranches.BREAKOUT.validGrade=null;not.bundle.report.rows[0].approvedBranches.BREAKOUT.status='NO_SETUP';check('baseline_non_candidate',not,r=>assert.equal(r.rows.find(x=>x.strategy==='BREAKOUT').state,'NO_BASELINE_CANDIDATE'));
const below=fixture();below.source.results[0].turnover24h=1e7;check('liquidity_guard',below,r=>assert(r.rows.every(x=>x.state==='UNVERIFIED')));
const altered=fixture();altered.raw.pages[0].body+=' ';assert.throws(()=>run(altered),/RAW_DIGEST/);
const wrong=fixture();wrong.raw.end-=Q;assert.throws(()=>run(wrong),/CUTOFF/);
assert.throws(()=>summarizeReviews([positive,positive]),/DUPLICATE/);
assert.throws(()=>summarizeReviews([positive,{...positive,source:'USER_PROVIDED_RAW',market:'KRW-OTHER'}]),/MIXED/);
const summary=summarizeReviews([positive]);assert(FOUR.every(k=>summary.byStrategy[k].total===1));
console.log(JSON.stringify({marker:'DARK_FOUR_STRATEGY_FLOW_REVIEW_PASS',source:'SYNTHETIC',scenarios:checks.length,routeEvaluations:checks.length*4,additionalGuards:4,checks,productionChanged:false,actualPerformanceVerified:false}));
