// Private research-only adapter around original engine. No full publication or state/cache writes.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {safety,STEP,MAX_TRACK} from './hybrid-policy.mjs';
export function scopeApi(api,selected){
 const ids=new Set(selected);
 if(!ids.size||ids.size!==selected.length||ids.size>MAX_TRACK||[...ids].some(x=>!/^KRW-[A-Z0-9]+$/.test(x)))throw Error('INVALID_TRACK_SCOPE');
 const wrapped=async(path,params={})=>{
  if(path==='v1/market/all'){
   const list=await api(path,params);if(!Array.isArray(list))throw Error('MARKET_LIST_INVALID');
   const found=list.filter(r=>ids.has(r.market));if(new Set(found.map(r=>r.market)).size!==ids.size)throw Error('TRACK_MARKET_MISSING');
   return found;
  }
  if(path==='v1/ticker'){
   const requested=String(params.markets??'').split(',');if(!requested.length||requested.some(x=>!ids.has(x)))throw Error('OUTSIDE_TRACK_TICKER_SCOPE');
   const a=await api(path,params);if(!Array.isArray(a)||a.some(x=>!requested.includes(x.market)))throw Error('OUTSIDE_TRACK_TICKER_RESPONSE');return a;
  }
  if(/^v1\/candles\/(days|minutes\/(1|3|5|15|30|60|240))$/.test(path)||path==='v1/trades/ticks'){
   if(!ids.has(params.market))throw Error('OUTSIDE_TRACK_MARKET_SCOPE');return api(path,params);
  }
  if(path==='v1/notices')return api(path,params);
  throw Error('UNAPPROVED_PUBLIC_ENDPOINT');
 };
 if(typeof api.legacy==='function')wrapped.legacy=async(m,tf)=>{if(!ids.has(m))throw Error('OUTSIDE_TRACK_LEGACY_SCOPE');return api.legacy(m,tf)};
 return wrapped;
}
export async function runScoped({scan,api,selected,now=Date.now,cache={},archive={},verified={},operations={},scanOptions={}}){
 const ids=selected.map(x=>x.symbol),scoped=scopeApi(api,ids);
 const slice=o=>Object.fromEntries(ids.filter(k=>Object.hasOwn(o,k)).map(k=>[k,structuredClone(o[k])]));
 // Only pass queue/live metadata for scoped targets. Full queue is never replaced.
 const privateArchive=slice(archive),privateVerified=slice(verified);
 const privateOps=structuredClone(operations);for(const k of ['queue','deferredHistory'])privateOps[k]=Object.fromEntries(Object.entries(privateOps[k]??{}).filter(([,v])=>ids.includes(v.symbol)));
 for(const k of ['live','liveFrames','noticeReview'])privateOps[k]=slice(privateOps[k]??{});
 const raw=await scan({...scanOptions,api:scoped,now,cache:slice(cache),archive:privateArchive,verified:privateVerified,operations:privateOps});
 if(!['OK','PARTIAL'].includes(raw.status)||raw.metrics?.fullCoverage!==true||raw.total!==ids.length||raw.metrics?.primaryCompletedMarkets!==ids.length||raw.results?.length!==ids.length||new Set(raw.results.map(r=>r.symbol)).size!==ids.length||raw.results.some(r=>!ids.includes(r.symbol))||raw.analysisAsOf+STEP<=now())throw Error('TRACK_INCOMPLETE_OR_EXPIRED');
 // Scope complete internal source only for unchanged pipeline. NEVER use as a global output or continuity receipt.
 return {internal:raw,archive:privateArchive,verified:privateVerified,coverage:{scope:'TARGETED_RESEARCH_ONLY',targetCount:ids.length,covered:raw.results.length,valid:raw.valid,partial:raw.partial,invalid:raw.invalid,asOf:raw.analysisAsOf,requests:raw.metrics.requests,requestErrors:raw.metrics.requestErrors,...safety}};
}
export function trackSidecar(plan,coverage,p1){
 if(!['TRACK','HISTORICAL_CONTROL'].includes(plan.mode)||coverage.scope!=='TARGETED_RESEARCH_ONLY'||coverage.asOf!==plan.slot||coverage.fullMarketAnalysis!==false||p1?.asOf!==plan.slot||p1.scope!==plan.selected.length||p1.scope!==coverage.covered||['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'].some(k=>p1[k]!==false))throw Error('TRACK_REPORT_MISMATCH');
 const selected=plan.selected.map(x=>x.symbol),rows=Object.entries(p1.rows??{});if(rows.length!==selected.length||rows.some(([s])=>!selected.includes(s)))throw Error('TRACK_SCOPE_MISMATCH');
 return {schema:'dark-hybrid-track-v1',mode:plan.mode,asOf:plan.slot,baselineRunId:plan.baselineRunId??null,baselineAsOf:plan.baselineAsOf??null,coverage,selected:plan.selected,deferred:plan.deferred??[],rows:rows.map(([symbol,r])=>({symbol,branches:Object.fromEntries(Object.entries(r.branches??{}).map(([k,b])=>[k,{firstGrade:b.firstGrade,currentGrade:b.currentGrade,lastConfirmedGrade:b.lastConfirmedGrade,transition:plan.mode==='HISTORICAL_CONTROL'?'CONTROL_NO_CONTINUITY':b.transition,phase:b.phase,entryAllowed:false}]))})),continuityVerified:plan.mode==='TRACK'&&p1.scopeType==='TARGETED_RESEARCH_ONLY'&&p1.fullMarketAnalysis===false&&p1.continuityVerified===true&&p1.baselineRunId===plan.baselineRunId&&p1.baselineAsOf===plan.baselineAsOf,...safety};
}

