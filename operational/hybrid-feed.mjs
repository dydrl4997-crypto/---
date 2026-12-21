// Separate endpoint; original full-market dashboard/result routes are delegated unchanged.
// No new feed can replace the existing validated full-market feed.
import {STEP,slotMode} from './hybrid-policy.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
export function validateSidecar(d,now){
 return d?.schema==='dark-hybrid-track-v1'&&['TRACK','HISTORICAL_CONTROL'].includes(d.mode)&&Number.isSafeInteger(d.asOf)&&d.asOf%STEP===0&&d.asOf<=now&&d.fullMarketAnalysis===false&&d.ordersEnabled===false&&d.alertsEnabled===false&&d.gradeOverride===false&&d.entryOverride===false&&d.entryAllowed===false&&d.coverage?.scope==='TARGETED_RESEARCH_ONLY'&&d.coverage.asOf===d.asOf&&d.coverage.fullMarketAnalysis===false&&Array.isArray(d.rows)&&d.rows.length===d.coverage.covered&&d.rows.length===d.selected?.length&&new Set(d.rows.map(r=>r.symbol)).size===d.rows.length&&d.rows.every(r=>/^KRW-[A-Z0-9]+$/.test(r.symbol)&&d.selected.some(s=>s.symbol===r.symbol)&&Object.values(r.branches??{}).every(b=>b.entryAllowed===false));
}
export function createHybridFeed(original,load,clock=Date.now){
 return {async fetch(request,...args){
  const u=new URL(request.url);if(u.pathname!=='/api/hybrid/status')return original.fetch(request,...args);
  if(request.method!=='GET')return json({status:'METHOD_NOT_ALLOWED'},405);
  try{
   const d=await load();
   if(!validateSidecar(d,clock()))return json({status:'UNVERIFIED_OR_UNAVAILABLE',entryAllowed:false},503);
   if(d.mode==='TRACK'&&(d.continuityVerified!==true||!/^\d+$/.test(String(d.baselineRunId))||!Number.isSafeInteger(d.baselineAsOf)||d.baselineAsOf%STEP||d.baselineAsOf>=d.asOf||slotMode(d.baselineAsOf)!=='FULL'||slotMode(d.asOf)!=='TRACK'))return json({status:'UNVERIFIED_TARGET_CONTINUITY',entryAllowed:false},503);
   const status=d.mode==='HISTORICAL_CONTROL'?'HISTORICAL_CONTROL_ONLY':clock()>=d.asOf+STEP?'STALE_TARGET_RESEARCH':'CURRENT_TARGET_RESEARCH';
   return json({status,report:d,fullMarketAnalysis:false,entryAllowed:false});
  }catch{return json({status:'UNVERIFIED_OR_UNAVAILABLE',entryAllowed:false},503)}
 }};
}

