// Isolated read-only sample collector; not a scanner or complete trade tape.
const markets=['KRW-BTC','KRW-ETH','KRW-SOL'];
const units=[15,30,60,240];
export async function collectSample(market,fetcher=fetch,now=Date.now()){
 if(!markets.includes(market)) return {status:'invalid_market'};
 const get=async path=>{
  try {const r=await fetcher('https://api.bithumb.com/v1/'+path,{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!r.ok)return {status:'unavailable',reason:'HTTP_'+r.status};
  const rows=await r.json();return Array.isArray(rows)&&rows.length?{status:'ok',rows}:{status:'unavailable',reason:'EMPTY_OR_INVALID'};
  }catch{return {status:'unavailable',reason:'FETCH_OR_PARSE_ERROR'};}
 };
 const candles={};
 for(const unit of units){
  const r=await get('candles/minutes/'+unit+'?market='+market+'&count=21');
  if(r.status!=='ok'){candles[unit]=r;continue;}
  const valid=r.rows.every(x=>x.market===market&&x.unit===unit&&typeof x.candle_date_time_utc==='string'&&[x.opening_price,x.high_price,x.low_price,x.trade_price].every(v=>Number.isFinite(v)&&v>0)&&x.high_price>=Math.max(x.opening_price,x.trade_price,x.low_price)&&x.low_price<=Math.min(x.opening_price,x.trade_price)&&Number.isFinite(x.candle_acc_trade_volume)&&x.candle_acc_trade_volume>=0&&Number.isFinite(Date.parse(x.candle_date_time_utc+'Z')));
  if(!valid){candles[unit]={status:'unavailable',reason:'INVALID_CANDLE'};continue;}
  const rows=r.rows.filter(x=>Date.parse(x.candle_date_time_utc+'Z')+unit*60000<=now).sort((a,b)=>a.candle_date_time_utc.localeCompare(b.candle_date_time_utc));
  const times=rows.map(x=>Date.parse(x.candle_date_time_utc+'Z'));
  const gaps=times.slice(1).filter((t,i)=>t-times[i]!==unit*60000).length;
  const latest=times.at(-1);
  candles[unit]={status:rows.length>=20&&!gaps&&now-latest-unit*60000<unit*60000?'sample_ok':'incomplete',gaps,rows};
 }
 const t=await get('trades/ticks?market='+market+'&count=100');
 let trades=t;
 if(t.status==='ok'){
 const valid=t.rows.every(x=>x.market===market&&['ASK','BID'].includes(x.ask_bid)&&Number.isFinite(x.trade_price)&&x.trade_price>0&&Number.isFinite(x.trade_volume)&&x.trade_volume>0&&Number.isFinite(x.timestamp)&&x.timestamp<=now+60000&&x.sequential_id!=null);
 const ids=new Set(t.rows.map(x=>String(x.sequential_id)));
 trades=valid&&ids.size===t.rows.length?{status:'sample_only',coverage:'not_reconciled',rows:t.rows}:{status:'unavailable',reason:'INVALID_OR_DUPLICATE_TRADE'};
 }
 return {status:'pilot_sample',market,checked_at:new Date(now).toISOString(),candles,trades,scanner_ready:false};
}
