// Isolated selection experiment ONLY. Caller supplies the original planner result and validated fresh quotes.
const grades=new Set(['A','B','BMINUS']);
export function shadowPlan({all,prior,fresh,slot,baseline,lastSeen={},cap=60}){
 if(!Number.isInteger(cap)||cap<1||cap>60||!Number.isSafeInteger(slot)||!Array.isArray(baseline?.selection)||baseline.selection.length>cap||baseline.selection[0]?.symbol!=='KRW-BTC'||baseline.selection[0]?.reason!=='BTC_BENCHMARK'||new Set(baseline.selection.map(x=>x.symbol)).size!==baseline.selection.length)throw Error('SHADOW_INPUT');
 const known=new Map(all.map(x=>[x.market,x])),freshMap=new Map(fresh.filter(x=>x.symbol!=='KRW-BTC'&&known.get(x.symbol)?.market_warning==='NONE'&&Number.isFinite(x.turnover)&&x.turnover>=3e8&&Number.isFinite(x.change)).map(x=>[x.symbol,x]));
 const protectedRows=baseline.selection.filter(x=>x.reason!=='NEW_LIGHT_SCREEN');
 const selected=new Set(protectedRows.map(x=>x.symbol)),result=[...protectedRows];
 const candidateSet=new Set((prior.candidates??[]).filter(x=>grades.has(x.grade)&&Number.isSafeInteger(x.lastObservedAt)&&x.lastObservedAt<slot&&slot-x.lastObservedAt<=4*3600000).map(x=>x.symbol));
 const priorResearch=protectedRows.filter(x=>x.reason==='SENSITIVE_RESEARCH_RECHECK').length;
 const pool=new Set([...baseline.selection.filter(x=>x.reason==='NEW_LIGHT_SCREEN').map(x=>x.symbol),...(baseline.deferred??[])].filter(x=>freshMap.has(x)&&!candidateSet.has(x)));
 const add=(symbol,reason)=>{if(result.length<cap&&!selected.has(symbol)&&pool.has(symbol)){selected.add(symbol);result.push({symbol,reason});return true;}return false;};
 // Preserve original approved rechecks, use at most four more ungraded research slots.
 let extras=0;
 for(const r of prior.researchQueue??[]){
  if(extras>=Math.max(0,Math.min(4,12-priorResearch))||result.length>=baseline.selection.length)break;
  if(r.grade===null&&r.entryAllowed===false&&Number.isSafeInteger(r.lastObservedAt)&&r.lastObservedAt<slot&&slot-r.lastObservedAt<=4*3600000&&add(r.symbol,'SHADOW_RESEARCH_EXTRA'))extras++;
 }
 const rest=[...pool].filter(x=>!selected.has(x));
 const seen=x=>Number.isSafeInteger(lastSeen[x])&&lastSeen[x]<slot?lastSeen[x]:-1;
 const move=[...rest].sort((a,b)=>Math.abs(freshMap.get(b).change)-Math.abs(freshMap.get(a).change)||freshMap.get(b).turnover-freshMap.get(a).turnover||a.localeCompare(b));
 const rotate=[...rest].sort((a,b)=>seen(a)-seen(b)||Math.abs(freshMap.get(b).change)-Math.abs(freshMap.get(a).change)||a.localeCompare(b));
 // Never increase the original scope; alternate new slots between move and rotation pools.
 let i=0,j=0,turn=0;
 while(result.length<baseline.selection.length){
  const useMove=turn++%2===0,arr=useMove?move:rotate;
  let advanced=false;
  while((useMove?i:j)<arr.length){const x=arr[useMove?i++:j++];if(add(x,useMove?'SHADOW_NEW_MOVE':'SHADOW_NEW_ROTATION')){advanced=true;break;}}
  if(!advanced){const other=useMove?rotate:move;let ok=false;for(const x of other)if(add(x,useMove?'SHADOW_NEW_ROTATION':'SHADOW_NEW_MOVE')){ok=true;break;}if(!ok)break;}
 }
 if(result.length!==baseline.selection.length||protectedRows.some(x=>!selected.has(x.symbol)))throw Error('SHADOW_SCOPE_OR_PROTECTION');
 return {selection:result,added:result.filter(x=>!baseline.selection.some(b=>b.symbol===x.symbol)).map(x=>x.symbol),removed:baseline.selection.filter(x=>!selected.has(x.symbol)).map(x=>x.symbol),extraResearch:extras,entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
}
