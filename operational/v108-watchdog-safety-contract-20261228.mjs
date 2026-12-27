// Offline watchdog safety contract; no I/O or production integration.
// Freshness 30s is a proposed test threshold, not an approved operating rule.
export function guard(x, ledger) {
 const {slot,kind,now,observedAt,budgetAt,budgetDay,day,complete,verified,active,budgetOk,requestedSlot,requestedKind,published}=x;
 if(!Number.isSafeInteger(slot)||!Number.isSafeInteger(now)||!['FULL','TRACK'].includes(kind)||now<slot+240000||now>slot+540000) return 'CLOCK';
 if(![observedAt,budgetAt].every(t=>Number.isSafeInteger(t)&&t<=now&&now-t<=30000)||budgetDay!==day) return 'STALE';
 if(complete!==true||verified!==true||budgetOk!==true||typeof active!=='boolean'||!Array.isArray(published)) return 'UNKNOWN';
 if(requestedSlot!==slot||requestedKind!==kind) return 'MISMATCH';
 if(published.some(p=>p.slot===slot&&p.kind===kind&&p.verified===true&&typeof p.runId==='string'&&p.runId.length>0)) return 'EXACT_PUBLISHED';
 if(published.some(p=>p.slot>=slot)) return 'SUPERSEDED_NOT_CREDITED';
 if(active) return 'ACTIVE';
 const key=kind+':'+slot;
 if(ledger.has(key)) return 'CLAIMED_OR_UNKNOWN';
 ledger.set(key,'UNKNOWN_UNTIL_RECONCILED');
 return 'WOULD_DISPATCH';
}
export function test(){
 const slot=1798245600000, now=slot+240000;
 const base={slot,kind:'TRACK',now,observedAt:now,budgetAt:now,budgetDay:'D',day:'D',complete:true,verified:true,active:false,budgetOk:true,requestedSlot:slot,requestedKind:'TRACK',published:[]};
 const cases=[
 [{},'WOULD_DISPATCH'],[{observedAt:now-30001},'STALE'],[{budgetAt:now+1},'STALE'],[{budgetDay:'OLD'},'STALE'],[{complete:false},'UNKNOWN'],[{verified:false},'UNKNOWN'],[{budgetOk:false},'UNKNOWN'],[{active:null},'UNKNOWN'],[{active:true},'ACTIVE'],[{requestedSlot:slot-900000},'MISMATCH'],[{requestedKind:'FULL'},'MISMATCH'],[{now:slot+540001},'CLOCK'],[{published:[{slot,kind:'FULL',verified:true,runId:'1'}]},'SUPERSEDED_NOT_CREDITED'],[{published:[{slot,kind:'TRACK',verified:true,runId:'1'}]},'EXACT_PUBLISHED'],[{published:[{slot,kind:'TRACK',verified:false}]},'SUPERSEDED_NOT_CREDITED']];
 for(const [patch,want] of cases){const got=guard({...base,...patch},new Map());if(got!==want)throw Error(got+' != '+want);}
 const ledger=new Map();if(guard(base,ledger)!=='WOULD_DISPATCH'||guard(base,ledger)!=='CLAIMED_OR_UNKNOWN')throw Error('race/timeout');
 return {passed:cases.length+1,total:cases.length+1};
}
