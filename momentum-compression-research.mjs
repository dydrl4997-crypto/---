// Research-only V108 companion. Does not assign grades, modify strategies, make
// API calls, persist data, trigger orders/alerts, or change selection/scheduling.
export const HYPOTHESIS=Object.freeze({version:'AMP_COMPRESSION_H1',atrPct:2,bbPct:6,maSpreadPct:3,activityRatio:1.5,extensionPct:8,wideRangeRatio:1.5});
const TF={'15m':900000,'1h':3600000,'4h':14400000};
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const barOK=(b,step)=>b&&Number.isSafeInteger(b.time)&&b.end===b.time+step&&['open','high','low','close','volume','turnover'].every(k=>finite(b[k])&&b[k]>0)&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close);
const unverified=(symbol,asOf,reason)=>({symbol,asOf,policy:HYPOTHESIS.version,status:'DATA_UNVERIFIED',reason,grade:null,entryAllowed:false,ordersEnabled:false,alertsEnabled:false});
function recent(bars,cut,step,n){
 const a=bars.filter(b=>Number.isSafeInteger(b?.end)&&b.end<=cut).slice(-n);
 if(a.length!==n||cut-a.at(-1).end>=step||!a.every((b,i)=>barOK(b,step)&&(i===0||b.time===a[i-1].end)))return null;
 return a;
}
function compression(a){
 const c=a.at(-1).close,tail=a.slice(-20),cl=tail.map(b=>b.close),ma20=mean(cl),ma60=mean(a.slice(-60).map(b=>b.close));
 const atr=mean(a.slice(-14).map((b,i)=>{const p=a[a.length-15+i].close;return Math.max(b.high-b.low,Math.abs(b.high-p),Math.abs(b.low-p));}));
 const sd=Math.sqrt(mean(cl.map(x=>(x-ma20)**2))),atrPct=100*atr/c,bbPct=400*sd/ma20,maSpreadPct=100*Math.abs(ma20-ma60)/c;
 // The three related indicators are one compression evidence family.
 return {atrPct,bbPct,maSpreadPct,compressed:atrPct<=HYPOTHESIS.atrPct&&bbPct<=HYPOTHESIS.bbPct&&maSpreadPct<=HYPOTHESIS.maSpreadPct};
}
export function inspectCompression(row,frames,asOf){
 const symbol=row?.symbol;
 if(!/^KRW-[A-Z0-9]+$/.test(symbol??'')||!Number.isSafeInteger(asOf)||asOf%TF['15m']||!frames)return unverified(symbol,asOf,'INPUT');
 if(row.marketWarning!=='NONE')return {...unverified(symbol,asOf,'MARKET_WARNING_OR_UNKNOWN'),status:'RISK_BLOCKED'};
 if(row.priceGapRisk===true)return {...unverified(symbol,asOf,'DOMESTIC_FOREIGN_GAP_RISK'),status:'RISK_BLOCKED'};
 if(!['OK','PARTIAL'].includes(row.dataStatus))return unverified(symbol,asOf,'SOURCE_HEALTH');
 const pres={},curr={};
 for(const [tf,step] of Object.entries(TF)){
  const h=row.dataHealth?.find(x=>x.tf===tf),a=frames[tf];
  if(!Array.isArray(a)||h?.sourceFresh!==true||h.latest!==true||h.error||!Number.isSafeInteger(row.candleEnds?.[tf])||row.candleEnds[tf]>asOf||asOf-row.candleEnds[tf]>=step)return unverified(symbol,asOf,'STALE_OR_UNVERIFIED_'+tf);
  if(a.some(b=>!barOK(b,step)||b.end>asOf)||a.some((b,i)=>i>0&&b.time<a[i-1].end))return unverified(symbol,asOf,'FUTURE_DUPLICATE_OR_INVALID_'+tf);
  curr[tf]=recent(a,asOf,step,60);pres[tf]=recent(a,asOf-TF['15m'],step,60);
  if(!curr[tf]||!pres[tf]||curr[tf].at(-1).end!==row.candleEnds[tf])return unverified(symbol,asOf,'INSUFFICIENT_CONTIGUOUS_'+tf);
 }
 const metrics=Object.fromEntries(Object.entries(pres).map(([tf,a])=>[tf,compression(a)])),now15=curr['15m'].at(-1),old15=pres['15m'].slice(-20);
 const resistance=Math.max(...old15.map(b=>b.high)),returnPct=100*(now15.close/pres['15m'].at(-1).close-1);
 const volumeRatio=now15.volume/mean(old15.map(b=>b.volume)),turnoverRatio=now15.turnover/mean(old15.map(b=>b.turnover)),activity=volumeRatio>=HYPOTHESIS.activityRatio&&turnoverRatio>=HYPOTHESIS.activityRatio;
 const breakout=now15.close>resistance,contextWide=Math.max(...pres['4h'].map(b=>b.high))/Math.min(...pres['4h'].map(b=>b.low))>=HYPOTHESIS.wideRangeRatio;
 const compressed=metrics['1h'].compressed&&metrics['15m'].compressed;
 const freshTurnover=row.initialTicker?.status==='FRESH'&&finite(row.turnover24h)?row.turnover24h:null;
 let status=!compressed?'NO_COMPRESSION':breakout&&returnPct>HYPOTHESIS.extensionPct?'EXTENDED_NOT_EARLY':breakout&&activity?'BREAKOUT_RESEARCH':breakout?'BREAKOUT_ACTIVITY_UNVERIFIED':'COMPRESSION_WATCH';
 return {symbol,asOf,policy:HYPOTHESIS.version,status,context:contextWide?'PRIOR_WIDE_RANGE_CONTEXT':'NO_WIDE_RANGE_IN_WINDOW',metrics,compressionFamily:compressed,activityFamily:activity,breakout,resistance,returnPct,volumeRatio,turnoverRatio,turnoverStatus:freshTurnover===null?'UNVERIFIED':freshTurnover<3e8?'BELOW_ENTRY_THRESHOLD':'AT_OR_ABOVE_ENTRY_THRESHOLD',externalPriceGapStatus:row.priceGapRisk===false?'CHECKED_NO_RISK':'NOT_VERIFIED',grade:null,entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
}
// Existing collectCurrent interface; read-only and no API calls. Only collected
// symbols can be evaluated, not the absent markets in a 60-symbol run.
export function researchBatch(source,archive){
 if(!Number.isSafeInteger(source?.analysisAsOf)||!Array.isArray(source.results)||source.total!==source.results.length||new Set(source.results.map(r=>r.symbol)).size!==source.results.length||archive?.dataRevision!==source.dataRevision||archive?.schema!==1)throw Error('RESEARCH_SCOPE_OR_IDENTITY');
 return {asOf:source.analysisAsOf,scope:source.total,gradeChanges:0,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,rows:source.results.map(r=>inspectCompression(r,archive.markets?.[r.symbol],source.analysisAsOf))};
}
