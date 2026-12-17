// Generated from the checked DARK pilot modules; default inactive.
const {observationPacket}=(()=>{
// Research observation bridge: directly reuses existing V114 input contract.
// Never enables orders, signals, alerts, entry or grade changes.
const M=60000,SAFE=['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'];
const VERIFIED_CHECKS=['nonempty','lowerBoundary','volume','turnover','low','high','openCompatible','closeCompatible','lastTimestamp'];
const finite=Number.isFinite;
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),1e-12)*1e-7;
function observationPacket(result,plan,receivedAt){
 const reject=reason=>({status:'BLOCKED',reason,packet:null});
 if(!plan||SAFE.some(k=>plan[k]!==false)||plan.actualScheduler!==false||plan.marketCollection!==false||plan.status!=='PLANNED_OFFLINE'||!Array.isArray(plan.watch))return reject('PLAN_UNSAFE_OR_UNAVAILABLE');
 const watched=plan.watch.map(x=>x?.symbol);if(new Set(watched).size!==watched.length)return reject('DUPLICATE_WATCH');
 if(!result||result.scanner_ready!==false||result.ordersEnabled!==false||result.alertsEnabled!==false)return reject('UNSAFE_RESULT');
 const {market,end,bar}=result;
 if(!watched.includes(market))return reject('NOT_WATCHED');
 if(!Number.isSafeInteger(end)||end%M||!Number.isSafeInteger(plan.firstMinuteEnd)||!Number.isSafeInteger(plan.lastMinuteEnd)||end<plan.firstMinuteEnd||end>plan.lastMinuteEnd)return reject('OUTSIDE_CYCLE');
 if(!Number.isSafeInteger(receivedAt)||receivedAt<end||receivedAt>=end+M||result.reused===true)return reject('STALE_OR_CACHED_INPUT');
 if(!['BAR_ONLY','RAW_RECONCILED'].includes(result.status)||!bar||bar.time!==end-M||bar.end!==end||['open','high','low','close','volume','turnover'].some(k=>!finite(bar[k])||bar[k]<=0)||bar.low>Math.min(bar.open,bar.close)||bar.high<Math.max(bar.open,bar.close)||!Number.isSafeInteger(bar.last)||bar.last<bar.time||bar.last>=end)return reject('BAR_UNVERIFIED');
 const packet={symbol:market,end,receivedAt,bar:{...bar,observedAt:receivedAt},tape:null};
 if(result.status==='RAW_RECONCILED'){
  const a=result.tradeAudit?.target,t=result.tape;
  if(result.reason!=='RECONCILED'||!a||a.verified!==true||a.endpointOrderAmbiguous!==false||!VERIFIED_CHECKS.every(k=>a.checks?.[k]===true)||!t||!Number.isSafeInteger(t.trades)||t.trades<=0||t.trades!==a.received||!finite(t.buyTurnover)||!finite(t.sellTurnover)||t.buyTurnover<0||t.sellTurnover<0||!near(t.buyTurnover,a.buyTurnover)||!near(t.sellTurnover,a.sellTurnover)||!near(t.buyTurnover+t.sellTurnover,bar.turnover))return reject('TAPE_SUMMARY_UNVERIFIED');
  packet.tape={complete:true,symbol:market,start:end-M,end,observedAt:receivedAt,buyTurnover:t.buyTurnover,sellTurnover:t.sellTurnover,trades:t.trades};
 }else if(result.tape!==null)return reject('BAR_ONLY_WITH_TAPE');
 return {status:'OBSERVATION_PACKET',reason:result.status,packet};
}
const REPORTS=['pullback-v901','rebound-v911','momentum-v92','exit-wave-v93','integrated-v94','sync-v111','risk-v107','strategy-v108','tracking-v109','context-v113','wave-watch-v114','position-review-v115','market-v106'];
const exactSet=(rows,expected)=>{if(!Array.isArray(rows))return false;const s=new Set(rows.map(x=>x?.symbol));return rows.length===expected.size&&s.size===expected.size&&[...expected].every(x=>s.has(x));};
function buildManifest(source,reports,{generatedAt,sourceSha256,cacheSha256,originalSha256}){
 const asOf=source?.analysisAsOf;
 if(!Number.isSafeInteger(asOf)||asOf%900000||!Number.isSafeInteger(generatedAt)||generatedAt<source.finishedAt||!Number.isSafeInteger(source.finishedAt)||source.finishedAt<asOf||!['OK','PARTIAL','FAILED','STALE'].includes(source.status)||!Array.isArray(source.results)||!source.results.length)return (()=>{throw Error('invalid snapshot')})();
 const expected=new Set(source.results.map(x=>x.symbol));if(expected.size!==source.results.length||[...expected].some(s=>typeof s!=='string'||!s.startsWith('KRW-')))throw Error('invalid source universe');
 if([sourceSha256,cacheSha256,originalSha256].some(s=>typeof s!=='string'||!/^[a-f0-9]{64}$/.test(s)))throw Error('missing source fingerprints');
 for(const k of REPORTS){
  const r=reports[k];if(!r||r.asOf!==asOf||r.ordersEnabled!==false||r.alertsEnabled!==false||r.entryOverride===true||r.gradeOverride===true||r.mode!==undefined&&r.mode!=='RESEARCH_ONLY')throw Error('unsafe/missing report '+k);
 }
 for(const k of ['sync-v111','risk-v107','strategy-v108','context-v113','wave-watch-v114','market-v106'])if(!exactSet(reports[k].rows,expected))throw Error('coverage mismatch '+k);
 const int=reports['integrated-v94'];for(const profile of ['sensitive','balanced','conservative'])if(!exactSet(int.profiles?.[profile]?.rows,expected))throw Error('coverage mismatch '+profile);
 const strategy=reports['strategy-v108'];
 if(strategy.rows.some(r=>r.entryAllowed!==false||Object.values(r.branches??{}).some(b=>b.entryAllowed!==false)))throw Error('entry enabled');
 const pos=reports['position-review-v115'];const plan=reports['wave-watch-v114'].minutePlan;
 if(!plan||SAFE.some(k=>plan[k]!==false)||plan.actualScheduler!==false||plan.marketCollection!==false||!Array.isArray(plan.watch)||new Set(plan.watch.map(x=>x?.symbol)).size!==plan.watch.length||plan.watch.some(x=>!expected.has(x.symbol)))throw Error('unsafe minute plan');
 if(!Array.isArray(pos.rows)||pos.rows.some(r=>r.ordersEnabled===true||r.entryOverride===true))throw Error('unsafe position report');
 return {schema:'dark-shadow-integration-v1',mode:'HISTORICAL_REPLAY',source_as_of:asOf,source_finished_at:source.finishedAt,generated_at:generatedAt,source_status:source.status,coverage:source.results.length,reports_verified:REPORTS.length,universe_reported_full:source.metrics?.fullCoverage===true,source_complete:source.status==='OK'&&source.metrics?.fullCoverage===true,grade_counts:strategy.gradeCounts??{},market_regime:reports['market-v106'].decision?.regime??'UNVERIFIED',planned_watch_count:plan.watch.length,position_input_status:pos.inputStatus??'UNKNOWN',source_hashes:{snapshot:sourceSha256,cache:cacheSha256,original:originalSha256},scanner_ready:false,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false,live_storage:'not_connected',live_scheduler:'not_connected',live_dashboard_publication:'not_connected'};
}

return {observationPacket};
})();
const {createPilotStore}=(()=>{
// Research-only persistent slot ledger, using D1 binding methods. No network, orders or schedules.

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
function createPilotStore(db,{mode,clock=Date.now}={}){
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

return {createPilotStore};
})();
const {publicApi,collectMinutePilot}=(()=>{
// DARK read-only 1-minute reconciliation pilot.
// Adapted from V84 reconcileTape, V87 boundary diagnostics, V116 collector and V117 exact-token parser.
// No orders, schedules, storage, grading, or scanner activation.
const M=60000, ALLOWED=new Set(['KRW-BTC','KRW-ETH','KRW-SOL']);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),1e-12)*1e-7;
const positive=x=>(typeof x==='number'||typeof x==='string'&&x.trim()!=='')&&Number.isFinite(Number(x))&&Number(x)>0;
const integer=x=>typeof x==='number'&&Number.isSafeInteger(x)||typeof x==='string'&&/^\d+$/.test(x)&&Number.isSafeInteger(Number(x));
const fail=code=>{throw new Error(code)};
function parsePublicJson(text){
 return JSON.parse(text,(key,value,context)=>{
  if(key!=='sequential_id')return value;
  if(typeof value==='string'&&/^\d+$/.test(value))return value;
  if(typeof value==='number'&&typeof context?.source==='string'&&/^\d+$/.test(context.source))return context.source;
  return fail('TRADE_ID_RAW_TOKEN_INVALID_OR_UNAVAILABLE');
 });
}
function utc(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s))return NaN;
 const t=Date.parse(s+'Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===s?t:NaN;
}
const kst=t=>new Date(t+9*3600000).toISOString().slice(0,19);
function decodeMinute(rows,market,end){
 if(!Array.isArray(rows)||rows.length>3)return fail('BAD_CANDLE_RESPONSE');
 const seen=new Set();let bar=null;
 for(const r of rows){
  if(!r||r.market!==market||r.unit!==1)return fail('CANDLE_MARKET_OR_UNIT');
  const t=utc(r.candle_date_time_utc);
  if(!Number.isSafeInteger(t)||t%M||t>=end)return fail('CANDLE_TIME');
  if(seen.has(t))return fail('CANDLE_DUPLICATE');seen.add(t);
  const fields={open:r.opening_price,high:r.high_price,low:r.low_price,close:r.trade_price,volume:r.candle_acc_trade_volume,turnover:r.candle_acc_trade_price};
  if(Object.values(fields).some(x=>!positive(x)))return fail('CANDLE_FIELDS');
  const b={time:t,end:t+M,...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,Number(v)]))};
  if(b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)||b.low>b.high)return fail('CANDLE_GEOMETRY');
  if(!integer(r.timestamp)||Number(r.timestamp)<t||Number(r.timestamp)>=t+M)return fail('CANDLE_LAST_TRADE_TIME');
  b.last=Number(r.timestamp);
  if(b.end===end)bar=b;
 }
 return bar;
}
function normalizeTick(t,market,observedAt){
 if(!t||typeof t!=='object'||Array.isArray(t))return fail('TRADE_ROW');
 if(t.market!==market)return fail('TRADE_MARKET');
 if(!(typeof t.sequential_id==='string'&&/^\d+$/.test(t.sequential_id)||Number.isSafeInteger(t.sequential_id)&&t.sequential_id>=0))return fail('TRADE_ID_PRECISION');
 if(!integer(t.timestamp)||Number(t.timestamp)<=0)return fail('TRADE_TIME');
 if(Number(t.timestamp)>observedAt)return fail('FUTURE_TRADE');
 if(!positive(t.trade_price)||!positive(t.trade_volume))return fail('TRADE_PRICE_OR_VOLUME');
 if(!['ASK','BID'].includes(t.ask_bid))return fail('TRADE_SIDE');
 return {id:String(t.sequential_id).replace(/^0+(?=\d)/,''),ts:Number(t.timestamp),p:Number(t.trade_price),q:Number(t.trade_volume),side:t.ask_bid};
}
function describeTicks(ticks){
 const ids=new Map(), fingerprints=new Set();
 let idRepeats=0,identicalRows=0,differentPayloadRepeats=0,idTimeConflicts=0;
 for(const t of ticks){
  const key=JSON.stringify([t.id,t.ts,t.p,t.q,t.side]);
  if(ids.has(t.id)){idRepeats++;if(fingerprints.has(key))identicalRows++;else differentPayloadRepeats++;if(ids.get(t.id)!==t.ts)idTimeConflicts++;}
  ids.set(t.id,t.ts);fingerprints.add(key);
 }
 return {received:ticks.length,uniqueIds:ids.size,idRepeats,identicalRows,differentPayloadRepeats,idTimeConflicts};
}
function reconcileMinute(bar,ticks){
 const tape=ticks.filter(t=>t.ts>=bar.time&&t.ts<bar.end);
 const diagnostics=describeTicks(tape);
 let v=0,a=0,lo=Infinity,hi=-Infinity,min=Infinity,max=-Infinity,open=new Set(),close=new Set();
 for(const t of tape){
  v+=t.q;a+=t.p*t.q;lo=Math.min(lo,t.p);hi=Math.max(hi,t.p);
  if(t.ts<min){min=t.ts;open=new Set([t.p]);}else if(t.ts===min)open.add(t.p);
  if(t.ts>max){max=t.ts;close=new Set([t.p]);}else if(t.ts===max)close.add(t.p);
 }
 const checks={nonempty:tape.length>0,lowerBoundary:ticks.some(t=>t.ts<bar.time),volume:near(v,bar.volume),turnover:near(a,bar.turnover),low:near(lo,bar.low),high:near(hi,bar.high),openCompatible:[...open].some(p=>near(p,bar.open)),closeCompatible:[...close].some(p=>near(p,bar.close)),lastTimestamp:max===bar.last};
 const ok=Object.values(checks).every(Boolean);
 const endpointOrderAmbiguous=open.size>1||close.size>1;
 // Same-millisecond trade order is not established by an ID. Keep ambiguity explicit.
 // Do not expose directional totals when incomplete or boundary order is ambiguous.
 const verified=ok&&!endpointOrderAmbiguous;
 const stats={...diagnostics,observedVolume:v,expectedVolume:bar.volume,observedTurnover:a,expectedTurnover:bar.turnover,checks,endpointOrderAmbiguous};
 if(!verified)return {verified:false,reason:ok?'ENDPOINT_ORDER_AMBIGUOUS':!checks.lowerBoundary?'LOWER_BOUNDARY_UNCONFIRMED':'CANDLE_TRADE_MISMATCH',...stats};
 let buyTurnover=0,sellTurnover=0;
 for(const t of tape){if(t.side==='BID')buyTurnover+=t.p*t.q;else sellTurnover+=t.p*t.q;}
 return {verified:true,reason:'RECONCILED',...stats,buyTurnover,sellTurnover};
}
function publicApi(fetcher=fetch){
 return async(path,params)=>{
  if(!['candles/minutes/1','trades/ticks'].includes(path))return fail('ENDPOINT_DENIED');
  const u=new URL('https://api.bithumb.com/v1/'+path);u.search=new URLSearchParams(params).toString();
  let r;
  try{r=await fetcher(u.toString(),{headers:{accept:'application/json','cache-control':'no-cache'},redirect:'manual',signal:AbortSignal.timeout(4500)});}
  catch(e){return fail(e?.name==='AbortError'||e?.name==='TimeoutError'?'FETCH_TIMEOUT':'FETCH_ERROR');}
  if(r.status>=300&&r.status<400)return fail('UPSTREAM_REDIRECT');
  if(!r.ok)return fail('HTTP_'+r.status);
  try{return parsePublicJson(await r.text());}catch(e){return fail(e.message==='TRADE_ID_RAW_TOKEN_INVALID_OR_UNAVAILABLE'?e.message:'INVALID_JSON');}
 };
}
async function collectMinutePilot(api,market,end,{now=Date.now,maxPages=4}={}){
 const result={market,end,status:'UNKNOWN',reason:null,pages:0,requests:0,bar:null,tradeAudit:null,tape:null,scanner_ready:false,ordersEnabled:false,alertsEnabled:false};
 if(!ALLOWED.has(market)||!Number.isSafeInteger(end)||end%M||!Number.isInteger(maxPages)||maxPages<1||maxPages>4)return {...result,reason:'BAD_REQUEST'};
 const fresh=()=>{const n=now();if(n<end||n>=end+M)return fail('FUTURE_OR_STALE_SLOT');return n};
 let ticks=[],ids=new Set(),cursor,stop='PAGE_LIMIT',previousOldest=Infinity,cursors=new Set();
 try{
  fresh();result.requests++;const rows=await api('candles/minutes/1',{market,to:kst(end),count:'3'});fresh();
  const bar=decodeMinute(rows,market,end);if(!bar)return {...result,reason:'EXACT_MINUTE_MISSING'};
  result.bar=bar;result.status='BAR_ONLY';
  for(let i=0;i<maxPages;i++){
   fresh();result.requests++;const rows=await api('trades/ticks',{market,count:'500',...(cursor?{cursor}:{})});const observedAt=fresh();result.pages++;
   if(!Array.isArray(rows)||rows.length>500)return fail('TRADE_RESPONSE');
   if(!rows.length){stop='EMPTY_PAGE';break;}
   const page=rows.map(t=>normalizeTick(t,market,observedAt));
   if(page.some((t,j)=>j>0&&t.ts>page[j-1].ts))return fail('TRADE_TIME_ORDER');
   if(i>0&&(page[0].ts>=previousOldest||page.some(t=>ids.has(t.id)))){stop='CROSS_PAGE_OVERLAP';break;}
   for(const t of page)ids.add(t.id);
   ticks.push(...page);previousOldest=page.at(-1).ts;
   const audit=reconcileMinute(bar,ticks);result.tradeAudit={...describeTicks(ticks),target:{...audit}};
   if(audit.verified){fresh();result.status='RAW_RECONCILED';result.reason='RECONCILED';result.tape={buyTurnover:audit.buyTurnover,sellTurnover:audit.sellTurnover,trades:audit.received};return result;}
   if(previousOldest<bar.time){stop=audit.reason;break;}
   if(rows.length<500){stop='INCOMPLETE_TAPE';break;}
   const next=page.at(-1).id;
   if(page.filter(t=>t.id===next).length!==1){stop='CURSOR_AMBIGUOUS';break;}
   if(cursors.has(next)){stop='CURSOR_REPEAT';break;}cursors.add(next);cursor=next;
  }
  fresh();result.reason=stop;return result;
 }catch(e){
  return {...result,status:result.bar?'BAR_ONLY':'UNKNOWN',reason:e.message,tape:null};
 }
}

// Short reuse only, per isolate; no cross-request promises or global limit.
function createMinutePilotReader(api=publicApi(),clock=Date.now){
 const cache=new Map();
 return async market=>{
  const now=clock(),end=Math.floor(now/60000)*60000,prior=cache.get(market);
  if(prior&&now<prior.until&&(prior.value.end===end||['HTTP_429','HTTP_418'].includes(prior.value.reason)))return {...prior.value,reused:true};
  const value=await collectMinutePilot(api,market,end,{now:clock});
  if(ALLOWED.has(market))cache.set(market,{value,until:clock()+(['HTTP_429','HTTP_418'].includes(value.reason)?60000:30000)});
  return {...value,reused:false};
 };
}

return {publicApi,collectMinutePilot};
})();
const {runPilotCycle}=(()=>{
// Internal one-shot orchestration. Not an HTTP handler, cron or deployed Worker entrypoint.

const safe={scanner_ready:false,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
async function runPilotCycle({store,plan,end,api,clock=Date.now}){
 if(typeof api!=='function'||typeof store?.register!=='function'||typeof store?.claim!=='function'||typeof store?.record!=='function')throw Error('INTERNAL_BINDINGS_REQUIRED');
 await store.register(plan,end);
 const rows=[];
 for(const {symbol:market} of plan.watch){
  const claim=await store.claim(market,end);
  if(claim.status!=='CLAIMED'){
   rows.push({market,status:claim.status,reason:claim.reason,requests:0});
   if(['RATE_HOLD','INVALID_OR_STALE_CLAIM'].includes(claim.reason))break;
   continue;
  }
  const result=await collectMinutePilot(api,market,end,{now:clock,maxPages:4});
  // If storage fails, propagate the error; do not collect remaining markets.
  const receipt=await store.record(result,{attempt:claim.attempt});
  rows.push({market,status:receipt.status,reason:receipt.reason,requests:result.requests});
  if(receipt.status==='BLOCKED'||['HTTP_429','HTTP_418'].includes(result.reason))break;
 }
 return {mode:'ONE_SHOT_RESEARCH',rows,...safe};
}

return {runPilotCycle};
})();
const proofWorker=(()=>{
// Isolated Cloudflare remote proof. ONLY read operations, no public write path.

const END=1797465600000,M=60000,WATCH=['KRW-BTC','KRW-ETH','KRW-SOL'];
const flags={scanner_ready:false,ordersEnabled:false,alertsEnabled:false,marketCollection:false,actualScheduler:false,mode:'FIXTURE'};
const json=(x,status=200)=>new Response(JSON.stringify({...x,...flags}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const expected={UNPLANNED:3,PENDING:0,MISSING:1,UNKNOWN:0,BAR_ONLY:1,RAW_RECONCILED:1,CONFLICT:0};
const bar={time:END-M,end:END,open:100,high:101,low:100,close:101,volume:3,turnover:302,last:END-100};
const flow={buyTurnover:202,sellTurnover:100,trades:2};
const same=(a,b)=>a!==null&&typeof a==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.entries(b).every(([k,v])=>a[k]===v);
function createProofWorker({clock=Date.now}={}){
 return {async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(!['/health','/api/storage-proof'].includes(path))return json({status:'NOT_FOUND'},404);
  if(request.method!=='GET')return json({status:'METHOD_NOT_ALLOWED'},405);
  const now=clock(),until=Number(env?.PILOT_PROOF_UNTIL_MS),active=typeof env?.PILOT_PROOF_UNTIL_MS==='string'&&/^\d{13}$/.test(env.PILOT_PROOF_UNTIL_MS)&&Number.isSafeInteger(now)&&Number.isSafeInteger(until)&&until>now&&until-now<=900000;
  if(path==='/health')return json({status:'WORKER_REACHABLE',binding_configured:typeof env?.PILOT_DB?.prepare==='function',proof_active:active,db_verified:false});
  if(!active)return json({status:'PROOF_DISABLED',db_verified:false},403);
  let db=env?.PILOT_DB;
  if(typeof db?.prepare!=='function'||typeof db?.batch!=='function')return json({status:'BINDING_MISSING'},503);
  let usage={statements:0,rows_read:0,rows_written:0},complete=true;
  const readOnly={
   prepare(sql){if(!/^\s*SELECT\s/i.test(sql))throw Error('WRITE_DENIED');return db.prepare(sql);},
   async batch(q){
    const r=await db.batch(q);usage.statements+=q.length;
    if(!Array.isArray(r)||r.length!==q.length||r.some(x=>x?.success!==true||!Array.isArray(x.results)))throw Error('BATCH_UNVERIFIED');
    for(const row of r){
     for(const k of ['rows_read','rows_written']){
      const val=row.meta?.[k];if(!Number.isSafeInteger(val)||val<0)complete=false;else usage[k]+=val;
     }
    }
    if(usage.rows_written!==0)throw Error('UNEXPECTED_WRITE');
    return r;
   }
  };
  try{
   const win={from:END,to:END+M,watch:WATCH};
   const proof=await createPilotStore(readOnly,{mode:'FIXTURE',clock}).audit(win);
   const isolated=await createPilotStore(readOnly,{mode:'READ_ONLY_PILOT',clock}).audit(win);
   const q=readOnly.prepare('SELECT market,state,reason,bar_json,tape_json,attempts FROM pilot_slot WHERE mode=? AND end_ms=? ORDER BY market').bind('FIXTURE',END);
   const rows=(await readOnly.batch([q]))[0].results;
   const [btc,eth,sol]=rows;
   const payloadOk=rows.length===3&&btc?.market==='KRW-BTC'&&btc.state==='RAW_RECONCILED'&&btc.reason==='RECONCILED'&&btc.attempts===1&&same(JSON.parse(btc.bar_json),bar)&&same(JSON.parse(btc.tape_json),flow)
     &&eth?.market==='KRW-ETH'&&eth.state==='BAR_ONLY'&&eth.reason==='INCOMPLETE_TAPE'&&eth.attempts===1&&same(JSON.parse(eth.bar_json),bar)&&eth.tape_json===null
     &&sol?.market==='KRW-SOL'&&sol.state==='PENDING'&&sol.reason==='AWAITING_DATA'&&sol.attempts===0&&sol.bar_json===null&&sol.tape_json===null;
   const ok=proof.expected===6&&same(proof.counts,expected)&&isolated.expected===6&&isolated.counts.UNPLANNED===6&&payloadOk;
   return json({status:ok?'FIXTURE_MATCH':'FIXTURE_MISMATCH',db_verified:ok,fixture_payload_verified:payloadOk,expected_slots:proof.expected,counts:proof.counts,fixture_isolated:isolated.counts.UNPLANNED===6,usage:complete?usage:{statements:usage.statements,rows_read:null,rows_written:null},usage_measured:complete},ok?200:409);
  }catch{return json({status:'STORAGE_UNAVAILABLE',db_verified:false},503);}
 }};
}
return createProofWorker();

})();
// Isolated, manually invoked research collection; no cron, public routes, or orders.
// Requires one explicit fixed minute, a private activation token and a single market.
// The cycle's unique key is the durable one-shot reservation, even on isolate restart.




const M=60000, WATCH=new Set(['KRW-BTC','KRW-ETH','KRW-SOL']);
const safe={scanner_ready:false,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false,actualScheduler:false};
const reply=(body,status=200)=>new Response(JSON.stringify({...body,...safe}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const mode='READ_ONLY_PILOT';
function liveConfig(env,n) {
 const end=Number(env?.PILOT_LIVE_END_MS),market=env?.PILOT_LIVE_MARKET,token=env?.PILOT_LIVE_TOKEN;
 if(typeof env?.PILOT_LIVE_END_MS!=='string'||!/^\d{13}$/.test(env.PILOT_LIVE_END_MS)||!Number.isSafeInteger(end)||end%M||
 !Number.isSafeInteger(n)||n<end||n>=end+M-15000||!WATCH.has(market)||typeof token!=='string'||! /^[A-Za-z0-9_-]{32,128}$/.test(token))return null;
 return {end,market,token};
}
export function createLiveWorker({clock=Date.now,api=publicApi(),proof=proofWorker}={}) {
 return {async fetch(request,env) {
  if(new URL(request.url).pathname!=='/api/storage-collect')return proof.fetch(request,env);
  if(request.method!=='POST')return reply({status:'METHOD_NOT_ALLOWED'},405);
  const n=clock(),cfg=liveConfig(env,n);
  if(!cfg||request.headers.get('x-dark-pilot-token')!==cfg.token)return reply({status:'LIVE_DISABLED_OR_UNAUTHORIZED'},403);
  const {end,market}=cfg,db=env?.PILOT_DB;
  if(typeof db?.prepare!=='function'||typeof db?.batch!=='function')return reply({status:'BINDING_MISSING'},503);
  const use={statements:0,rows_read:0,rows_written:0,upstream_requests:0};
  let complete=true;
  const measured={
   prepare(sql){return db.prepare(sql);},
   async batch(q){
    if(use.statements+q.length>25)throw Error('SQL_BUDGET');
    use.statements+=q.length;
    const result=await db.batch(q);
    if(!Array.isArray(result)||result.length!==q.length||result.some(r=>r?.success!==true||!Array.isArray(r.results)))throw Error('D1_RESULT_UNVERIFIED');
    for(const r of result)for(const k of ['rows_read','rows_written']) {
     if(!Number.isSafeInteger(r.meta?.[k])||r.meta[k]<0)complete=false;
     else use[k]+=r.meta[k];
    }
    return result;
   }
  };
  const query=async(sql,...p)=>(await measured.batch([measured.prepare(sql).bind(...p)]))[0];
  const usage=()=>({...use,rows_read:complete?use.rows_read:null,rows_written:complete?use.rows_written:null});
  try {
   // Reject any pre-existing cycle for this minute, rather than overwriting or retrying.
   const reservation=await query('INSERT INTO pilot_cycle(mode,end_ms,watch_json,registered_at) VALUES(?,?,?,?) ON CONFLICT(mode,end_ms) DO NOTHING',mode,end,JSON.stringify([market]),n);
   if(reservation.meta?.changes!==1)return reply({status:'CYCLE_ALREADY_RESERVED_OR_UNVERIFIED',end,market,usage:usage()},409);
   const plan={status:'PLANNED_OFFLINE',firstMinuteEnd:end,lastMinuteEnd:end,watch:[{symbol:market}],actualScheduler:false,marketCollection:false,...safe};
   const store=createPilotStore(measured,{mode,clock});
   const r=await runPilotCycle({store,plan,end,clock,api:async(path,params)=>{
    if(use.upstream_requests>=5)throw Error('UPSTREAM_BUDGET');
    if(params.market!==market)throw Error('MARKET_SCOPE');
    use.upstream_requests++;
    return api(path,params);
   }});
   const out=r.rows[0];
   const data=(await query('SELECT state,reason,received_at,bar_json,tape_json,attempts FROM pilot_slot WHERE mode=? AND end_ms=? AND market=?',mode,end,market)).results;
   const row=data.length===1?data[0]:null;
   const persisted=!!(out&&row&&['RAW_RECONCILED','BAR_ONLY','UNKNOWN'].includes(out.status)&&row.state===out.status&&row.reason===out.reason&&row.attempts===1&&Number.isSafeInteger(row.received_at)&&row.received_at>=end&&row.received_at<end+M&&
    (row.state==='UNKNOWN'?row.bar_json===null&&row.tape_json===null:typeof row.bar_json==='string'&&(row.state==='RAW_RECONCILED'?typeof row.tape_json==='string':row.tape_json===null)));
   return reply({status:persisted?'PERSISTED_READBACK':'NOT_VERIFIED',market,end,mode,observation:out??null,db_verified:persisted,bar_saved:persisted&&row.bar_json!==null,tape_saved:persisted&&row.tape_json!==null,usage:usage(),usage_measured:complete},persisted?200:409);
  }catch{
   return reply({status:'STORAGE_OR_COLLECTION_UNAVAILABLE',market,end,mode,db_verified:false,usage:usage(),usage_measured:complete},503);
  }
 }};
}
export default createLiveWorker();
