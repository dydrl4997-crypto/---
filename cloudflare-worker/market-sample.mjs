// Read-only, bounded pilot. No orders, timers, persistence, or scanner signals.
export const MARKETS = ['KRW-BTC','KRW-ETH','KRW-SOL'];
const units = [15,30,60,240];
const positive = n => Number.isFinite(n) && n>0;
const epoch = x => typeof x==='number' || (typeof x==='string' && /^\d{13}$/.test(x)) ? Number(x) : NaN;
const utc = x => {
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(x)) return NaN;
 const t=Date.parse(x+'Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===x?t:NaN;
};
const fail = (reason, extra={}) => ({status:'unavailable', reason, ...extra});
export async function collectSample(market,fetcher=fetch,now=Date.now()){
 if(!MARKETS.includes(market)) return {status:'invalid_market',scanner_ready:false};
 let requests=0, limited=false;
 const get=async(path,max)=>{
  if(limited) return fail('SKIPPED_AFTER_HTTP_429');
  requests++;
  let r;
  try{r=await fetcher('https://api.bithumb.com/v1/'+path,{headers:{accept:'application/json','cache-control':'no-cache'},redirect:'manual',signal:AbortSignal.timeout(5000)});}
  catch(e){return fail(e?.name==='TimeoutError'||e?.name==='AbortError'?'FETCH_TIMEOUT':'FETCH_ERROR');}
  if(r.status===429) limited=true;
  if(r.status>=300&&r.status<400)return fail('UPSTREAM_REDIRECT',{http_status:r.status});
  if(!r.ok)return fail('HTTP_'+r.status,{http_status:r.status});
  let rows, recovered_ids=0;
  try{
   // A JSON int64 can exceed JavaScript's exact integer range. Preserve its original token.
   rows=JSON.parse(await r.text(),(key,value,context)=>{
    if(key==='sequential_id'&&typeof value==='number'&&!Number.isSafeInteger(value)&&typeof context?.source==='string'&&/^\d+$/.test(context.source)){
     recovered_ids++;return context.source;
    }
    return value;
   });
  }catch{return fail('INVALID_JSON',{http_status:r.status});}
  if(!Array.isArray(rows)||!rows.length||rows.length>max)return fail('EMPTY_OR_INVALID_COUNT',{http_status:r.status,received:Array.isArray(rows)?rows.length:null});
  return {status:'ok',http_status:r.status,rows,recovered_ids};
 };
 const candles={};
 for(const unit of units){
  const r=await get('candles/minutes/'+unit+'?market='+market+'&count=21',21);
  if(r.status!=='ok'){candles[unit]=r;continue;}
  const span=unit*60000;
  const times=r.rows.map(x=>utc(x?.candle_date_time_utc));
  const valid=r.rows.every((x,i)=>x&&x.market===market&&x.unit===unit&&Number.isFinite(times[i])&&times[i]<=now+60000&&[x.opening_price,x.high_price,x.low_price,x.trade_price].every(positive)&&x.high_price>=Math.max(x.opening_price,x.trade_price,x.low_price)&&x.low_price<=Math.min(x.opening_price,x.trade_price)&&Number.isFinite(x.candle_acc_trade_volume)&&x.candle_acc_trade_volume>=0);
  if(!valid){candles[unit]=fail('INVALID_CANDLE',{http_status:r.http_status,received:r.rows.length});continue;}
  const closed=times.filter(t=>t+span<=now).sort((a,b)=>a-b);
  const gaps=closed.slice(1).filter((t,i)=>t-closed[i]!==span).length;
  const duplicates=times.length-new Set(times).size;
  const latest=closed.at(-1);
  const fresh=Number.isFinite(latest)&&now-latest-span<span;
  const status=closed.length>=20&&!gaps&&!duplicates&&fresh?'sample_ok':'incomplete';
  candles[unit]={status,http_status:r.http_status,received:r.rows.length,closed_count:closed.length,open_excluded:times.length-closed.length,gaps,duplicates,latest_closed_utc:Number.isFinite(latest)?new Date(latest).toISOString():null,fresh};
 }
 const t=await get('trades/ticks?market='+market+'&count=100',100);
 let trades=t;
 if(t.status==='ok'){
  const times=t.rows.map(x=>epoch(x?.timestamp));
  const idOK=x=>Number.isSafeInteger(x)&&x>0||typeof x==='string'&&/^\d+$/.test(x)&&!/^0+$/.test(x);
  const issues={invalid_row:0,market:0,direction:0,price:0,volume:0,timestamp:0,id:0,unsafe_numeric_id:0,duplicate_id:0};
  const ids=new Set();
  t.rows.forEach((x,i)=>{
   if(!x||typeof x!=='object'){issues.invalid_row++;return;}
   if(x.market!==market)issues.market++;
   if(!['ASK','BID'].includes(x.ask_bid))issues.direction++;
   if(!positive(x.trade_price))issues.price++;
   if(!positive(x.trade_volume))issues.volume++;
   if(!Number.isSafeInteger(times[i])||times[i]<=0||times[i]>now+60000)issues.timestamp++;
   if(!idOK(x.sequential_id)){issues.id++;if(typeof x.sequential_id==='number'&&!Number.isSafeInteger(x.sequential_id))issues.unsafe_numeric_id++;}
   else{const id=String(x.sequential_id).replace(/^0+/,'');if(ids.has(id))issues.duplicate_id++;ids.add(id);}
  });
  const unique=ids.size;
  if(Object.values(issues).some(n=>n>0))trades=fail('INVALID_OR_DUPLICATE_TRADE',{http_status:t.http_status,received:t.rows.length,issues,lossless_ids_recovered:t.recovered_ids});
  else{
   const latest=Math.max(...times),oldest=Math.min(...times);
   const fresh=now-latest<=120000;
   trades={status:t.rows.length===100&&fresh?'sample_only':'incomplete',http_status:t.http_status,received:t.rows.length,unique,lossless_ids_recovered:t.recovered_ids,latest_utc:new Date(latest).toISOString(),oldest_utc:new Date(oldest).toISOString(),fresh,bid_count:t.rows.filter(x=>x.ask_bid==='BID').length,ask_count:t.rows.filter(x=>x.ask_bid==='ASK').length,coverage:'not_reconciled'};
  }
 }
 const pass=Object.values(candles).every(x=>x.status==='sample_ok')&&trades.status==='sample_only';
 return {status:pass?'sample_ok':'sample_incomplete',market,checked_at:new Date(now).toISOString(),requests,candles,trades,scanner_ready:false};
}
// Completed results only; no cross-request shared promise. Per-isolate, not a global rate limit.
export function createSampleReader(fetcher=fetch,clock=Date.now){
 const cache=new Map();
 return async market=>{
  const now=clock(),entry=cache.get(market);
  if(entry&&now<entry.until)return {...entry.value,reused:true};
  const value=await collectSample(market,fetcher,now);
  if(MARKETS.includes(market))cache.set(market,{value,until:clock()+60000});
  return {...value,reused:false};
 };
}
