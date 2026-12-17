// Internal one-shot orchestration. Not an HTTP handler, cron or deployed Worker entrypoint.
import {collectMinutePilot} from '../../cloudflare-worker/trade-reconcile.mjs';
const safe={scanner_ready:false,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
export async function runPilotCycle({store,plan,end,api,clock=Date.now}){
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
