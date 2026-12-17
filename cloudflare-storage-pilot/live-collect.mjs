// Isolated, manually invoked research collection; no cron, public routes, or orders.
// Requires one explicit fixed minute, a private activation token and a single market.
// The cycle's unique key is the durable one-shot reservation, even on isolate restart.
import {createPilotStore} from '../integration/storage/pilot-store.mjs';
import {runPilotCycle} from '../integration/storage/run-pilot-cycle.mjs';
import {publicApi} from '../cloudflare-worker/trade-reconcile.mjs';
import proofWorker from './worker.mjs';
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
