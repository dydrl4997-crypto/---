// Late-trigger recovery: one latest closed slot, no retroactive results or duplicate scans.
import {Q,slotPlan} from './daily-v108-session.mjs';
const MIN=60000,WAIT=61000,DAY=24*60*MIN;
export function recoveryPlan(now,prior){
 if(!Number.isSafeInteger(now)||now<0)throw Error('RECOVERY_CLOCK');
 const slot=Math.floor(now/Q)*Q,p=slotPlan(slot),phase=now-slot,dayStart=slot-p.minute*MIN;
 if(prior&&(!Number.isSafeInteger(prior.asOf)||!Number.isSafeInteger(prior.baselineAsOf)||prior.baselineAsOf>prior.asOf||prior.asOf>slot||prior.asOf%Q||prior.baselineAsOf%Q))throw Error('RECOVERY_PRIOR_INVALID_OR_FUTURE');
 if(p.mode==='OFF')return {action:'SKIP',reason:'OUTSIDE_OPERATING_WINDOW',slot};
 if(prior?.asOf===slot)return {action:'SKIP',reason:'ALREADY_PUBLISHED_SLOT',slot};
 const due=dayStart+(p.minute>=900?900:405)*MIN;
 const kind=prior?.baselineAsOf>=due?'TRACK':'FULL';
 // A manual or recovered full at or after a due cutoff fulfills that window.
 if(kind==='TRACK'&&p.mode!=='TRACK')return {action:'SKIP',reason:'FULL_WINDOW_ALREADY_SATISFIED',slot,due};
 const latestStart=kind==='FULL'?180000:600000;
 const info={kind,slot,due,baselineAsOf:prior?.baselineAsOf??null,catchUp:kind==='FULL'&&slot>due};
 if(phase<WAIT)return {...info,action:'WAIT',reason:'WAIT_CLOSED_CANDLE',waitUntil:slot+WAIT};
 if(phase>latestStart){
  const next=slot+Q;if(slotPlan(next).mode==='OFF')return {...info,action:'SKIP',reason:'NEXT_SLOT_OUTSIDE_WINDOW'};
  return {...info,action:'WAIT',reason:'LATE_TRIGGER_NEXT_CLOSED_SLOT',waitUntil:next+WAIT};
 }
 return {...info,action:'RUN',reason:kind==='FULL'?(slot===due?'DUE_FULL':'RECOVER_MISSED_FULL'):'LATEST_FOCUS'};
}
export function trackingBudget(b,day){
 if(!b||b.day!==day)return true;
 if(!Number.isSafeInteger(b.trackBytes)||b.trackBytes<0||b.trackBytes>18000000)throw Error('RECOVERY_STORAGE_STATE_INVALID');
 return b.trackBytes<=17500000;
}
