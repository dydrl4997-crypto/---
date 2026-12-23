import assert from 'node:assert/strict';
import {STRATEGIES,gradeDraft,slotDraft,Q} from './grade-approval.mjs';
const t=Date.parse('2026-12-23T21:30:00+09:00');
const sample=kind=>({kind,asOf:t,verifiedAt:t,marketWarning:'NONE',coreQuality:'REAL',invalidated:false,stopBroken:false,hourContextKnown:true,fourHourContextKnown:true,facts:Object.fromEntries(STRATEGIES[kind].map(k=>[k,true])),momentumShift:true,volumeRecovery:true,confirmed:true,planKnown:true,roomOK:true,independentFamilies:3,confirmationFrame:'15m',confirmedAt:t,quoteFresh:true,actualTapeVerified:true,existingRiskGatesPassed:true,chasing:false,existingScore:85});
let n=0;const check=(name,f)=>{f();n++;console.log('PASS',name)};
for(const kind of Object.keys(STRATEGIES)){
 const e=sample(kind);
 check(kind+' A 0,15,30m and no automatic order',()=>{for(const age of [0,Q,2*Q]){const r=gradeDraft({...e,confirmedAt:t-age});assert.equal(r.grade,'A');assert.equal(r.entry,'MANUAL_REVIEW');assert.equal(r.entryAllowed,false)}});
 check(kind+' B waiting closed candle',()=>assert.equal(gradeDraft({...e,confirmed:false,existingScore:75}).grade,'B'));
 check(kind+' B- improving not full setup',()=>assert.equal(gradeDraft({...e,facts:{...e.facts,[({PULLBACK:'pullbackStructure',SURGE_PULLBACK:'pullbackStructure',REBOUND:'reversalStructure',BREAKOUT:'breakoutPreparation',MOMENTUM:'activityExpansion'})[kind]]:false},existingScore:null}).grade,'BMINUS'));
 check(kind+' unknown is not a grade',()=>assert.equal(gradeDraft({...e,facts:{}}).grade,null));
}
check('no surge history cannot be a surge B-',()=>assert.equal(gradeDraft({...sample('SURGE_PULLBACK'),facts:{verifiedSurge:false,pullbackStructure:true,trendSupport:true}}).grade,null));
const a=sample('PULLBACK');
check('A 30m with chase risk keeps setup but blocks entry',()=>{const r=gradeDraft({...a,confirmedAt:t-2*Q,chasing:true});assert.equal(r.grade,'A');assert.equal(r.entry,'CHASE_BLOCKED')});
check('A beyond 30m requires recheck',()=>assert.equal(gradeDraft({...a,confirmedAt:t-3*Q,previousA:true}).status,'RECHECK_REQUIRED'));
check('broken support invalidates A immediately',()=>assert.equal(gradeDraft({...a,invalidated:true,confirmedAt:t-Q}).status,'INVALIDATED'));
check('stale evidence not usable to retain A',()=>assert.equal(gradeDraft({...a,verifiedAt:t-Q}).grade,null));
check('1h closed candle can confirm entry',()=>assert.equal(gradeDraft({...a,confirmationFrame:'1h',confirmedAt:t-2*Q}).grade,'A'));
check('15m or 1h not future or unclosed',()=>{assert.equal(gradeDraft({...a,confirmedAt:t+Q}).grade,null);assert.equal(gradeDraft({...a,confirmationFrame:'1h',confirmedAt:t}).grade,null)});
check('normal no-trade permits observation only',()=>assert.equal(gradeDraft({...a,coreQuality:'CONFIRMED_NO_TRADE_OBSERVATION'}).grade,'BMINUS'));
check('unknown gaps block classification',()=>assert.equal(gradeDraft({...a,coreQuality:'UNKNOWN'}).grade,null));
check('actual tape/quote missing blocks manual entry not chart finding',()=>{for(const field of ['actualTapeVerified','quoteFresh','existingRiskGatesPassed']){const r=gradeDraft({...a,[field]:false});assert.equal(r.grade,'A');assert.equal(r.entry,'RECHECK_REQUIRED')}});
check('no room or stop plan no A',()=>{for(const field of ['roomOK','planKnown'])assert.equal(gradeDraft({...a,[field]:false}).grade,null)});
check('two evidence families not A',()=>assert.equal(gradeDraft({...a,independentFamilies:2}).grade,null));
check('score conflict surfaced, not overwritten',()=>{const r=gradeDraft({...a,confirmed:false});assert.equal(r.grade,'B');assert.equal(r.score,85);assert.equal(r.scoreConflict,true)});
check('schedule cutoff +1 KST and boundaries',()=>{for(const [tm,mode] of [['06:30','OFF'],['06:45','FULL'],['07:00','TRACK'],['14:45','TRACK'],['15:00','FULL'],['15:15','TRACK'],['23:00','TRACK'],['23:15','OFF']]){const t=Date.parse('2026-12-23T'+tm+':00+09:00'),r=slotDraft(t);assert.equal(r.mode,mode);assert.equal(r.expectedStart,mode==='OFF'?null:t+60000)}});
console.log('DARK_APPROVAL_DRAFT_TESTS',n,'PASS');
