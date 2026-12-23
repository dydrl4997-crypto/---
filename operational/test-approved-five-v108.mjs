import assert from 'node:assert/strict';
import {approvedGrades,POLICY} from './approved-grades-v108.mjs';
import {minuteEvidence} from './candidate-evidence-v108.mjs';
const t=Date.parse('2026-12-23T20:00:00+09:00'),Q=900000;
function fixture(t,trigger=true,flow='BUY'){
 const sets={};for(const [tf,u] of Object.entries({'15m':Q,'30m':2*Q,'1h':4*Q,'4h':16*Q})){
 const end=Math.floor((t+32400000)/u)*u-32400000;sets[tf]=Array.from({length:200},(_,i)=>({time:end-(200-i)*u,end:end-(199-i)*u,open:100,high:101,low:99,close:100,volume:10,turnover:2e7}));}
 const source={symbol:'KRW-TEST',marketWarning:'NONE',dataStatus:'OK',turnover24h:1e9,initialTicker:{status:'FRESH'},approvedMinute:{status:'RECONCILED',asOf:t,state:'RECOVERY'},dataHealth:Object.entries(sets).map(([tf,b])=>({tf,expected:b.at(-1).end,sourceFresh:true,count:b.length,latest:true,gaps:[]})),specialResearch:{currentDay7:{verified:true,qualified:true},surge:{discovered:true,low:98,trigger,volumeRecovery:true,chasing:false}}};
 const pull={state:'PREPARING',trend:{up:true,atr:2,ma20:98},signals:[{id:'P01',defended:true,continuous:true,level:98}],evidence:{trigger15:trigger,volumeRecovery:true}};
 const reb={state:'PREPARING',context:{hadDecline:true,drawdownATR:3.5,defended:true,slowSellCandleProxy:true,fourHourCollapse:false,fourHourHeavy:false,fourHourRecovery:true},signals:[{id:'R01',level:98}],evidence:{trigger15:trigger,volumeRecovery:true}};
 const mom={state:'PREPARING',context:{hourAvailable:true,hourBearish:false},signals:[{id:'M01',level:99}],selectedSignal:'M01',evidence:{breakout15:trigger,retest15:false,leading:true,volumeRecovery:true}};
 const branches=Object.fromEntries(Object.entries({PULLBACK:pull,REBOUND:reb,MOMENTUM:mom}).map(([k,v])=>[k,{sensitive:v,balanced:v,conservative:v}]));
 const approvalPlans=Object.fromEntries(['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'].map(k=>[k,{plan:{referenceEntry:100,stopTrigger:98,target1:106,netRR:2},errors:[]}]));
 const r={symbol:source.symbol,branches:Object.fromEntries(Object.keys(branches).map(k=>[k,{sourceScore:trigger?85:70,corePass:true,review:true,earlyWatch:{watch:true},sourceHard:[],executionGates:[]} ])),context:{flow:{status:flow==='UNKNOWN'?'UNKNOWN':'RECONCILED_SUMMARY',side:flow}},approvalPlans};
 return {batch:{asOf:t,rows:[{source,sets,branches}]},result:{report:{rows:[r]},tracking:{}}};
}
const evaluate=(f,prior)=>approvedGrades(f.batch,f.result,prior);
let a=evaluate(fixture(t));assert.equal(a.report.approvedPolicy,POLICY);assert.equal(a.report.approvedCounts.A,5);assert(Object.values(a.report.rows[0].approvedBranches).every(x=>x.grade==='A'&&x.entryAllowed===false));
let b=evaluate(fixture(t+Q,false,'UNKNOWN'),a.tracking);assert.equal(b.report.approvedCounts.A,5);assert(Object.values(b.report.rows[0].approvedBranches).every(x=>x.ageMinutes===15&&x.entry!=='MANUAL_REVIEW'));
let c=evaluate(fixture(t+2*Q,false,'UNKNOWN'),b.tracking);assert.equal(c.report.approvedCounts.A,5);assert(Object.values(c.report.rows[0].approvedBranches).every(x=>x.ageMinutes===30));
let freshB=evaluate(fixture(t,false));assert.equal(freshB.report.approvedCounts.B,5);
let bad=fixture(t);bad.batch.rows[0].source.dataHealth[2].sourceFresh=false;assert.equal(evaluate(bad).report.approvedCounts.A,0);
let sell=evaluate(fixture(t,true,'SELL'));assert.equal(sell.report.approvedCounts.A,0);
let noTape=evaluate(fixture(t,true,'UNKNOWN'));assert.equal(noTape.report.approvedCounts.A,0);assert(Object.values(noTape.report.rows[0].approvedBranches).every(x=>x.evidenceCandidate));
let noSurge=fixture(t);noSurge.batch.rows[0].source.specialResearch.currentDay7.qualified=false;assert.equal(evaluate(noSurge).report.rows[0].approvedBranches.SURGE_PULLBACK.grade,null);
let observe=fixture(t,true,'UNKNOWN');observe.result.report.rows[0].approvalPlans.MOMENTUM.errors=['NET_RR_BELOW_1_5'];let observed=evaluate(observe);assert.equal(observed.report.rows[0].approvedBranches.MOMENTUM.grade,'BMINUS');assert.equal(observed.report.rows[0].approvedBranches.MOMENTUM.entry,'WAIT');
let one=Array.from({length:15},(_,i)=>({time:t-(15-i)*60000,end:t-(14-i)*60000,open:100,high:102,low:98,close:100,volume:2,turnover:200}));let fifteen={end:t,open:100,high:102,low:98,close:100,volume:30,turnover:3000};assert.equal(minuteEvidence(one,fifteen,t).status,'RECONCILED');assert.equal(minuteEvidence(one.slice(1),fifteen,t).status,'UNVERIFIED');
console.log('DARK_APPROVED_ADAPTER PASS: five separate routes, A 15/30, B, unknown, sell, minute cross-check, no execution');
