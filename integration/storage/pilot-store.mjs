// Research-only persistent slot ledger, using D1 binding methods. No network, orders or schedules.
import {observationPacket} from '../shadow-bridge.mjs';
const M=60000, MAX_WINDOW=60, ALLOWED=new Set(['KRW-BTC','KRW-ETH','KRW-SOL']);
const SAFE={ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
const safeFlags=obj=>Object.keys(SAFE).every(k=>obj?.[k]===false);
const tSlot=t=>Number.isSafeInteger(t)&&t>0&&t%M===0;
const planFor=(watch,end)=>({status:'PLANNED_OFFLINE',firstMinuteEnd:end,lastMinuteEnd:end,watch:watch.map(symbol=>({symbol})),actualScheduler:false,marketCollection:false,...SAFE});
const markets=watch=>{
 if(!Array.isArray(watch)||watch.length<1||watch.length>3||watch.some(m=>!ALLOWED.has(m))||new Set(watch).size!==watch.length)throw Error('INVALID_WATCH_SCOPE');
 return [...watch].sort();
};
const reasonCode=s=>typeof s==='string'&&/^[A-Z0-9_]{1,80}$/.test(s)?s:'UNCLASSIFIED';
const selectSlot='SELECT state,reason,received_at,bar_json,tape_json,conflict_json,conflict_at,attempts,lease_until FROM pilot_slot WHERE mode=? AND end_ms=? AND market=?';
const payload=p=>JSON.stringify(Object.fromEntries(['time','end','open','high','low','close','volume','turnover','last'].map(k=>[k,p.bar[k]])));
const flows=p=>p.tape===null?null:JSON.stringify({buyTurnover:p.tape.buyTurnover,sellTurnover:p.tape.sellTurnover,trades:p.tape.trades});
export function createPilotStore(db,{mode,clock=Date.now}={}){
 if(!['FIXTURE','READ_ONLY_PILOT'].includes(mode)||!db||typeof db.prepare!=='function'||typeof db.batch!=='function')throw Error('STORAGE_BINDING_OR_MODE_REQUIRED');
 const now=()=>{const n=clock();if(!Number.isSafeInteger(n)||n<=0)throw Error('INVALID_CLOCK');return n;};
 const stmt=(sql,...params)=>db.prepare(sql).bind(...params);
 const batch=async statements=>{
  const result=await db.batch(statements);
  if(!Array.isArray(result)||result.length!==statements.length||result.some(x=>x?.success!==true||!Array.isArray(x.results)))throw Error('STORAGE_BATCH_UNVERIFIED');
  return result;
 };
 const query=async(sql,...params)=>(await batch([stmt(sql,...params)]))[0].results;
 const blocked=reason=>({status:'BLOCKED',reason,scanner_ready:false,...SAFE});
 const response=(row,changed)=>({status:row.state,reason:row.reason,changed,scanner_ready:false,...SAFE});
 async function register(plan,end){
  const n=now();
  if(!tSlot(end)||n<end-M||n>=end+M||!safeFlags(plan)||plan.status!=='PLANNED_OFFLINE'||plan.actualScheduler!==false||plan.marketCollection!==false||plan.firstMinuteEnd!==end||plan.lastMinuteEnd!==end)throw Error('INVALID_OR_STALE_PLAN');
  const watch=markets(plan.watch?.map(x=>x?.symbol)), w=JSON.stringify(watch);
  const q=[stmt('INSERT INTO pilot_cycle(mode,end_ms,watch_json,registered_at) VALUES(?,?,?,?) ON CONFLICT(mode,end_ms) DO NOTHING',mode,end,w,n)];
  for(const m of watch)q.push(stmt(`INSERT INTO pilot_slot(mode,end_ms,market,state,reason)
     SELECT mode,end_ms,?,'PENDING','AWAITING_DATA' FROM pilot_cycle
     WHERE mode=? AND end_ms=? AND watch_json=?
     ON CONFLICT(mode,end_ms,market) DO NOTHING`,m,mode,end,w));
  q.push(stmt('SELECT watch_json FROM pilot_cycle WHERE mode=? AND end_ms=?',mode,end));
  q.push(stmt('SELECT market FROM pilot_slot WHERE mode=? AND end_ms=? ORDER BY market',mode,end));
  const r=await batch(q);
  if(r.at(-2).results[0]?.watch_json!==w||JSON.stringify(r.at(-1).results.map(x=>x.market))!==w)throw Error('PLAN_CONFLICT_OR_INCOMPLETE');
  return {status:'REGISTERED',expected:watch.length,scanner_ready:false,...SAFE};
 }
 // One durable reservation per attempt; concurrent/restarted runners can never
 // exceed two attempts per planned minute. A process crash leaves a short lease.
 async function claim(market,end){
  const n=now(),key=[mode,end,market];
  if(!ALLOWED.has(market)||!tSlot(end)||n<end||n>=end+M)return blocked('INVALID_OR_STALE_CLAIM');
  const r=await batch([
   stmt(`UPDATE pilot_slot SET attempts=attempts+1,lease_until=? WHERE mode=? AND end_ms=? AND market=?
     AND state IN ('PENDING','UNKNOWN','BAR_ONLY') AND attempts<2 AND lease_until<=?
     AND NOT EXISTS(SELECT 1 FROM pilot_rate_hold WHERE mode=? AND until_ms>?)`,Math.min(end+M,n+30000),...key,n,mode,n),
   stmt(selectSlot,...key),
   stmt('SELECT until_ms FROM pilot_rate_hold WHERE mode=? AND until_ms>?',mode,n)
  ]);
  if(!r[1].results.length)return blocked('UNREGISTERED_SLOT');
  if(r[2].results.length)return blocked('RATE_HOLD');
  if(Number(r[0].meta?.changes)!==1)return blocked('ALREADY_COMPLETE_OR_LEASED_OR_ATTEMPT_CAP');
  return {status:'CLAIMED',attempt:r[1].results[0].attempts,scanner_ready:false,...SAFE};
 }
 async function record(result,{attempt}={}){
  const n=now(),end=result?.end,market=result?.market;
  if(!tSlot(end)||result?.reused===true)return blocked('STALE_OR_CACHED_INPUT');
  if(!ALLOWED.has(market)||result.scanner_ready!==false||result.ordersEnabled!==false||result.alertsEnabled!==false||result.entryOverride===true||result.gradeOverride===true)return blocked('UNSAFE_RESULT');
  // Rate-limit signals are about the current upstream response, not the old
  // candle timestamp. Preserve a recent claimed signal even across a minute
  // boundary, while NEVER recording the stale candle or trade observation.
  const holdLate=async observed=>{
   if(!['HTTP_429','HTTP_418'].includes(result.reason)||!Number.isInteger(attempt)||attempt<1||attempt>2||observed<end||observed>=end+2*M)return;
   await batch([stmt(`INSERT INTO pilot_rate_hold(mode,until_ms,reason)
     SELECT mode,?,? FROM pilot_slot WHERE mode=? AND end_ms=? AND market=? AND attempts=?
     ON CONFLICT(mode) DO UPDATE SET until_ms=excluded.until_ms,reason=excluded.reason
     WHERE excluded.until_ms>pilot_rate_hold.until_ms`,observed+M,result.reason,mode,end,market,attempt)]);
  };
  if(n<end||n>=end+M){await holdLate(n);return blocked('STALE_OR_CACHED_INPUT');}
  const c=(await query('SELECT watch_json FROM pilot_cycle WHERE mode=? AND end_ms=?',mode,end))[0];
  if(!c)return blocked('UNREGISTERED_CYCLE');
  const watch=markets(JSON.parse(c.watch_json));
  if(!watch.includes(market))return blocked('NOT_WATCHED');
  const key=[mode,end,market];
  if((mode==='READ_ONLY_PILOT'||attempt!==undefined)&&(!Number.isInteger(attempt)||attempt<1||attempt>2))return blocked('ATTEMPT_TOKEN_REQUIRED');
  const current=(await query(selectSlot,...key))[0];
  if(!current)return blocked('REGISTERED_SLOT_MISSING');
  if(attempt!==undefined&&current.attempts!==attempt)return blocked('ATTEMPT_TOKEN_STALE');
  const guard=attempt===undefined?'':' AND attempts=?',extra=attempt===undefined?[]:[attempt];
  const q=[];
  if(result.status==='UNKNOWN'&&result.bar===null&&result.tape===null){
   q.push(stmt(`UPDATE pilot_slot SET state='UNKNOWN',reason=?,received_at=?,lease_until=0 WHERE mode=? AND end_ms=? AND market=? AND state='PENDING'`+guard,reasonCode(result.reason),n,...key,...extra));
  }else{
   const v=observationPacket(result,planFor(watch,end),n);
   if(v.status!=='OBSERVATION_PACKET')return blocked(v.reason);
   const bar=payload(v.packet),tape=flows(v.packet),state=v.reason,reason=reasonCode(result.reason);
   // A disagreement of verified bars, or two verified tapes, is permanently quarantined
   // pending human/independent historical repair. The first evidence is retained.
   q.push(stmt(`UPDATE pilot_slot SET state='CONFLICT',reason='EVIDENCE_CONFLICT',
     conflict_json=?,conflict_at=?,lease_until=0 WHERE mode=? AND end_ms=? AND market=?
     AND state IN ('BAR_ONLY','RAW_RECONCILED')
     AND (bar_json<>? OR (state='RAW_RECONCILED' AND ?='RAW_RECONCILED' AND tape_json<>?))`+guard,
     JSON.stringify({bar:JSON.parse(bar),tape:tape?JSON.parse(tape):null,reason}),n,...key,bar,state,tape,...extra));
   q.push(stmt(`UPDATE pilot_slot SET state=?,reason=?,received_at=?,bar_json=?,tape_json=?,lease_until=0
     WHERE mode=? AND end_ms=? AND market=?
     AND (state IN ('PENDING','UNKNOWN') OR (state='BAR_ONLY' AND ?='RAW_RECONCILED' AND bar_json=?))`+guard,
     state,reason,n,bar,tape,...key,state,bar,...extra));
  }
  if(['HTTP_429','HTTP_418'].includes(result.reason)){
   // Hold across symbols and subsequent cycles, including after restarts.
   q.push(stmt(`INSERT INTO pilot_rate_hold(mode,until_ms,reason)
     SELECT mode,?,? FROM pilot_slot WHERE mode=? AND end_ms=? AND market=?`+guard+
     ` ON CONFLICT(mode) DO UPDATE SET until_ms=excluded.until_ms,reason=excluded.reason
     WHERE excluded.until_ms>pilot_rate_hold.until_ms`,n+M,result.reason,...key,...extra));
  }
  q.push(stmt(selectSlot,...key));
  // Recheck after plan read and before any writes. A late write already in flight is
  // identified by source receipt time; no later receipt is relabelled as fresh.
  const beforeWrite=now();if(beforeWrite>=end+M||beforeWrite<n){await holdLate(beforeWrite);return blocked('STALE_OR_CLOCK_CHANGED');}
  const r=await batch(q),row=r.at(-1).results[0];
  if(!row)throw Error('REGISTERED_SLOT_MISSING');
  if(attempt!==undefined&&row.attempts!==attempt)return blocked('ATTEMPT_TOKEN_STALE');
  return response(row,r.slice(0,-1).some(x=>Number(x.meta?.changes)>0));
 }
 // Audit an explicitly expected time window. NO automatic inference of missed trades.
 // An absent plan is distinct from an absent observation.
 async function audit({from,to,watch}){
  const n=now(),w=markets(watch);
  if(!tSlot(from)||!tSlot(to)||from>to||to>Math.floor(n/M)*M||(to-from)/M+1>MAX_WINDOW)throw Error('INVALID_AUDIT_WINDOW');
  const rows=await query('SELECT end_ms,market,state,reason FROM pilot_slot WHERE mode=? AND end_ms BETWEEN ? AND ? ORDER BY end_ms,market',mode,from,to);
  if(rows.length>MAX_WINDOW*3)throw Error('UNEXPECTED_STORAGE_SCOPE');
  const map=new Map(rows.map(r=>[r.end_ms+':'+r.market,r])), repairs=[],counts={UNPLANNED:0,PENDING:0,MISSING:0,UNKNOWN:0,BAR_ONLY:0,RAW_RECONCILED:0,CONFLICT:0};
  for(let end=from;end<=to;end+=M)for(const market of w){
   const row=map.get(end+':'+market);
   const state=!row?'UNPLANNED':row.state==='PENDING'&&n>=end+M?'MISSING':row.state;
   if(!(state in counts))throw Error('UNKNOWN_LEDGER_STATE');
   counts[state]++;
   if(state==='RAW_RECONCILED')continue;
   const next=state==='CONFLICT'?'INDEPENDENT_CONFLICT_REVIEW':state==='UNPLANNED'?'PLAN_OR_SCHEDULER_REVIEW':n<end+M?'FRESH_RETRY_ONLY':'HISTORICAL_REVIEW_ONLY';
   repairs.push({market,end,state,reason:row?.reason??'NO_REGISTERED_SLOT',next});
  }
  return {mode,counts,expected:((to-from)/M+1)*w.length,repairs,scanner_ready:false,...SAFE};
 }
 return {register,claim,record,audit};
}
