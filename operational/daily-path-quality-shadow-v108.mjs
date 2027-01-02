// Diagnostic only: existing daily +7% gate, grades, core entry gates unchanged.
const Q=900000,DAY=86400000,KST=32400000;
const SAFE={entryAllowed:false,gradeOverride:false,ordersEnabled:false,alertsEnabled:false};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const valid=(b,t)=>b&&Number.isSafeInteger(b.time)&&b.time%Q===0&&b.end===b.time+Q&&b.end<=t&&['open','high','low','close','volume','turnover'].every(k=>finite(b[k])&&b[k]>0)&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close);
export function dailyPathQuality(source,bars,t){
 const mid=Math.floor((t+KST)/DAY)*DAY-KST,slots=(t-mid)/Q,h=source?.dataHealth?.find(x=>x.tf==='15m');
 const base={policy:'DARK_DAILY_PATH_QUALITY_SHADOW_V1',asOf:t,midnight:mid,expected:slots,existingDayVerified:source?.specialResearch?.currentDay7?.verified===true,...SAFE};
 const fail=reason=>({...base,state:'SOURCE_UNVERIFIED',reason,real:0,noTrade:0,unknown:Number.isSafeInteger(slots)?slots:null,conflicts:0,observedPeakPct:null});
 if(!Number.isSafeInteger(t)||t%Q!==0||!Array.isArray(bars)||h?.sourceFresh!==true||h.error||h.expected!==t||h.count!==bars.length||typeof h.latest!=='boolean')return fail('SOURCE_HEALTH_IDENTITY');
 const m=new Map();
 for(const b of bars){if(!valid(b,t)||m.has(b.time))return fail('BAR_INVALID_OR_DUPLICATE');m.set(b.time,b);}
 if(h.latest!==m.has(t-Q))return fail('LATEST_IDENTITY');
 const gap=new Map(),conflicted=new Set();
 for(const g of h.gaps??[]){
  if(!Number.isSafeInteger(g.time)||g.time%Q||!Number.isSafeInteger(g.end)||g.end%Q||g.end<=g.time)return fail('GAP_RANGE_INVALID');
  if(g.end>t)return fail('GAP_CUTOFF_INVALID');
  const supported=g.end===g.time+Q&&!g.large&&g.kind==='NO_TRADE_SUPPORTED';
  for(let s=Math.max(mid,g.time);s<g.end;s+=Q){
   if(gap.has(s)||m.has(s))conflicted.add(s);
   gap.set(s,supported?'NO_TRADE_SUPPORTED':'UNRESOLVED');
  }
 }
 let real=0,noTrade=0,unknown=0,conflicts=0,first=null,high=null;
 for(let s=mid;s<t;s+=Q){
  if(conflicted.has(s)){unknown++;conflicts++;}
  else if(m.has(s)){const b=m.get(s);real++;if(first===null)first=b.open;high=high===null?b.high:Math.max(high,b.high);}
  else if(gap.get(s)==='NO_TRADE_SUPPORTED')noTrade++;
  else unknown++;
 }
 let state,reason;
 if(conflicts){state='DAY_UNKNOWN_GAP';reason='CONFLICTING_BAR_OR_GAP_EVIDENCE';}
 else if(unknown){state='DAY_UNKNOWN_GAP';reason='UNRESOLVED_DAY_SLOTS';}
 else if(!real){state='NO_DAY_REAL';reason='NO_REAL_TRADE_OBSERVED_TODAY';}
 else if(noTrade){state='NO_TRADE_OBSERVATION_ONLY';reason='SUPPORTED_NO_TRADE_IS_NOT_REAL_CANDLE';}
 else{state='REAL_DAY_PATH';reason='ALL_DAY_SLOTS_REAL';}
 return {...base,state,reason,real,noTrade,unknown,conflicts,observedPeakPct:!unknown&&real?(high/first-1)*100:null};
}
