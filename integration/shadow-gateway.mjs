// Staging-only wrapper. It serves a verified historical manifest, never live signals.
// The deployed worker is not changed until the production release gate is approved.
export function createShadowGateway(baseWorker,manifest){
 if(!baseWorker||typeof baseWorker.fetch!=='function'||manifest?.schema!=='dark-shadow-integration-v1'||manifest.mode!=='HISTORICAL_REPLAY'||manifest.scanner_ready!==false||manifest.ordersEnabled!==false||manifest.alertsEnabled!==false||manifest.entryOverride!==false||manifest.gradeOverride!==false||!Number.isSafeInteger(manifest.source_as_of)||!Number.isSafeInteger(manifest.reports_verified)||manifest.reports_verified!==13||manifest.source_status==='PARTIAL'&&manifest.source_complete!==false)throw Error('UNSAFE_MANIFEST');
 // No records from strategy output or private position input are exposed.
 const summary={schema:manifest.schema,mode:manifest.mode,source_as_of:manifest.source_as_of,source_status:manifest.source_status,source_complete:manifest.source_complete,coverage:manifest.coverage,reports_verified:manifest.reports_verified,live_storage:manifest.live_storage,live_scheduler:manifest.live_scheduler,live_dashboard_publication:'not_connected',scanner_ready:false,ordersEnabled:false,alertsEnabled:false};
 return {async fetch(request){
  if(new URL(request.url).pathname!=='/api/integration-status')return baseWorker.fetch(request);
  const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
  if(request.method!=='GET')return new Response(JSON.stringify({error:'METHOD_NOT_ALLOWED'}),{status:405,headers:{...headers,allow:'GET'}});
  return new Response(JSON.stringify(summary),{status:200,headers});
 }};
}
