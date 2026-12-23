// V108 bounded gap proof, real-bar recovery and diagnostic event-time indicators.
// Never fabricate OHLCV, never promote an entry. Positive evidence overrides absence.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {MAX_CORE,floorTurnover,decisionQuality} from './core-quality-v108.mjs';
const DAY=86400000, units={'15m':15,'30m':30,'1h':60,'4h':240};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const positive=b=>finite(b?.volume)&&b.volume>0&&finite(b?.turnover)&&b.turnover>0;
const eq=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-9*Math.max(Math.abs(a),Math.abs(b),1e-12);
const gapKey=(tf,time)=>tf+'|'+time;
const exactGap=(g,tf)=>!g.large&&g.end-g.time===units[tf]*60000;
const clean=e=>e?.status&&e.pages===1&&e.idTimeConflicts===0&&e.idRepeats===0&&e.identicalRows===0;
export function proveNoTrade({g,tape,lower,ticker,observedAt}){
 if(!clean(tape)||!Array.isArray(lower)||!lower.length||lower.some(b=>!positive(b)||b.end>g.time)||!(tape.oldest<g.time)||!(tape.newest<=observedAt))return null;
 if(tape.status==='NO_TRADE_BRACKETED_HINT'&&tape.newest>=g.end&&lower.some(b=>b.end>tape.oldest))return 'TAPE_BRACKET_AND_LOWER';
 // A stale last-trade price is not fresh for trading. It may corroborate inactivity
 // only if a separately current ticker snapshot exactly agrees with the latest tape
 // and the bounded lower candle actually contains that trade and same closing price.
 if(tape.status==='LAST_TRADE_BEFORE_GAP_HINT'&&ticker?.tradeAt===tape.newest&&tape.newest<g.time&&finite(ticker.generatedAt)&&ticker.generatedAt>=g.end&&ticker.observedAt>=ticker.generatedAt&&ticker.observedAt-ticker.generatedAt<=30000&&Math.abs(observedAt-ticker.observedAt)<=120000&&lower.some(b=>b.time<=ticker.tradeAt&&ticker.tradeAt<b.end&&eq(b.close,ticker.price)))return 'RECENT_TICKER_TAPE_AND_LOWER';
 return null;
}
export function selectTargets(rows,sets,slot,gapClass,limit=24,priority=[]){
 const priorities=new Set(priority),q=[];
 for(const r of rows){
  const choices=[],liquid=r.marketWarning==='NONE'&&(r.turnover24h>=3e8||floorTurnover(sets[r.symbol]?.['15m'],slot)>=3e8);
  for(const h of r.dataHealth??[]){if(!h.sourceFresh||h.error)continue;
   for(const g of h.gaps??[]){const start=h.expected-MAX_CORE[h.tf]*units[h.tf]*60000;
    if(!exactGap(g,h.tf)||g.end>slot||g.time<start)continue;
    const k=gapClass(r,h,g,sets[r.symbol]);if(['NO_TRADE_SUPPORTED','MAINTENANCE'].includes(k))continue;
    const score=(k==='TRADE_PRESENT'?10000:0)+(liquid?2000:0)+(priorities.has(r.symbol)?1000:0)+(g.end===h.expected?500:0)+(h.tf==='15m'?100:h.tf==='1h'?80:h.tf==='4h'?40:10)+Math.max(0,100-(slot-g.end)/900000);
    choices.push({symbol:r.symbol,tf:h.tf,g,classification:k,score});
   }
  }
  if(choices.length){choices.sort((a,b)=>b.score-a.score||b.g.end-a.g.end||a.tf.localeCompare(b.tf));q.push(choices[0]);}
 }
 // Slot-dependent deterministic tie rotation for otherwise equal candidates.
 const rotate=s=>{let h=(slot/900000)>>>0;for(const c of s)h=(Math.imul(h,16777619)^c.charCodeAt(0))>>>0;return h;};
 q.sort((a,b)=>b.score-a.score||rotate(a.symbol)-rotate(b.symbol)||a.symbol.localeCompare(b.symbol));
 return {selected:q.slice(0,limit),deferred:q.length-Math.min(q.length,limit)};
}
export function actualIndicators(bars,h,tf,series){
 const result={basis:'ACTUAL_TRADED_CANDLES',asOfLastReal:null,expectedEnd:h?.expected??null,current:false,usedBars:0,coveredSlots:0,supportedGaps:0,blockedByUnknown:false,sma20:null,sma60:null,sma180:null,rsi14:null,macdHistogram:null,volumeMA20:null,turnoverMA20:null,entryAllowed:false};
 if(!h?.sourceFresh||h.error||!Array.isArray(bars)||!bars.length)return result;
 const good=new Set((h.gaps??[]).filter(g=>g.kind==='NO_TRADE_SUPPORTED'&&exactGap(g,tf)).map(g=>g.time));
 const step=units[tf]*60000,suffix=[];let bad=0;
 for(let i=bars.length-1;i>=0;i--){const b=bars[i];if(!positive(b)||!finite(b.close)||b.close<=0){bad++;break;}
  if(suffix.length){const next=suffix[0];let span=(next.time-b.end)/step;if(!Number.isInteger(span)||span<0||span>2000){bad++;break;}let unresolved=false;for(let t=b.end;t<next.time;t+=step)if(!good.has(t)){unresolved=true;break;}if(unresolved){bad++;break;}}
  suffix.unshift(b);
 }
 const last=suffix.at(-1);if(!last)return result;
 result.asOfLastReal=last.end;result.current=last.end===h.expected;result.usedBars=suffix.length;result.coveredSlots=(last.end-suffix[0].time)/step;result.supportedGaps=result.coveredSlots-suffix.length;result.blockedByUnknown=bad>0;
 const closes=suffix.map(b=>b.close),avg=(s,n)=>s.length>=n?s.slice(-n).reduce((a,b)=>a+b,0)/n:null;
 for(const n of [20,60,180])result['sma'+n]=avg(closes,n);
 result.rsi14=series.rsiSeries(closes,14).at(-1)??null;result.macdHistogram=series.macdHistogram(closes).at(-1)??null;
 result.volumeMA20=avg(suffix.map(b=>b.volume),20);result.turnoverMA20=avg(suffix.map(b=>b.turnover),20);
 return result;
}
export async function auditGaps(root,{rows,sets,slot,api,now=Date.now,limit=24,priority=[],canProbe=()=>true}){
 const imp=p=>import(pathToFileURL(resolve(root,p)).href);
 const {gapClass,summarizePolicy}=await imp('server/gap-policy-v89.mjs'),{gapTape,requestClosed,mergeChecked}=await imp('server/repair-v87.mjs'),{assessFrames}=await imp('server/stability-v81.mjs'),{aggregateExact}=await imp('server/recovery.mjs'),{sharedGapRow}=await imp('server/shared-gap-v110.mjs'),series=await imp('js/engine.mjs');
 const picked=selectTargets(rows,sets,slot,gapClass,limit,priority),map=new Map(rows.map(r=>[r.symbol,r])),summary={policy:'V108_GAP_V1',targetPolicy:'RECENT_STRATEGY_WINDOWS_FIRST',targetLimit:limit,eligibleTargets:picked.selected.length+picked.deferred,deferred:picked.deferred,probed:0,calls:0,directRecovered:0,aggregateRecovered:0,confirmedNoTrade:0,positiveUnresolved:0,unknown:0,skippedBudget:0,errors:0,examples:[],classification:{NO_TRADE_SUPPORTED:0,NO_TRADE_HINT:0,TRADE_PRESENT:0,UNKNOWN:0,MAINTENANCE:0},syntheticBars:0,entryAllowed:false};
 const probe=async(p,args)=>{if(!canProbe())throw Error('GAP_BUDGET_OR_TIME');summary.calls++;return api(p,args);};
 for(const x of picked.selected){
  if(!canProbe()){summary.skippedBudget++;continue;}
  const r=map.get(x.symbol),g=x.g,u=units[x.tf],a=sets[x.symbol],old=a[x.tf];summary.probed++;
  let outcome='UNKNOWN',method=null,tape=null,lower=[],candidate=null;
  try{
   const direct=await requestClosed(probe,r.symbol,u,g.end,8,slot);
   candidate=direct.find(b=>b.time===g.time&&b.end===g.end&&positive(b));if(candidate)method='DIRECT_REAL';
   if(!candidate){
    tape=await gapTape(probe,r.symbol,g,slot,1);
    const lowerUnit=u===240?5:1;
    if(canProbe())lower=await requestClosed(probe,r.symbol,lowerUnit,g.end,u/lowerUnit,slot);
    const part=lower.filter(b=>b.time>=g.time&&b.end<=g.end);
    const agg=part.every(positive)?aggregateExact(part,g.time,u,lowerUnit):null;
    if(agg&&positive(agg)){candidate=agg;method='AGGREGATE_REAL_COMPLETE';}
    else{
     const positiveEvidence=x.classification==='TRADE_PRESENT'||tape?.status==='TRADES_PRESENT'||part.some(b=>b.volume>0||b.turnover>0);
     const proof=positiveEvidence?null:proveNoTrade({g,tape,lower,ticker:r.initialTicker,observedAt:now()});
     if(proof){r.latestGapEvidence??={};r.latestGapEvidence[gapKey(x.tf,g.time)]={tf:x.tf,time:g.time,end:g.end,status:tape.status,crossChecked:true,proof};summary.confirmedNoTrade++;outcome='NO_TRADE_SUPPORTED';method=proof;}
     else if(positiveEvidence){r.latestGapEvidence??={};r.latestGapEvidence[gapKey(x.tf,g.time)]={tf:x.tf,time:g.time,end:g.end,status:'TRADES_PRESENT',lowerPositive:part.some(positive)};summary.positiveUnresolved++;outcome='TRADE_PRESENT_UNRESOLVED';}
     else{summary.unknown++;if(tape?.status==='NO_TRADE_BRACKETED_HINT'||tape?.status==='LAST_TRADE_BEFORE_GAP_HINT'){r.latestGapEvidence??={};r.latestGapEvidence[gapKey(x.tf,g.time)]={tf:x.tf,time:g.time,end:g.end,status:tape.status,crossChecked:false};}}
    }
   }
   if(candidate){
    a[x.tf]=mergeChecked(old,[candidate],u,slot).slice(-200);
    const metadata=Object.fromEntries(r.dataHealth.map(h=>[h.tf,{sourceFresh:h.sourceFresh,error:h.error,recovered:(h.recovered??0)+(h.tf===x.tf?1:0),requests:h.requests,notes:h.notes}]));
    r.dataHealth=Object.values(assessFrames(a,slot,metadata));r.candleEnds=Object.fromEntries(Object.entries(a).filter(([,v])=>v.length).map(([k,v])=>[k,v.at(-1).end]));
    if(method==='DIRECT_REAL')summary.directRecovered++;else summary.aggregateRecovered++;
    outcome='RECOVERED_REAL';
   }
  }catch(e){summary.errors++;summary.unknown++;outcome='PROBE_UNVERIFIED';method=null;}
  if(summary.examples.length<24)summary.examples.push({symbol:r.symbol,tf:x.tf,time:g.time,outcome,method});
 }
 for(const r of rows){
  const a=sets[r.symbol],e=r.latestGapEvidence??{};
  r.gapPolicy=summarizePolicy(r,a,e);
  const classified=sharedGapRow(r,a);r.dataHealth=classified.dataHealth;r.sharedGapEvidenceV110=classified.sharedGapEvidenceV110;
  r.dataStatus=r.dataHealth.every(h=>h.sourceFresh&&!h.error&&h.latest&&!h.gaps.length)?'OK':r.dataHealth.some(h=>h.tf==='15m'&&h.sourceFresh&&h.latest&&!h.error)?'PARTIAL':'INVALID';
  for(const k of Object.keys(summary.classification))summary.classification[k]+=r.gapPolicy.counts[k]??0;
  r.decisionQuality=decisionQuality(r,a,slot);
  r.actualIndicators=Object.fromEntries(Object.keys(units).map(tf=>[tf,actualIndicators(a[tf],r.dataHealth.find(h=>h.tf===tf),tf,series)]));
 }
 return summary;
}
