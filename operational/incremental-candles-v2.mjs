// Read-only candidate adapter; original strategy/scoring and storage formats are unchanged.
// V2: prior verified response with exact proof may retain existing gaps. A gap never becomes a confirmed candle; existing health/repair gates stay unchanged.
const DAY=86400000,WINDOW=200,RECENT=16,MAX_ADVANCE=12;
const fields=['time','end','open','high','low','close','volume','turnover'];
export const exactBar=(a,b)=>!!a&&!!b&&fields.every(k=>Number.isFinite(a[k])&&Number.isFinite(b[k])&&a[k]===b[k]);
export const exactWindow=(a,b)=>a.length===b.length&&a.every((v,i)=>exactBar(v,b[i]));
export function createIncrementalCollector({requestClosed,mergeChecked,units,boundary,inspectBars}){
 const contiguous=(bars,u,end,count)=>bars.length===count&&bars.at(-1)?.end===end&&bars.every((b,i)=>i===0||b.time===bars[i-1].end);
 const overlap=(old,fresh)=>{
  const by=new Map(old.map(x=>[x.time,x]));let n=0;
  for(const x of fresh)if(by.has(x.time)){n++;if(!exactBar(by.get(x.time),x))throw Error('CLOSED_BAR_CONFLICT');}
  return n;
 };
 return async function collect({api,market,tf,slot,previous,forceAudit=false}){
  const u=units[tf];if(!u||!/^KRW-[A-Z0-9]+$/.test(market)||!Number.isSafeInteger(slot)||slot%900000)throw Error('INVALID_SCOPE');
  const end=boundary(slot,u),step=u*60000,required=Math.min(WINDOW,Math.floor(30*DAY/step)+1),log=[];let old=[],reason='INITIAL_FULL';
  if(previous){
   if(previous.market!==market||previous.tf!==tf||!Number.isSafeInteger(previous.asOf)||previous.asOf>=slot)throw Error('BASELINE_IDENTITY');
   if(!Array.isArray(previous.archive))throw Error('BASELINE_ARCHIVE');
   // A corrupted/future prior must be quarantined; never silently replace it.
   try{if(previous.archive.length)inspectBars(previous.archive,u,previous.asOf);}catch{throw Error('CACHE_INTEGRITY_FAILURE');}
   old=previous.archive;
  }
  const state=(archive,mode,sourceFresh,lastFullAt,detail)=>{
   const bars=archive.slice(-WINDOW);
   return {bars,archive,record:{market,tf,asOf:slot,archive,verifiedEnd:sourceFresh&&bars.at(-1)?.end===end?end:null,sourceVerified:sourceFresh,lastFullAt},meta:{sourceFresh,recovered:0,requests:log.length,notes:[mode,detail]},mode,reason:detail,requests:log};
  };
  const fetch=async count=>{
   log.push(count);const bars=await requestClosed(api,market,u,end,count,slot);
   if(!bars.length)throw Error('EMPTY_CANDLE_RESPONSE');
   return bars;
  };
  const full=async why=>{
   const fresh=await fetch(WINDOW);overlap(old,fresh);
   // If a previously stored bar now disappears from a full overlapping window,
   // a correction/deletion or source gap is possible. Do not promote stale storage.
   const seen=new Set(fresh.map(b=>b.time));
   if(old.some(b=>b.time>=fresh[0].time&&b.end<=end&&!seen.has(b.time)))throw Error('CLOSED_BAR_DISAPPEARED');
   const archive=mergeChecked(old,fresh,u,slot);
   return state(archive,'FULL',true,slot,why);
  };
  if(previous){
   // Verification of the response and completeness of its latest bar are distinct.
   // An unchanged parent may be reused only when its last actual closed candle
   // reaches its boundary; old gaps remain visible to unchanged health/repair gates.
   const observedEnd=old.at(-1)?.end;
   const valid=previous.sourceVerified===true&&Number.isSafeInteger(previous.lastFullAt)&&previous.lastFullAt<=previous.asOf&&Number.isSafeInteger(observedEnd)&&observedEnd<=boundary(previous.asOf,u)&&(previous.verifiedEnd===null||previous.verifiedEnd===observedEnd&&observedEnd===boundary(previous.asOf,u));
   const advance=(end-(observedEnd??0))/step;
   if(forceAudit||!valid||slot-previous.lastFullAt>=DAY||advance<0||advance>MAX_ADVANCE){
    reason=forceAudit?'EXPLICIT_AUDIT':!valid?'CACHE_NOT_VERIFIED':slot-previous.lastFullAt>=DAY?'PERIODIC_AUDIT_DUE':'BACKFILL_REQUIRED';
   }else if(advance===0&&tf!=='15m'&&previous.verifiedEnd===end){
    return state(old.slice(),'REUSE',true,previous.lastFullAt,'SAME_VERIFIED_BOUNDARY_GAPS_PRESERVED');
   }else if(advance>=1&&old.slice(-WINDOW).length>=required){
    let fresh;
    try{fresh=await fetch(RECENT);}catch{reason='INCREMENTAL_RESPONSE_FAILED';}
    if(fresh){
     const n=overlap(old,fresh),freshTimes=new Set(fresh.map(b=>b.time));
     if(old.some(b=>b.time>=fresh[0].time&&b.end<=end&&!freshTimes.has(b.time)))throw Error('CLOSED_BAR_DISAPPEARED');
     if(fresh.length===RECENT&&fresh.at(-1).end>=observedEnd&&n>=RECENT-advance){
      const archive=mergeChecked(old,fresh,u,slot);
      const tail=archive.slice(-WINDOW);
      if(tail.length>=required){
       const newIntervals=tail.filter(b=>b.end>observedEnd);
       const complete=tail.at(-1)?.end===end&&newIntervals.length===advance;
       return state(archive,'INCREMENTAL',true,previous.lastFullAt,complete?'VERIFIED_OVERLAP_GAPS_PRESERVED':'LATEST_OR_NEW_GAP_REPAIR_REQUIRED');
      }
     }
     reason='INCREMENTAL_OVERLAP_UNVERIFIED';
    }
   }else reason='CACHE_HISTORY_SHORT';

  }
  return full(reason);
 };
}
