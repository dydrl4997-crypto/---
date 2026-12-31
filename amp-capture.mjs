// One historical market only, public read-only Bithumb candles, bounded requests.
// Run later on an authorized network; never run the scanner or touch its cache.
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {TF} from './amp-replay.mjs';
const SYMBOL='KRW-AMP',KST=32400000,DAY=86400000;
const cutoff=Date.parse('2027-01-01T00:00:00+09:00');
const days={'15m':6,'30m':6,'1h':7,'4h':15};
const kst=x=>new Date(x+KST).toISOString().slice(0,19);
const sha=x=>createHash('sha256').update(x).digest('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
export async function capture(get=fetch){
 let calls=0;const frames={},raw=[];
 for(const [tf,step] of Object.entries(TF)){
  const from=cutoff-days[tf]*DAY;let to=cutoff;const bars=new Map();
  while(to>from){
   if(++calls>24)throw Error('REQUEST_CAP');
   const url=new URL('https://api.bithumb.com/v1/candles/minutes/'+step/60000);
   url.search=new URLSearchParams({market:SYMBOL,to:kst(to),count:'200'}).toString();
   const res=await get(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!res.ok)throw Error('HTTP_'+res.status);
   const txt=await res.text();if(Buffer.byteLength(txt)>2*1024*1024)throw Error('RESPONSE_CAP');
   const a=JSON.parse(txt);if(!Array.isArray(a)||!a.length||a.length>200)throw Error('CANDLE_RESPONSE');
   let earliest=to,last=to;
   for(const x of a){
    const t=Date.parse(x.candle_date_time_utc+'Z'),kt=Date.parse(x.candle_date_time_kst+'+09:00');
    if(x.market!==SYMBOL||x.unit!==step/60000||!Number.isSafeInteger(t)||kt!==t||(t+KST)%step||t>=last||t+step>to)throw Error('CANDLE_IDENTITY_OR_ORDER');
    last=t;earliest=Math.min(earliest,t);
    const b={time:t,end:t+step,open:x.opening_price,high:x.high_price,low:x.low_price,close:x.trade_price,volume:x.candle_acc_trade_volume,turnover:x.candle_acc_trade_price};
    if(!['open','high','low','close','volume','turnover'].every(k=>typeof b[k]==='number'&&Number.isFinite(b[k]))||b.open<=0||b.close<=0||b.low<=0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close)||b.volume<0||b.turnover<0)throw Error('CANDLE_VALUE');
    if(t>=from){if(bars.has(t)&&JSON.stringify(bars.get(t))!==JSON.stringify(b))throw Error('CLOSED_BAR_CONFLICT');bars.set(t,b);}
   }
   raw.push({timeframe:tf,toKST:kst(to),request:url.href,sha256:sha(txt),body:txt});
   if(earliest>=to)throw Error('PAGINATION_STALLED');
   to=earliest;
   await wait(250);
  }
  frames[tf]=[...bars.values()].sort((a,b)=>a.time-b.time);
 }
 return {symbol:SYMBOL,source:'BITHUMB_PUBLIC_CANDLES',cutoff,capturedAt:new Date().toISOString(),requests:calls,captureFrom:Object.fromEntries(Object.entries(days).map(([tf,d])=>[tf,cutoff-d*DAY])),frames,raw,marketWarningStatus:'HISTORICAL_UNVERIFIED',actualTapeStatus:'UNVERIFIED',externalPriceGapStatus:'HISTORICAL_UNVERIFIED',ordersEnabled:false,alertsEnabled:false};
}
if(process.argv[1]?.endsWith('/amp-capture.mjs')){const out=process.argv[2];if(!out)throw Error('OUTPUT_REQUIRED');const x=await capture();await writeFile(out,JSON.stringify(x)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({symbol:x.symbol,source:x.source,requests:x.requests,counts:Object.fromEntries(Object.entries(x.frames).map(([k,v])=>[k,v.length])),productionChanged:false}));}
