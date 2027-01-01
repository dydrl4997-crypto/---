// Read-only pattern diagnostics. Thresholds are research hypotheses, not approved trading rules.
const KST=9*3600000, Q=900000;
export const BOTTOM_HYPOTHESES=Object.freeze({lookback:48,minBars:25,pivotSide:2,minSeparation:4,maxAge:12,lowTolerancePct:2,lowToleranceATR:.75,peakHeightATR:.8,breakBufferATR:.25,reboundATR:.5,activityRatio:1.2,extensionATR:2.5});
const H=BOTTOM_HYPOTHESES, num=x=>typeof x==='number'&&Number.isFinite(x), pos=x=>num(x)&&x>0;
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const endAt=(t,u)=>Math.floor((t+KST)/u)*u-KST;
function windowOf(bars,health,tf,t){
 const u=tf==='15m'?Q:tf==='1h'?4*Q:null,e=endAt(t,u);
 if(!u||!Number.isSafeInteger(t)||!Array.isArray(bars)||!health||health.sourceFresh!==true||health.latest!==true||health.error||health.expected!==e||health.count!==bars.length)return null;
 if(!bars.every((b,i)=>Number.isSafeInteger(b.time)&&b.end===b.time+u&&b.end<=e&&(b.time+KST)%u===0&&(!i||b.time>=bars[i-1].end)&&['open','high','low','close','volume','turnover'].every(k=>pos(b[k]))&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)))return null;
 const a=bars.slice(-H.lookback);
 if(a.length<H.minBars||a.at(-1).end!==e||a.some((b,i)=>i&&b.time!==a[i-1].end))return null;
 return a;
}
function activity(a){
 const z=a.at(-1),prev=a.slice(-21,-1);
 const volumeRatio=z.volume/mean(prev.map(x=>x.volume)),turnoverRatio=z.turnover/mean(prev.map(x=>x.turnover));
 return {volumeRatio,turnoverRatio,recovered:volumeRatio>=H.activityRatio&&turnoverRatio>=H.activityRatio,baselineBars:20};
}
function atrOf(a){
 return mean(a.slice(-15,-1).map((b,i)=>{const p=a[a.length-16+i].close;return Math.max(b.high-b.low,Math.abs(b.high-p),Math.abs(b.low-p));}));
}
const no=(tf,state,reason)=>({tf,state,reason,pattern:null});
function evaluate(a,p,atr,act){
 const z=a.at(-1),prev=a.at(-2),threshold=p.support-H.breakBufferATR*atr;
 if(a.some(b=>b.time>p.lastPivotTime&&b.close<threshold))return 'STRUCTURE_BROKEN';
 if(z.close>p.neckline+H.extensionATR*atr)return 'EXTENSION_RECHECK';
 if(p.confirmedAt>z.time)return 'BOTTOM_WATCH'; // geometry not established before this candle began
 const bullish=z.close>z.open&&z.close>prev.close;
 if(prev.close<=p.neckline&&z.close>p.neckline&&bullish)return act.recovered?'NECKLINE_VOLUME_CONFIRMED':'NECKLINE_VOLUME_WAIT';
 if(z.close>p.neckline)return 'ABOVE_NECKLINE_RECHECK';
 if(bullish&&z.close>=p.support+H.reboundATR*atr)return act.recovered?'REBOUND_VOLUME_CONFIRMED':'REBOUND_VOLUME_WAIT';
 return 'BOTTOM_WATCH';
}
export function inspectBottomFrame(bars,health,tf,t){
 const a=windowOf(bars,health,tf,t);
 if(!a)return no(tf,'UNVERIFIED','CLOSED_REAL_WINDOW_REQUIRED');
 const atr=atrOf(a),act=activity(a);
 if(!pos(atr))return no(tf,'UNVERIFIED','ATR_UNAVAILABLE');
 const pivots=[];
 for(let i=H.pivotSide;i<a.length-H.pivotSide;i++){
  const low=a[i].low;
  // Strict local minimum: no repeated equal-price samples counted as separate pivots.
  if(a.slice(i-H.pivotSide,i+H.pivotSide+1).every((b,j)=>j===H.pivotSide||b.low>low))pivots.push(i);
 }
 for(const n of [3,2]){
  const ids=pivots.slice(-n);
  if(ids.length!==n||a.length-1-ids.at(-1)>H.maxAge||ids.some((v,i)=>i&&v-ids[i-1]<H.minSeparation))continue;
  const lows=ids.map(i=>a[i].low),support=Math.min(...lows),max=Math.max(...lows),tol=Math.min(mean(lows)*H.lowTolerancePct/100,H.lowToleranceATR*atr);
  if(max-support>tol)continue;
  const peaks=ids.slice(1).map((id,i)=>Math.max(...a.slice(ids[i]+1,id).map(b=>b.high)));
  if(peaks.some((peak,i)=>peak-Math.max(lows[i],lows[i+1])<H.peakHeightATR*atr))continue;
  const last=ids.at(-1),p={kind:n===3?'TRIPLE_BOTTOM':'DOUBLE_BOTTOM',pivotTimes:ids.map(i=>a[i].time),pivotLows:lows,lastPivotTime:a[last].time,confirmedAt:a[last+H.pivotSide].end,support,neckline:Math.max(...peaks),tolerance:tol,pivotVolumeLastToFirst:a[last].volume/a[ids[0]].volume};
  return {tf,state:evaluate(a,p,atr,act),pattern:p,atr,activity:act,asOf:t};
 }
 return {...no(tf,'NO_PATTERN','NO_RECENT_CONFIRMED_W_OR_TRIPLE'),atr,activity:act,asOf:t};
}
export function reviewBottoms({frames,source,quality,asOf}){
 const window=tf=>windowOf(frames[tf],source.dataHealth?.find(x=>x.tf===tf),tf,asOf);
 const hour=inspectBottomFrame(frames['1h'],source.dataHealth?.find(x=>x.tf==='1h'),'1h',asOf);
 const fifteen=inspectBottomFrame(frames['15m'],source.dataHealth?.find(x=>x.tf==='15m'),'15m',asOf);
 // Cross-frame confirmation uses only a neckline already known before the 15m candle.
 const a=window('15m'),p=hour.pattern;
 const cross=a&&p&&p.confirmedAt<=a.at(-1).time?{state:evaluate(a,p,atrOf(a),activity(a)),knownBefore15m:true}:null;
 const ready=quality.strategies?.PULLBACK?.state==='REAL_WINDOW_READY'&&quality.frames?.['4h']?.state==='REAL_WINDOW_READY'&&quality.frames?.['1h']?.state==='REAL_WINDOW_READY';
 return {hour,fifteen,hourPattern15m:cross,qualityReady:ready,scopeReady:source.marketWarning==='NONE'&&['OK','PARTIAL','QUALIFIED'].includes(source.dataStatus)&&pos(source.turnover24h)&&source.turnover24h>=300000000&&source.initialTicker?.status==='FRESH',sharedComputations:1,evidenceFamilies:['PRICE_STRUCTURE','TRADE_ACTIVITY'],grade:null,entryAllowed:false};
}
export function routeBottomReview(k,shared,branch,source,latest15){
 const {hour,fifteen,hourPattern15m:cross}=shared,f=branch?.facts??{};
 const out=(state,reason)=>({state,reason,patternReference:hour.pattern?'1h':fifteen.pattern?'15m':null,grade:null,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,scoreBonus:0});
 if(!shared.qualityReady||hour.state==='UNVERIFIED'||fifteen.state==='UNVERIFIED')return out('UNVERIFIED','CORE_OR_PATTERN_WINDOW_UNVERIFIED');
 if(!shared.scopeReady)return out('OBSERVATION_ONLY','MARKET_WARNING_LIQUIDITY_OR_TICKER');
 if(f.trendSupport!==true)return out('CONTEXT_RECHECK','ONE_HOUR_TREND_SUPPORT_REQUIRED');
 if(k==='SURGE_PULLBACK'){
  const s=source.specialResearch?.surge,d=source.specialResearch?.currentDay7;
  if(f.verifiedSurge!==true||d?.verified!==true||d.qualified!==true||s?.discovered!==true||s.chasing!==false||!pos(s.low)||!pos(latest15?.close)||latest15.close<s.low)return out('CONTEXT_RECHECK','VERIFIED_PRIOR_SURGE_AND_SUPPORT_REQUIRED');
 }
 if([hour.state,cross?.state,fifteen.state].includes('STRUCTURE_BROKEN'))return out('STRUCTURE_RECHECK','BOTTOM_SUPPORT_BROKEN');
 if([hour.state,cross?.state,fifteen.state].includes('EXTENSION_RECHECK'))return out('OBSERVATION_ONLY','EXTENSION_RECHECK');
 // Prefer 1h geometry when available; 15m geometry alone stays auxiliary to the 1h trend.
 const local=hour.pattern?(cross?.state??hour.state):fifteen.state;
 if(['NECKLINE_VOLUME_CONFIRMED','REBOUND_VOLUME_CONFIRMED'].includes(local))return out('PATTERN_VOLUME_RESEARCH',local);
 if(['NECKLINE_VOLUME_WAIT','REBOUND_VOLUME_WAIT'].includes(local))return out('VOLUME_WAIT',local);
 if(hour.pattern||fifteen.pattern)return out('BOTTOM_OBSERVATION',local);
 return out('NO_PATTERN','NO_CONFIRMED_BOTTOM_PATTERN');
}
