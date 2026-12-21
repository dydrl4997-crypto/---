// Opt-in research scheduling/selection only. Never modifies original grades.
export const STEP=900000, MAX_TRACK=30, HOURS=[7,12,15,18,21,23];
export const safety={ordersEnabled:false,alertsEnabled:false,entryAllowed:false,gradeOverride:false,entryOverride:false,fullMarketAnalysis:false};
const sym=x=>typeof x==='string'&&/^KRW-[A-Z0-9]+$/.test(x);
const good=new Set(['OK','QUALIFIED','RECOVERED']);
const rank={BPLUS:2,B:1};
export function slotMode(slot){
 if(!Number.isSafeInteger(slot)||slot<0||slot%STEP)throw Error('INVALID_CLOSED_SLOT');
 const d=new Date(slot+32400000),h=d.getUTCHours(),m=d.getUTCMinutes();
 if(h===0&&m===15)return 'SPECIAL_0015_EXISTING';
 if(m===0&&HOURS.includes(h))return 'FULL';
 if(h>=7&&h<23)return 'TRACK';
 return 'BACKGROUND_ONLY';
}
export function validateFull(d){
 if(d?.schema!=='dark-live-operational-v1'||d.mode!=='LIVE_FULL_RESEARCH'||d.source!=='BITHUMB_PUBLIC_REST'||d.fullMarketAnalysis!==true||d.scanner_ready!==false||d.entryAllowed!==false||d.ordersEnabled!==false||d.alertsEnabled!==false||!/^\d+$/.test(String(d.runId))||!Number.isSafeInteger(d.asOf)||d.asOf%STEP||!Number.isSafeInteger(d.finishedAt)||d.finishedAt<d.asOf||d.finishedAt>=d.asOf+STEP||!Array.isArray(d.rows)||!d.rows.length||d.rows.length!==d.detailScope||d.detailScope!==d.tickerUniverse||d.primaryCompleted!==d.detailScope||d.tickerCoverage!==d.tickerUniverse||new Set(d.rows.map(r=>r.symbol)).size!==d.rows.length||!d.rows.every(r=>sym(r.symbol))||!['OK','PARTIAL'].includes(d.sourceStatus)||d.p1?.schema!=='dark-p1-research-v1'||d.p1.asOf!==d.asOf||d.p1.scope!==d.detailScope||d.p1.mode!=='RESEARCH_ONLY'||['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'].some(k=>d.p1[k]!==false))throw Error('INVALID_OR_MISSING_FULL_BASELINE');
 for(const r of d.rows)if(!Array.isArray(r.branches)||r.branches.length!==3||new Set(r.branches.map(b=>b.kind)).size!==3||r.branches.some(b=>!['PULLBACK','REBOUND','MOMENTUM'].includes(b.kind)||b.mode!=='RESEARCH_ONLY'||b.entryAllowed!==false))throw Error('INVALID_OR_UNSAFE_BASELINE_ROWS');
 return d;
}
export function candidates(d){
 validateFull(d);
 return d.rows.flatMap(r=>{
  if(!good.has(r.dataStatus))return [];
  const branches=r.branches.filter(b=>rank[b.grade]&&b.research?.currentGrade===b.grade&&Number.isFinite(b.score)&&(b.grade==='B'?b.score>=65&&b.score<75:b.score>=75&&b.score<80));
  if(!branches.length)return [];
  const grade=branches.some(b=>b.grade==='BPLUS')?'BPLUS':'B';
  return [{symbol:r.symbol,grade,strategies:branches.map(b=>b.kind),turnover24h:Number.isFinite(r.turnover24h)?r.turnover24h:null}];
 }).sort((a,b)=>rank[b.grade]-rank[a.grade]||(b.turnover24h??-1)-(a.turnover24h??-1)||a.symbol.localeCompare(b.symbol));
}
export function makePlan(d,slot,{cap=MAX_TRACK}={}){
 const mode=slotMode(slot);if(!Number.isInteger(cap)||cap<1||cap>MAX_TRACK)throw Error('INVALID_CAP');
 if(mode!=='TRACK')return {mode,slot,selected:[],deferred:[],...safety};
 try{validateFull(d)}catch(e){return {mode:'NEED_FULL_BASELINE',slot,reason:e.message,selected:[],deferred:[],...safety}}
 // Baseline must be the most recent scheduled FULL slot, not just a recent historical report.
 let wanted=slot-STEP;while(slotMode(wanted)!=='FULL'&&slot-wanted<=5*3600000)wanted-=STEP;
 if(d.asOf!==wanted||d.finishedAt>=slot)return {mode:'NEED_FULL_BASELINE',slot,reason:'STALE_OR_MISSED_SCHEDULED_FULL',expectedBaseline:wanted,selected:[],deferred:[],...safety};
 const all=candidates(d);return {mode:'TRACK',slot,baselineRunId:String(d.runId),baselineAsOf:d.asOf,candidateCount:all.length,selected:all.slice(0,cap),deferred:all.slice(cap),...safety};
}
// Historic controls are never active candidates. Only a deliberately isolated live connection probe.
export function historicalControls(d,cap=3){
 if(!Number.isInteger(cap)||cap<1||cap>3)throw Error('CONTROL_CAP');
 return candidates(d).slice(0,cap).map(x=>({...x,selection:'HISTORICAL_CONTROL_NOT_CURRENT'}));
}
