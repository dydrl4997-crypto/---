// Audit-only dashboard build from verified pilot source. No register/claim/record.
const {createPilotStore}=(()=>{
const M=60000, MAX_WINDOW=60, ALLOWED=new Set(['KRW-BTC','KRW-ETH','KRW-SOL']);
const SAFE={ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
const safeFlags=obj=>Object.keys(SAFE).every(k=>obj?.[k]===false);
const tSlot=t=>Number.isSafeInteger(t)&&t>0&&t%M===0;
const markets=watch=>{
 if(!Array.isArray(watch)||watch.length<1||watch.length>3||watch.some(m=>!ALLOWED.has(m))||new Set(watch).size!==watch.length)throw Error('INVALID_WATCH_SCOPE');
 return [...watch].sort();
};
/** @param {any} db @param {{mode?: string, clock?: () => number}} [options] */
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
 return {audit};
}

return {createPilotStore};
})();
// Isolated Cloudflare remote proof. ONLY read operations, no public write path.
const END=1797465600000,M=60000,WATCH=['KRW-BTC','KRW-ETH','KRW-SOL'];
const flags={scanner_ready:false,ordersEnabled:false,alertsEnabled:false,marketCollection:false,actualScheduler:false,mode:'FIXTURE'};
const json=(x,status=200)=>new Response(JSON.stringify({...x,...flags}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const expected={UNPLANNED:3,PENDING:0,MISSING:1,UNKNOWN:0,BAR_ONLY:1,RAW_RECONCILED:1,CONFLICT:0};
const bar={time:END-M,end:END,open:100,high:101,low:100,close:101,volume:3,turnover:302,last:END-100};
const flow={buyTurnover:202,sellTurnover:100,trades:2};
const same=(a,b)=>a!==null&&typeof a==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.entries(b).every(([k,v])=>a[k]===v);
export function createProofWorker({clock=Date.now}={}){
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
export default createProofWorker();
