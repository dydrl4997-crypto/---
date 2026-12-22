// Private opt-in adapter. Proof is only trusted after exact private generation restore.
// No production writes or strategy modifications.
import {createHash} from 'node:crypto';
import {createIncrementalCollector} from './incremental-candles.mjs';
import {createIncrementalCollector as createV2} from './incremental-candles-v2.mjs';
const STEP=900000;
const sha=bars=>createHash('sha256').update(JSON.stringify(bars.map(b=>[b.time,b.end,b.open,b.high,b.low,b.close,b.volume,b.turnover]))).digest('hex');
export function createPrimaryProvider(deps,{slot,priorAsOf=null,priorProof=null,forceAudit=false,policy='v1'}={}){
 if(!['v1','v2'].includes(policy))throw Error('INVALID_PRIMARY_POLICY');
 const v2=policy==='v2',schema=v2?'dark-incremental-primary-proof-v2':'dark-incremental-primary-proof-v1';
 if(!Number.isSafeInteger(slot)||slot%STEP||priorAsOf!==null&&(!Number.isSafeInteger(priorAsOf)||priorAsOf%STEP||priorAsOf>=slot))throw Error('INVALID_PROVIDER_SLOT');
 if(priorProof&&(priorProof.schema!==schema||priorProof.asOf!==priorAsOf||!priorProof.frames))throw Error('INVALID_PROOF_GENERATION');
 const collect=(v2?createV2:createIncrementalCollector)(deps),seen={},modes={},failures={},fallbacks={};
 const count=(o,k)=>o[k]=(o[k]??0)+1;
 const provider=async({api,market,tf,now,cached=[],verifiedEnd,guard=()=>{}})=>{
  if(Math.floor(now/STEP)*STEP!==slot)throw Error('PROVIDER_SLOT_MISMATCH');
  const key=market+'|'+tf;if(Object.hasOwn(seen,key))throw Error('DUPLICATE_PRIMARY_FRAME');
  let requests=0;
  const guarded=async(...args)=>{guard();requests++;return api(...args)};
  let previous;
  try{
   if(cached.length){
    if(priorAsOf===null)throw Error('CACHE_WITHOUT_VERIFIED_GENERATION_TIME');
    const p=priorProof?.frames?.[key];
    // Missing/mismatched proof never authorizes cache reuse. Full audit still compares old archive.
    const trusted=!!p&&p.archiveSha256===sha(cached)&&p.verifiedEnd===(verifiedEnd??null)&&(!v2||p.observedEnd===cached.at(-1)?.end)&&Number.isSafeInteger(p.lastFullAt)&&p.lastFullAt<=priorAsOf;
    previous={market,tf,asOf:priorAsOf,archive:cached,verifiedEnd:trusted?p.verifiedEnd:null,sourceVerified:trusted,lastFullAt:trusted?p.lastFullAt:null};
   }
   const x=await collect({api:guarded,market,tf,slot,previous,forceAudit});
   count(modes,x.mode);if(x.mode==='FULL')count(fallbacks,x.reason);
   seen[key]={verifiedEnd:x.record.verifiedEnd,observedEnd:x.archive.at(-1)?.end,lastFullAt:x.record.lastFullAt,archiveSha256:sha(x.archive),sourceVerified:x.record.sourceVerified};
   return {bars:x.bars,archive:x.archive,meta:{...x.meta,requests}};
  }catch(e){
   const reason=String(e.message).slice(0,100);count(failures,reason);seen[key]=null;
   // Keep old bytes for quarantine/repair, but ensure the engine cannot use them as fresh.
   return {bars:[],archive:cached.slice(),meta:{sourceFresh:false,recovered:0,requests,error:'증분 검증 보류: '+reason,notes:['PREVIOUS_ARCHIVE_PRESERVED'] }};
  }
 };
 function finalize(result,archive,verified){
  if(result.analysisAsOf!==slot||!result.metrics?.fullCoverage||!['OK','PARTIAL'].includes(result.status))throw Error('PROOF_INCOMPLETE_SCAN');
  const frames={};let postScanChanged=0,unverified=0;
  for(const [key,p] of Object.entries(seen)){
   const [s,tf]=key.split('|'),a=archive[s]?.[tf];
   if(!p?.sourceVerified||(!v2&&p.verifiedEnd===null)||(verified[s]?.[tf]??null)!==p.verifiedEnd||!a?.length||a.at(-1)?.end!==p.observedEnd){unverified++;continue}
   if(p.archiveSha256!==sha(a)){postScanChanged++;continue} // repair/audit changed frame; re-audit next time
   frames[key]={archiveSha256:p.archiveSha256,verifiedEnd:p.verifiedEnd,lastFullAt:p.lastFullAt,...(v2?{observedEnd:p.observedEnd}:{})};
  }
  return {proof:{schema,asOf:slot,frames},summary:{modes:{...modes},fallbacks:{...fallbacks},failures:{...failures},proofFrames:Object.keys(frames).length,postScanChanged,unverified}};
 }
 return {provider,finalize};
}
