// Bounded, read-only forensic audit. No reconstruction, backfill, or scheduling.
const M=60000, allowed=new Set(['KRW-BTC','KRW-ETH','KRW-SOL']);
const safe={scanner_ready:false,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
const slotTime=t=>Number.isSafeInteger(t)&&t>0&&t%M===0;
const scope=w=>Array.isArray(w)&&w.length>=1&&w.length<=3&&w.every(m=>allowed.has(m))&&new Set(w).size===w.length;
const parse=s=>{try{return JSON.parse(s)}catch{return undefined}};
const finitePositive=n=>Number.isFinite(n)&&n>0;
function validBar(b,end){
 return b&&b.time===end-M&&b.end===end&&['open','high','low','close','volume','turnover'].every(k=>finitePositive(b[k]))&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&Number.isSafeInteger(b.last)&&b.last>=end-M&&b.last<end;
}
function validTape(t,b){
 return t&&Number.isSafeInteger(t.trades)&&t.trades>0&&[t.buyTurnover,t.sellTurnover].every(x=>Number.isFinite(x)&&x>=0)&&Math.abs(t.buyTurnover+t.sellTurnover-b.turnover)<=Math.max(b.turnover,1e-12)*1e-7;
}
export async function auditRecovery(db,{mode,from,to,watch,now=Date.now()}){
 if(!['FIXTURE','READ_ONLY_PILOT'].includes(mode)||!scope(watch)||!slotTime(from)||!slotTime(to)||from>to||!Number.isSafeInteger(now)||now<to||(to-from)/M>=60)throw Error('INVALID_RECOVERY_SCOPE');
 const params=[mode,from,to],r=await db.batch([
  db.prepare('SELECT end_ms,watch_json,registered_at FROM pilot_cycle WHERE mode=? AND end_ms BETWEEN ? AND ? ORDER BY end_ms').bind(...params),
  db.prepare('SELECT end_ms,market,state,reason,received_at,bar_json,tape_json,attempts,lease_until FROM pilot_slot WHERE mode=? AND end_ms BETWEEN ? AND ? ORDER BY end_ms,market').bind(...params)
 ]);
 if(!Array.isArray(r)||r.length!==2||r.some(x=>x?.success!==true||!Array.isArray(x.results))||r[0].results.length>60||r[1].results.length>180)throw Error('AUDIT_STORAGE_UNVERIFIED');
 const cycles=new Map(r[0].results.map(c=>[c.end_ms,c])),slots=new Map(r[1].results.map(s=>[s.end_ms+':'+s.market,s]));
 if(cycles.size!==r[0].results.length||slots.size!==r[1].results.length||r[0].results.some(c=>!slotTime(c.end_ms)||c.end_ms<from||c.end_ms>to)||r[1].results.some(s=>!slotTime(s.end_ms)||s.end_ms<from||s.end_ms>to||!allowed.has(s.market)))throw Error('AUDIT_STORAGE_SCOPE');
 const findings=[],counts={};
 for(let end=from;end<=to;end+=M){
  const c=cycles.get(end),planned=c?parse(c.watch_json):null;
  // Check all registered slots and watch members, not just the requested watch.
  const actual=[...allowed].filter(m=>slots.has(end+':'+m));
  const markets=new Set([...watch,...(scope(planned)?planned:[]),...actual]);
  for(const market of markets){
   const s=slots.get(end+':'+market);let state,reason,next;
   if(c&&(!scope(planned)||!Number.isSafeInteger(c.registered_at)||c.registered_at<end-M||c.registered_at>=end+M)||s&&(!c||!planned?.includes(market))){
    state='LEDGER_INCONSISTENT';reason='INVALID_CYCLE_OR_SLOT_MEMBERSHIP';next='INDEPENDENT_STORAGE_REVIEW';
   }else if(!s){
    if(c&&planned.includes(market)){state='MISSING_PLANNED_SLOT';reason='REGISTERED_SLOT_ABSENT';next='INDEPENDENT_STORAGE_REVIEW';}
    else{state='UNPLANNED';reason='NO_PLAN_FOR_MARKET';next='PLAN_OR_SCHEDULER_REVIEW';}
   }else if(s.state==='CONFLICT'){state='CONFLICT';reason=s.reason;next='INDEPENDENT_CONFLICT_REVIEW';}
   else if(s.state==='PENDING'){
    if(s.received_at!==null||s.bar_json!==null||s.tape_json!==null){state='CORRUPT';reason='PENDING_PAYLOAD_INVALID';next='INDEPENDENT_STORAGE_REVIEW';}
    else{state=now>=end+M?'MISSING':'PENDING';reason=s.reason;next=now>=end+M?'HISTORICAL_REVIEW_ONLY':'FRESH_RETRY_REVIEW';}
   }else{
    const b=parse(s.bar_json),t=parse(s.tape_json);
    const validTime=Number.isSafeInteger(s.received_at)&&s.received_at>=end&&s.received_at<end+M;
    const valid=validTime&&(s.state==='UNKNOWN'?s.bar_json===null&&s.tape_json===null:s.state==='BAR_ONLY'?validBar(b,end)&&s.tape_json===null:s.state==='RAW_RECONCILED'?validBar(b,end)&&validTape(t,b)&&s.reason==='RECONCILED':false);
    state=valid?s.state:'CORRUPT';reason=valid?s.reason:'INVALID_STORED_EVIDENCE';next=!valid?'INDEPENDENT_STORAGE_REVIEW':state==='RAW_RECONCILED'?'NONE':now>=end+M?'HISTORICAL_REVIEW_ONLY':'FRESH_RETRY_REVIEW';
   }
   counts[state]=(counts[state]??0)+1;
   if(state!=='RAW_RECONCILED')findings.push({market,end,state,reason,next});
  }
 }
 return {mode,from,to,counts,findings,sql_statements:2,writes:0,automatic_repair:false,...safe};
}
