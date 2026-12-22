// Exchange daily boundaries are derived from real UTC candle starts. No
// assumption that "previous close (UTC 0)" documentation defines bar start.
const DAY=86400000,KST=32400000;
const number=v=>typeof v==='number'&&Number.isFinite(v);
const utc=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}$/.test(s)?Date.parse(s.replace(' ','T')+'Z'):NaN;
const kst=s=>typeof s==='string'?utc(s)-KST:NaN;
const offset=t=>((t%DAY)+DAY)%DAY;
export function inspectDaily(rows,market,cutoff){
 if(!Number.isSafeInteger(cutoff)||!Array.isArray(rows)||rows.length<2||rows.length>200)throw Error('DAILY_SCOPE_UNVERIFIED');
 const bars=rows.map(r=>{
  const time=utc(r.candle_date_time_utc);
  const [open,high,low,close,volume,turnover]=['opening_price','high_price','low_price','trade_price','candle_acc_trade_volume','candle_acc_trade_price'].map(k=>r[k]);
  if(r.market!==market||!Number.isSafeInteger(time)||kst(r.candle_date_time_kst)!==time||time>=cutoff||![open,high,low,close,volume,turnover].every(number)||low<=0||low>Math.min(open,close)||high<Math.max(open,close)||volume<0||turnover<0)throw Error('DAILY_FIELD_OR_CUTOFF');
  return {time,end:time+DAY,open,high,low,close,volume,turnover};
 }).sort((a,b)=>a.time-b.time);
 const grid=offset(bars[0].time);
 if(new Set(bars.map(b=>b.time)).size!==bars.length||bars.some(b=>offset(b.time)!==grid))throw Error('DAILY_GRID_UNVERIFIED');
 const expectedClosedEnd=Math.floor((cutoff-grid)/DAY)*DAY+grid;
 const closed=bars.filter(b=>b.end<=cutoff),provisional=bars.filter(b=>b.end>cutoff);
 if(!closed.length||provisional.length>1)throw Error('DAILY_CLOSED_UNVERIFIED');
 const latestClosedEnd=closed.at(-1).end;
 return {market,cutoff,gridOffsetUtcMs:grid,expectedClosedEnd,latestClosedEnd,closed,provisional,latestVerified:latestClosedEnd===expectedClosedEnd};
}
export function canReuseDaily(record,cutoff){
 if(!record||record.latestVerified!==true||!Number.isSafeInteger(record.cutoff)||record.cutoff>=cutoff||!Number.isSafeInteger(record.gridOffsetUtcMs)||record.gridOffsetUtcMs<0||record.gridOffsetUtcMs>=DAY||!Array.isArray(record.closed)||!record.closed.length||record.closed.at(-1).end!==record.latestClosedEnd||record.closed.some(b=>b.end>record.cutoff)||cutoff-record.cutoff>=DAY)return false;
 const end=Math.floor((cutoff-record.gridOffsetUtcMs)/DAY)*DAY+record.gridOffsetUtcMs;
 return end===record.latestClosedEnd;
}
