// Optional read-only staging wrapper. No collection or DB writes on a public request.
export function createStorageStatusGateway(base,store,{clock=Date.now,watch=['KRW-BTC','KRW-ETH','KRW-SOL']}={}){
 if(typeof base?.fetch!=='function'||typeof store?.audit!=='function')throw Error('GATEWAY_BINDING_REQUIRED');
 const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
 const reply=(obj,status=200,extra={})=>new Response(JSON.stringify(obj),{status,headers:{...headers,...extra}});
 const flags={scanner_ready:false,ordersEnabled:false,alertsEnabled:false,publication:'staging_only'};
 return {async fetch(request){
  if(new URL(request.url).pathname!=='/api/storage-status')return base.fetch(request);
  if(request.method!=='GET')return reply({error:'METHOD_NOT_ALLOWED',...flags},405,{allow:'GET'});
  try{
   const to=Math.floor(clock()/60000)*60000,r=await store.audit({from:to-59*60000,to,watch});
   return reply({mode:r.mode,expected:r.expected,counts:r.counts,repairCount:r.repairs.length,...flags});
  }catch{return reply({status:'STORAGE_UNAVAILABLE',...flags},503);}
 }};
}
