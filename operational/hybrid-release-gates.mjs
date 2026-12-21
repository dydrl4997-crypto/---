// Research readiness only. Cannot mutate deployment, publish, or activate alerts.
import {STEP,slotMode} from './hybrid-policy.mjs';
export function releaseStatus({remoteState,baseline,target,light,connection,now=Date.now()}={}){
 const failures=[];
 if(remoteState?.provenance!=='LIVE_PRIVATE_STATE'||remoteState?.differentRunVerified!==true||remoteState?.exactReadback!==true||remoteState?.durabilityVerified!==true)failures.push('PRIVATE_LIVE_REMOTE_STATE_NOT_VERIFIED');
 if(!baseline||baseline.provenance!=='ACTUAL_BITHUMB'||!Number.isSafeInteger(baseline.asOf)||baseline.asOf<0||baseline.asOf%STEP!==0||slotMode(baseline.asOf)!=='FULL'||baseline.fullMarketAnalysis!==true||baseline.p1Verified!==true)failures.push('ACTUAL_SCHEDULED_FULL_BASELINE_NOT_VERIFIED');
 if(!target||target.provenance!=='ACTUAL_BITHUMB'||!baseline||target.baselineRunId!==baseline.runId||target.asOf!==baseline.asOf+STEP||target.continuityVerified!==true||target.outsideScopePreserved!==true||target.fullMarketAnalysis!==false)failures.push('ACTUAL_ADJACENT_SCOPE_NOT_VERIFIED');
 if(!light||light.source!=='BITHUMB_PUBLIC_TICKER_ONLY'||light.fullMarketAnalysis!==false||!Number.isSafeInteger(light.finishedAt)||now-light.finishedAt>STEP||light.finishedAt>now||!light.fresh)failures.push('CURRENT_LIGHT_WATCH_NOT_VERIFIED');
 if(connection?.productionReadbackVerified!==true||connection?.fullRoutePreserved!==true||connection?.staleGuardVerified!==true)failures.push('PRODUCTION_READBACK_NOT_VERIFIED');
 return {schema:'dark-hybrid-release-gates-v1',status:failures.length?'BLOCKED':'REVIEW_REQUIRED',failures,activationAuthorized:false,ordersEnabled:false,alertsEnabled:false,entryAllowed:false};
}
