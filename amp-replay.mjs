// AMP-only, causal price/volume RESEARCH. No imports from live scanner and no grading.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {HYPOTHESIS as H} from './momentum-compression-research.mjs';
export const Q=900000, TF={'15m':Q,'30m':2*Q,'1h':4*Q,'4h':16*Q};
const KST=32400000, horizon=96, targetPct=20;
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const pct=(a,b)=>100*(a/b-1);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const safe={grade:null,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,marketWarningStatus:'HISTORICAL_UNVERIFIED',actualTapeStatus:'UNVERIFIED',externalPriceGapStatus:'HISTORICAL_UNVERIFIED'};
function check(a,step,cutoff){
 if(!Array.isArray(a))throw Error('FRAME_REQUIRED');
 for(let i=0;i<a.length;i++){
  const b=a[i];if(!Number.isSafeInteger(b?.time)||b.end!==b.time+step||(b.time+KST)%step||b.end>cutoff||!['open','high','low','close'].every(k=>finite(b[k])&&b[k]>0)||!['volume','turnover'].every(k=>finite(b[k])&&b[k]>=0)||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close)||i&&b.time<a[i-1].end)throw Error('INVALID_OR_FUTURE_BAR');
 }
}
function window(a,cut,step,n){
 if(!a)return null;
 let j=a.length;while(j&&a[j-1].end>cut)j--;
 const x=a.slice(Math.max(0,j-n),j);
 if(x.length!==n||x.at(-1).end!==Math.floor((cut+KST)/step)*step-KST||x.some((b,i)=>b.volume<=0||b.turnover<=0||i&&b.time!==x[i-1].end))return null;
 return x;
}
function comp(a){
 const close=a.at(-1).close,tail=a.slice(-20).map(b=>b.close),m=mean(tail),ma60=mean(a.slice(-60).map(b=>b.close));
 const atr=mean(a.slice(-14).map((b,i)=>{const prev=a[a.length-15+i].close;return Math.max(b.high-b.low,Math.abs(b.high-prev),Math.abs(b.low-prev));}));
 const aPct=100*atr/close,bPct=400*Math.sqrt(mean(tail.map(v=>(v-m)**2)))/m,mPct=100*Math.abs(m-ma60)/close;
 return {atrPct:aPct,bbPct:bPct,maSpreadPct:mPct,compressed:aPct<=H.atrPct&&bPct<=H.bbPct&&mPct<=H.maSpreadPct};
}
export function inspectAt(frames,t){
 if(!Number.isSafeInteger(t)||t%Q)throw Error('CUTOFF');
 const a=window(frames['15m'],t-Q,Q,60),h=window(frames['1h'],t-Q,4*Q,60),q=window(frames['4h'],t-Q,16*Q,60),m=window(frames['15m'],t,Q,1);
 if(!a||!h||!q||!m)return {asOf:t,status:'DATA_UNVERIFIED',...safe};
 const z=m[0],prior=a.at(-1),c15=comp(a),c1h=comp(h),c4h=comp(q),thirty=window(frames['30m'],t-Q,2*Q,60);
 const compressed=c15.compressed&&c1h.compressed,resistance=Math.max(...a.slice(-20).map(x=>x.high));
 const historical=a.slice(-20),volumeRatio=z.volume/mean(historical.map(x=>x.volume)),turnoverRatio=z.turnover/mean(historical.map(x=>x.turnover)),activity=volumeRatio>=H.activityRatio&&turnoverRatio>=H.activityRatio;
 const leadingVolumeRatio=mean(a.slice(-3).map(x=>x.volume))/mean(a.slice(-23,-3).map(x=>x.volume)),leadingTurnoverRatio=mean(a.slice(-3).map(x=>x.turnover))/mean(a.slice(-23,-3).map(x=>x.turnover));
 const leadingActivity=leadingVolumeRatio>=H.activityRatio&&leadingTurnoverRatio>=H.activityRatio;
 const breakout=z.close>resistance&&z.close>z.open,ret=pct(z.close,prior.close),extension=pct(z.close,resistance),wickRejected=z.high>resistance&&z.close<=resistance;
 const old16=a.slice(-16).map(x=>x.close).sort((x,y)=>x-y),surgeReference=(old16[7]+old16[8])/2,retFromBase=pct(z.close,surgeReference);
 const status=!compressed?'NO_COMPRESSION':breakout&&(ret>H.extensionPct||extension>H.extensionPct)?'EXTENDED_NOT_EARLY':breakout&&activity?'BREAKOUT_RESEARCH':breakout?'BREAKOUT_ACTIVITY_UNVERIFIED':wickRejected?'WICK_REJECTED_RESEARCH':'COMPRESSION_WATCH';
 return {asOf:t,status,close:z.close,high:z.high,compressed,metrics:{'15m':c15,'1h':c1h,'4h':c4h,'30m':thirty?comp(thirty):null},contextWide:Math.max(...q.map(b=>b.high))/Math.min(...q.map(b=>b.low))>=H.wideRangeRatio,fourHourAboveMA20:q.at(-1).close>=mean(q.slice(-20).map(b=>b.close)),resistance,breakout,wickRejected,returnPct:ret,extensionPct:extension,volumeRatio,turnoverRatio,activity,leadingVolumeRatio,leadingTurnoverRatio,leadingActivity,retFromBase,surgeLabel:retFromBase>=targetPct,...safe};
}
function episodeOutcomes(episodes,frames,cutoff){
 const bars=frames['15m'],byEnd=new Map(bars.map(b=>[b.end,b]));
 return episodes.map(e=>{
  const end=e.firstAt+horizon*Q;if(end>cutoff)return {...e,outcome:'HORIZON_PENDING'};
  let peak=0,trough=0;for(let t=e.firstAt+Q;t<=end;t+=Q){const b=byEnd.get(t);if(!b||b.volume<=0||b.turnover<=0)return {...e,outcome:'HORIZON_UNVERIFIED'};peak=Math.max(peak,pct(b.close,e.reference));trough=Math.min(trough,pct(b.low,e.reference));}
  return {...e,outcome:peak>=targetPct?'TARGET_CLOSE_REACHED':'TARGET_CLOSE_NOT_REACHED',maxCloseRisePct:peak,maxLowDrawdownPct:trough};
 });
}
// Verify unmodified raw API response hashes and that normalized frames exactly
// reflect those response rows in the captured interval. This is local integrity,
// not a cryptographic signature from the exchange.
function verifyRaw(input){
 if(!Array.isArray(input.raw)||!input.raw.length||input.raw.length>24||!input.captureFrom)throw Error('RAW_PROOF_REQUIRED');
 const sets=Object.fromEntries(Object.keys(TF).map(tf=>[tf,new Map()]));
 for(const r of input.raw){
  const tf=r.timeframe,step=TF[tf];if(!step||typeof r.body!=='string'||createHash('sha256').update(r.body).digest('hex')!==r.sha256)throw Error('RAW_DIGEST');
  const rows=JSON.parse(r.body);if(!Array.isArray(rows)||!rows.length||rows.length>200)throw Error('RAW_RESPONSE');
  for(const x of rows){
   const t=Date.parse(x.candle_date_time_utc+'Z'),kt=Date.parse(x.candle_date_time_kst+'+09:00');
   if(x.market!=='KRW-AMP'||x.unit!==step/60000||!Number.isSafeInteger(t)||t!==kt||t+step>input.cutoff)throw Error('RAW_IDENTITY');
   if(t<input.captureFrom[tf])continue;
   const b={time:t,end:t+step,open:x.opening_price,high:x.high_price,low:x.low_price,close:x.trade_price,volume:x.candle_acc_trade_volume,turnover:x.candle_acc_trade_price};
   const old=sets[tf].get(t);if(old&&JSON.stringify(old)!==JSON.stringify(b))throw Error('RAW_CONFLICT');sets[tf].set(t,b);
  }
 }
 for(const tf of Object.keys(TF)){
  if(!Number.isSafeInteger(input.captureFrom[tf])||JSON.stringify([...sets[tf].values()].sort((a,b)=>a.time-b.time))!==JSON.stringify(input.frames[tf]))throw Error('RAW_NORMALIZED_MISMATCH');
 }
}
export function replay(input,start,end){
 if(input?.symbol!=='KRW-AMP'||!['SYNTHETIC','BITHUMB_PUBLIC_CANDLES','USER_PROVIDED_OHLCV'].includes(input.source)||!Number.isSafeInteger(input.cutoff)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start%Q||end%Q||start>end||end>input.cutoff||end-start>14*86400000)throw Error('AMP_SCOPE_OR_CUTOFF');
 if(input.source==='BITHUMB_PUBLIC_CANDLES')verifyRaw(input);
 const f=input.frames;for(const [tf,step] of Object.entries(TF)){if(tf==='30m'&&!f?.[tf])continue;check(f?.[tf],step,input.cutoff);}
 const rows=[],episodes=[];let active=null,persist=0,firstSurge=null;
 for(let t=start;t<=end;t+=Q){
  const x=inspectAt(f,t);
  if(x.status==='DATA_UNVERIFIED'){active=null;persist=0;rows.push(x);continue;}
  if(x.surgeLabel&&firstSurge===null)firstSurge={asOf:t,close:x.close,retFromBase:x.retFromBase};
  if(x.status==='COMPRESSION_WATCH'){
   if(!active){active={firstAt:t,reference:x.close,confirmedWatchAt:null,firstBreakout:null,closedAt:null};episodes.push(active);}
   persist++;if(persist===4)active.confirmedWatchAt=t;
  }else{
   if(active&&x.breakout&&x.compressed&&!active.firstBreakout)active.firstBreakout={asOf:t,status:x.status,close:x.close,priorWatchBars:persist,leadingActivity:x.leadingActivity,activity:x.activity};
   if(active)active.closedAt=t;active=null;persist=0;
  }
  rows.push({...x,watchBars:persist,watchFirstAt:active?.firstAt??null,sustainedWatch:!!active?.confirmedWatchAt});
 }
 // Future data is only used here, after the causal prediction loop, for outcome
 // labels. Limit labeling to the input's explicit captured endpoint.
 const outcomes=episodeOutcomes(episodes,f,input.cutoff);
 const counts=Object.fromEntries([...new Set(rows.map(x=>x.status))].map(s=>[s,rows.filter(x=>x.status===s).length]));
 const firstWatch=outcomes[0]?.firstAt??null,firstSustained=outcomes.find(e=>e.confirmedWatchAt!==null)?.confirmedWatchAt??null,firstBreakout=outcomes.find(e=>e.firstBreakout)?.firstBreakout??null;
 const linked=firstSurge?outcomes.filter(e=>e.firstAt<=firstSurge.asOf&&firstSurge.asOf-e.firstAt<=horizon*Q&&(e.closedAt===null||e.closedAt>=firstSurge.asOf||e.firstBreakout&&e.firstBreakout.asOf<=firstSurge.asOf)).at(-1)??null:null;
 const qualified=outcomes.filter(e=>e.outcome==='TARGET_CLOSE_REACHED'||e.outcome==='TARGET_CLOSE_NOT_REACHED');
 return {symbol:'KRW-AMP',mode:'CAUSAL_PRICE_RESEARCH_ONLY',source:input.source,dataCutoff:input.cutoff,start,end,hypothesis:{...H,persistenceBars:4,futureLabelHorizonBars:horizon,futureLabelTargetPct:targetPct},firstWatch,firstSustained,firstBreakout,firstSurge,linkedWatchFirstAt:linked?.firstAt??null,retrospectiveLeadMinutes:linked&&firstSurge?(firstSurge.asOf-linked.firstAt)/60000:null,counts,episodeCounts:{total:outcomes.length,fullyLabeled:qualified.length,targetReached:qualified.filter(x=>x.outcome==='TARGET_CLOSE_REACHED').length,targetNotReached:qualified.filter(x=>x.outcome==='TARGET_CLOSE_NOT_REACHED').length,unresolved:outcomes.length-qualified.length},episodes:outcomes,rows,...safe,productionChanged:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [input,from,to,out]=process.argv.slice(2);if(!input||!from||!to||!out)throw Error('usage: node amp-replay.mjs input.json FROM_ISO TO_ISO report.json');
 const result=replay(JSON.parse(await readFile(input,'utf8')),Date.parse(from),Date.parse(to));await writeFile(out,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({symbol:result.symbol,source:result.source,firstWatch:result.firstWatch,firstBreakout:result.firstBreakout,firstSurge:result.firstSurge,episodeCounts:result.episodeCounts,productionChanged:false}));
}
