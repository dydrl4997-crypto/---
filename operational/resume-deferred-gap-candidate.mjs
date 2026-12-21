// Pure isolated candidate: preserve exact prior unresolved deferred history.
// Never activates absent gaps, never infers a missing history, never changes grade.
import assert from 'node:assert/strict';
const Q=900000,units={'15m':15,'30m':30,'1h':60,'4h':240};
const keyOf=r=>r.symbol+'|'+r.tf+'|'+r.time;
const integer=x=>Number.isSafeInteger(x);
const check=(x,e)=>{if(!x)throw Error(e);};
export function resumeDeferred(prior,next,slot){
 check(integer(slot)&&slot%Q===0,'BAD_SLOT');
 const result=structuredClone(next),audit={reactivated:0,alreadyPreserved:0,untouchedUnknown:0};
 for(const [key,cur] of Object.entries(result.queue||{})){
  if(prior.queue?.[key])continue; // Existing active gate/DB guard unchanged.
  const old=prior.deferredHistory?.[key];
  if(!old){audit.untouchedUnknown++;continue;}
  check(old.disposition==='OUT_OF_ACTIVE_QUEUE_REVIEW'&&integer(old.deferredAt)&&old.deferredAt<slot&&keyOf(old)===key&&keyOf(cur)===key&&old.end===cur.end&&units[cur.tf]&&cur.end===cur.time+units[cur.tf]*60000,'DEFERRED_IDENTITY');
  check(integer(old.firstSeen)&&old.firstSeen<=old.deferredAt&&integer(old.attempts)&&old.attempts>=0&&integer(old.nextCheck)&&(old.lastAttempt===null||integer(old.lastAttempt)&&old.lastAttempt<slot)&&Array.isArray(old.lastStages),'DEFERRED_HISTORY_INVALID');
  if(cur.firstSeen===old.firstSeen){check(integer(cur.attempts)&&cur.attempts>=old.attempts,'DEFERRED_ATTEMPTS_REGRESSION');audit.alreadyPreserved++;continue;}
  check(cur.firstSeen===slot&&cur.lastSeen===slot&&[0,1].includes(cur.attempts)&&((cur.attempts===1&&cur.lastAttempt===slot)||(cur.attempts===0&&cur.lastAttempt===null))&&integer(cur.nextCheck)&&Array.isArray(cur.lastStages),'AMBIGUOUS_CURRENT_ATTEMPT');
  const attempted=cur.attempts===1;
  cur.firstSeen=old.firstSeen;cur.attempts+=old.attempts;
  check(integer(cur.attempts),'ATTEMPT_OVERFLOW');
  if(!attempted){cur.lastAttempt=old.lastAttempt;cur.lastStages=structuredClone(old.lastStages);}
  const delay=attempted?Q*Math.min(8,2**Math.max(0,Math.min(cur.attempts-1,3))):0;
  cur.nextCheck=Math.max(cur.nextCheck,old.nextCheck,attempted?slot+delay:0);
  audit.reactivated++;
 }
 return {operations:result,audit};
}
if(process.argv[2]==='--test'){
 const slot=Q*100,k='KRW-TEST|15m|'+(slot-3*Q);
 const old={symbol:'KRW-TEST',tf:'15m',time:slot-3*Q,end:slot-2*Q,firstSeen:slot-2*Q,attempts:3,lastAttempt:slot-2*Q,lastStages:['FRAME_REPAIR'],nextCheck:slot+Q,deferredAt:slot-Q,disposition:'OUT_OF_ACTIVE_QUEUE_REVIEW'};
 const prior={queue:{},deferredHistory:{[k]:old}},cur={...old,firstSeen:slot,lastSeen:slot,attempts:1,lastAttempt:slot,lastStages:['EXACT_REPAIR'],nextCheck:slot+Q};
 delete cur.deferredAt;delete cur.disposition;
 const next={queue:{[k]:cur},deferredHistory:{}},original=structuredClone(next);
 let r=resumeDeferred(prior,next,slot);assert.equal(r.operations.queue[k].firstSeen,old.firstSeen);assert.equal(r.operations.queue[k].attempts,4);assert.equal(r.operations.queue[k].nextCheck,slot+8*Q);assert.deepEqual(next,original);
 r=resumeDeferred(prior,{queue:{[k]:{...cur,attempts:0,lastAttempt:null,lastStages:[]}}},slot);assert.equal(r.operations.queue[k].attempts,3);assert.equal(r.operations.queue[k].lastAttempt,old.lastAttempt);
 assert.deepEqual(resumeDeferred(prior,{queue:{}},slot).operations.queue,{});
 assert.equal(resumeDeferred({queue:{},deferredHistory:{}},next,slot).operations.queue[k].firstSeen,slot);
 assert.throws(()=>resumeDeferred(prior,{queue:{[k]:{...cur,attempts:2}}},slot),/AMBIGUOUS_CURRENT_ATTEMPT/);
 console.log('PASS synthetic exact deferred history resume, new attempt counted once, no attempt means unchanged, missing/absent not fabricated, ambiguous fails closed');
}
