// Isolated, manually invoked research collection; no cron, public routes, or orders.
// Requires one explicit fixed minute, a private activation token and a single market.
// The cycle's unique key is the durable one-shot reservation, even on isolate restart.
import {createPilotStore} from '../integration/storage/pilot-store.mjs';
import {publicApi,collectMinutePilot} from '../cloudflare-worker/trade-reconcile.mjs';
import proofWorker from './worker.mjs';
const M=60000, WATCH=new Set(['KRW-BTC','KRW-ETH','KRW-SOL']);
const safe={scanner_ready:false,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false,actualScheduler:false};
const reply=(body,status=200)=>new Response(JSON.stringify({...body,...safe}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const mode='READ_ONLY_PILOT';
const BAR_KEYS=['time','end','open','high','low','close','volume','turnover','last'];
const TAPE_KEYS=['buyTurnover','sellTurnover','trades'];
function exactPayload(json,expected,keys) {
 if(typeof json!=='string'||!expected)return false;
 try {
  const v=JSON.parse(json);
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)&&Number.isFinite(expected[k])&&v[k]===expected[k]);
 }catch{return false;}
}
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
   // One atomic batch; a duplicate primary key rolls the entire batch back.
   // Never claim an earlier orphan or reuse an uncertain reservation.
   try {
    const reserved=await measured.batch([
     measured.prepare('INSERT INTO pilot_cycle(mode,end_ms,watch_json,registered_at) VALUES(?,?,?,?)').bind(mode,end,JSON.stringify([market]),n),
     measured.prepare("INSERT INTO pilot_slot(mode,end_ms,market,state,reason) VALUES(?,?,?,'PENDING','AWAITING_DATA')").bind(mode,end,market)
    ]);
    if(reserved.some(r=>r.meta?.changes!==1))throw Error('RESERVATION_UNVERIFIED');
   }catch(e){
    const existing=(await query('SELECT end_ms FROM pilot_cycle WHERE mode=? AND end_ms=?',mode,end)).results;
    if(existing.length===1)return reply({status:'CYCLE_ALREADY_RESERVED_OR_UNVERIFIED',end,market,usage:usage()},409);
    throw e;
   }
   const store=createPilotStore(measured,{mode,clock});
   const claim=await store.claim(market,end);
   if(claim.status!=='CLAIMED'||claim.attempt!==1)return reply({status:'CLAIM_NOT_VERIFIED',market,end,observation:claim,db_verified:false,usage:usage()},409);
   const result=await collectMinutePilot(async(path,params)=>{
    if(use.upstream_requests>=5)throw Error('UPSTREAM_BUDGET');
    if(params.market!==market)throw Error('MARKET_SCOPE');
    use.upstream_requests++;
    return api(path,params);
   },market,end,{now:clock,maxPages:4});
   const receipt=await store.record(result,{attempt:claim.attempt});
   const out={market,status:receipt.status,reason:receipt.reason,requests:result.requests};
   const data=(await query('SELECT state,reason,received_at,bar_json,tape_json,attempts FROM pilot_slot WHERE mode=? AND end_ms=? AND market=?',mode,end,market)).results;
   const row=data.length===1?data[0]:null;
   const persisted=!!(row&&receipt.changed===true&&['RAW_RECONCILED','BAR_ONLY','UNKNOWN'].includes(out.status)&&row.state===out.status&&row.state===result.status&&row.reason===out.reason&&row.reason===result.reason&&row.attempts===1&&Number.isSafeInteger(row.received_at)&&row.received_at>=end&&row.received_at<end+M&&
    (row.state==='UNKNOWN'?row.bar_json===null&&row.tape_json===null&&result.bar===null&&result.tape===null:exactPayload(row.bar_json,result.bar,BAR_KEYS)&&(row.state==='RAW_RECONCILED'?exactPayload(row.tape_json,result.tape,TAPE_KEYS):row.tape_json===null&&result.tape===null)));
   return reply({status:persisted?'PERSISTED_READBACK':'NOT_VERIFIED',market,end,mode,observation:out??null,db_verified:persisted,bar_saved:persisted&&row.bar_json!==null,tape_saved:persisted&&row.tape_json!==null,usage:usage(),usage_measured:complete},persisted?200:409);
  }catch{
   return reply({status:'STORAGE_OR_COLLECTION_UNAVAILABLE',market,end,mode,db_verified:false,usage:usage(),usage_measured:complete},503);
  }
 }};
}
export default createLiveWorker();
