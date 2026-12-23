// Separate archive completeness from strategy-window readiness. No entry or grade override.
const units={'15m':15,'30m':30,'1h':60,'4h':240};
export const CORE_WINDOWS={PULLBACK:{'15m':25,'1h':65},REBOUND:{'15m':25,'1h':48,'4h':24},MOMENTUM:{'15m':32,'1h':24}};
export const MAX_CORE={'15m':32,'30m':48,'1h':65,'4h':24};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const KST=9*3600000;
const endAt=(t,u)=>Math.floor((t+KST)/(u*60000))*u*60000-KST;
const validBar=(b,step,end)=>b&&['time','end','open','high','low','close','volume','turnover'].every(k=>finite(b[k]))&&b.end===b.time+step&&b.end<=end&&(b.time+KST)%step===0&&b.low>0&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&b.volume>0&&b.turnover>0;
export function floorTurnover(bars,t){
 const start=t-86400000,map=new Map();let sum=0;
 for(const b of bars??[]){if(b?.time<start||b?.end>t)continue;if(!validBar(b,900000,t)||map.has(b.time))return null;map.set(b.time,b);sum+=b.turnover;}
 return finite(sum)?sum:null;
}
function trusted(bars,h,tf,t){
 const step=units[tf]*60000,end=endAt(t,units[tf]),by=new Map(),zero=new Set(),bad=new Set();
 if(!h||h.sourceFresh!==true||h.error||h.expected!==end||!Array.isArray(bars)||h.count!==bars.length)return {step,end,error:true,by,zero,bad};
 for(const b of bars){if(!validBar(b,step,end)||by.has(b.time))return {step,end,error:true,by,zero,bad};by.set(b.time,b);}
 for(const g of h.gaps??[]){if(g.end!==g.time+step||g.large||!Number.isSafeInteger(g.time)||(g.time+KST)%step||g.end>end||by.has(g.time))continue;
   if(g.kind==='NO_TRADE_SUPPORTED'&&!bad.has(g.time))zero.add(g.time);else{bad.add(g.time);zero.delete(g.time);}
 }
 return {step,end,error:false,by,zero,bad};
}
function detail(c,n){
 const {step,end,by,zero,error}=c;let real=0,noTrade=0,unknown=0;
 for(let s=end-n*step;s<end;s+=step){if(!error&&by.has(s))real++;else if(!error&&zero.has(s))noTrade++;else unknown++;}
 return {required:n,real,noTrade,unknown,state:error?'SOURCE_UNVERIFIED':unknown?'CORE_UNKNOWN':noTrade?'NO_TRADE_OBSERVATION_ONLY':'REAL_WINDOW_READY',latestReal:!error&&by.has(end-step)};
}
// Separate aligned time series for research, not OHLCV candles. A confirmed no-trade
// interval gets zero activity and the last real close as a derived mark; unknown
// intervals terminate the series. No price/volume or grade is manufactured.
function timeGrid(c){
 const {step,end,by,zero,error}=c,items=[];let p=null,unknown=0;
 if(error)return {basis:'VERIFIED_TIME_GRID_DIAGNOSTIC',slots:0,real:0,noTrade:0,unknown:200,sma20:null,sma60:null,sma180:null,volumeMA20:null,turnoverMA20:null,entryAllowed:false};
 // Anchor only from a real earlier close; never use later prices to fill gaps.
 for(let s=end-200*step;s<end;s+=step){
   const b=by.get(s);
   if(b){p=b.close;items.push({mark:p,v:b.volume,q:b.turnover,real:true});}
   else if(zero.has(s)&&p!==null){items.push({mark:p,v:0,q:0,real:false});}
   else{p=null;items.length=0;unknown++;}
 }
 const mean=(k,n)=>items.length>=n?items.slice(-n).reduce((a,b)=>a+b[k],0)/n:null;
 return {basis:'VERIFIED_TIME_GRID_DIAGNOSTIC',slots:items.length,real:items.filter(x=>x.real).length,noTrade:items.filter(x=>!x.real).length,unknown,sma20:mean('mark',20),sma60:mean('mark',60),sma180:mean('mark',180),volumeMA20:mean('v',20),turnoverMA20:mean('q',20),entryAllowed:false};
}
export function decisionQuality(row,sets,t){
 const frames={},contexts={};
 for(const tf of Object.keys(units)){const c=trusted(sets[tf]??[],row.dataHealth?.find(h=>h.tf===tf),tf,t);contexts[tf]=c;frames[tf]={...detail(c,MAX_CORE[tf]),grid:timeGrid(c)};}
 const strategies=Object.fromEntries(Object.entries(CORE_WINDOWS).map(([k,req])=>{
 const checks=Object.fromEntries(Object.entries(req).map(([tf,n])=>[tf,detail(contexts[tf],n).state]));const states=Object.values(checks);
 return [k,{state:states.includes('SOURCE_UNVERIFIED')||states.includes('CORE_UNKNOWN')?'CORE_UNVERIFIED':states.includes('NO_TRADE_OBSERVATION_ONLY')?'NO_TRADE_OBSERVATION_ONLY':'REAL_WINDOW_READY',checks}];
 }));
 return {policy:'V108_RECENT_CORE_V1',frames,strategies,turnoverLowerBound:floorTurnover(sets['15m'],t),gradeOverride:false,entryAllowed:false};
}
export function summarizeCore(rows){
 const status={REAL_WINDOW_READY:0,NO_TRADE_OBSERVATION_ONLY:0,CORE_UNVERIFIED:0},byStrategy=Object.fromEntries(Object.keys(CORE_WINDOWS).map(k=>[k,{...status}])),frames={};let anyReady=0;
 for(const r of rows){const q=r.context?.decisionQuality??r.decisionQuality;if(q?.policy!=='V108_RECENT_CORE_V1')throw Error('CORE_QUALITY_NOT_AVAILABLE');if(Object.values(q.strategies).some(x=>x.state==='REAL_WINDOW_READY'))anyReady++;
 for(const [k,v] of Object.entries(q.strategies))byStrategy[k][v.state]++;
 for(const [k,f] of Object.entries(q.frames)){const p=frames[k]??={real:0,noTrade:0,unknown:0};for(const j of ['real','noTrade','unknown'])p[j]+=f[j];}
 }
 return {policy:'V108_RECENT_CORE_V1',scope:rows.length,anyReady,byStrategy,frames,gradeOverride:false,entryAllowed:false};
}
// The released profiles already accept QUALIFIED. Use that existing state only
// inside that strategy's profile evaluation, never change the archived quality
// label, never certify a time window containing missing/synthetic/no-trade bars.
export function profileInput(row,sets,kind,t,quality=null){
 if(row.dataStatus!=='PARTIAL'||row.marketWarning!=='NONE'||row.gapPolicy?.entryExcluded!==false)return row;
 const q=quality??decisionQuality(row,sets,t),checks=q.strategies?.[kind];
 if(checks?.state!=='REAL_WINDOW_READY')return row;
 for(const tf of Object.keys(CORE_WINDOWS[kind])){const h=row.dataHealth?.find(x=>x.tf===tf);if(h?.latest!==true||row.candleEnds?.[tf]!==endAt(t,units[tf]))return row;}
 return {...row,dataStatus:'QUALIFIED',archiveDataStatus:row.dataStatus,qualityQualification:'RECENT_REAL_CORE_ONLY'};
}
