// DARK read-only 1-minute reconciliation pilot.
// Adapted from V84 reconcileTape, V87 boundary diagnostics, V116 collector and V117 exact-token parser.
// No orders, schedules, storage, grading, or scanner activation.
const M=60000, ALLOWED=new Set(['KRW-BTC','KRW-ETH','KRW-SOL']);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),1e-12)*1e-7;
const positive=x=>(typeof x==='number'||typeof x==='string'&&x.trim()!=='')&&Number.isFinite(Number(x))&&Number(x)>0;
const integer=x=>typeof x==='number'&&Number.isSafeInteger(x)||typeof x==='string'&&/^\d+$/.test(x)&&Number.isSafeInteger(Number(x));
const fail=code=>{throw new Error(code)};
export function parsePublicJson(text){
 return JSON.parse(text,(key,value,context)=>{
  if(key!=='sequential_id')return value;
  if(typeof value==='string'&&/^\d+$/.test(value))return value;
  if(typeof value==='number'&&typeof context?.source==='string'&&/^\d+$/.test(context.source))return context.source;
  return fail('TRADE_ID_RAW_TOKEN_INVALID_OR_UNAVAILABLE');
 });
}
function utc(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s))return NaN;
 const t=Date.parse(s+'Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===s?t:NaN;
}
const kst=t=>new Date(t+9*3600000).toISOString().slice(0,19);
export function decodeMinute(rows,market,end){
 if(!Array.isArray(rows)||rows.length>3)return fail('BAD_CANDLE_RESPONSE');
 const seen=new Set();let bar=null;
 for(const r of rows){
  if(!r||r.market!==market||r.unit!==1)return fail('CANDLE_MARKET_OR_UNIT');
  const t=utc(r.candle_date_time_utc);
  if(!Number.isSafeInteger(t)||t%M||t>=end)return fail('CANDLE_TIME');
  if(seen.has(t))return fail('CANDLE_DUPLICATE');seen.add(t);
  const fields={open:r.opening_price,high:r.high_price,low:r.low_price,close:r.trade_price,volume:r.candle_acc_trade_volume,turnover:r.candle_acc_trade_price};
  if(Object.values(fields).some(x=>!positive(x)))return fail('CANDLE_FIELDS');
  const b={time:t,end:t+M,...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,Number(v)]))};
  if(b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)||b.low>b.high)return fail('CANDLE_GEOMETRY');
  if(!integer(r.timestamp)||Number(r.timestamp)<t||Number(r.timestamp)>=t+M)return fail('CANDLE_LAST_TRADE_TIME');
  b.last=Number(r.timestamp);
  if(b.end===end)bar=b;
 }
 return bar;
}
export function normalizeTick(t,market,observedAt){
 if(!t||typeof t!=='object'||Array.isArray(t))return fail('TRADE_ROW');
 if(t.market!==market)return fail('TRADE_MARKET');
 if(!(typeof t.sequential_id==='string'&&/^\d+$/.test(t.sequential_id)||Number.isSafeInteger(t.sequential_id)&&t.sequential_id>=0))return fail('TRADE_ID_PRECISION');
 if(!integer(t.timestamp)||Number(t.timestamp)<=0)return fail('TRADE_TIME');
 if(Number(t.timestamp)>observedAt)return fail('FUTURE_TRADE');
 if(!positive(t.trade_price)||!positive(t.trade_volume))return fail('TRADE_PRICE_OR_VOLUME');
 if(!['ASK','BID'].includes(t.ask_bid))return fail('TRADE_SIDE');
 return {id:String(t.sequential_id).replace(/^0+(?=\d)/,''),ts:Number(t.timestamp),p:Number(t.trade_price),q:Number(t.trade_volume),side:t.ask_bid};
}
export function describeTicks(ticks){
 const ids=new Map(), fingerprints=new Set();
 let idRepeats=0,identicalRows=0,differentPayloadRepeats=0,idTimeConflicts=0;
 for(const t of ticks){
  const key=JSON.stringify([t.id,t.ts,t.p,t.q,t.side]);
  if(ids.has(t.id)){idRepeats++;if(fingerprints.has(key))identicalRows++;else differentPayloadRepeats++;if(ids.get(t.id)!==t.ts)idTimeConflicts++;}
  ids.set(t.id,t.ts);fingerprints.add(key);
 }
 return {received:ticks.length,uniqueIds:ids.size,idRepeats,identicalRows,differentPayloadRepeats,idTimeConflicts};
}
export function reconcileMinute(bar,ticks){
 const tape=ticks.filter(t=>t.ts>=bar.time&&t.ts<bar.end);
 const diagnostics=describeTicks(tape);
 let v=0,a=0,lo=Infinity,hi=-Infinity,min=Infinity,max=-Infinity,open=new Set(),close=new Set();
 for(const t of tape){
  v+=t.q;a+=t.p*t.q;lo=Math.min(lo,t.p);hi=Math.max(hi,t.p);
  if(t.ts<min){min=t.ts;open=new Set([t.p]);}else if(t.ts===min)open.add(t.p);
  if(t.ts>max){max=t.ts;close=new Set([t.p]);}else if(t.ts===max)close.add(t.p);
 }
 const checks={nonempty:tape.length>0,lowerBoundary:ticks.some(t=>t.ts<bar.time),volume:near(v,bar.volume),turnover:near(a,bar.turnover),low:near(lo,bar.low),high:near(hi,bar.high),openCompatible:[...open].some(p=>near(p,bar.open)),closeCompatible:[...close].some(p=>near(p,bar.close)),lastTimestamp:max===bar.last};
 const ok=Object.values(checks).every(Boolean);
 const endpointOrderAmbiguous=open.size>1||close.size>1;
 // Same-millisecond trade order is not established by an ID. Keep ambiguity explicit.
 // Do not expose directional totals when incomplete or boundary order is ambiguous.
 const verified=ok&&!endpointOrderAmbiguous;
 const stats={...diagnostics,observedVolume:v,expectedVolume:bar.volume,observedTurnover:a,expectedTurnover:bar.turnover,checks,endpointOrderAmbiguous};
 if(!verified)return {verified:false,reason:ok?'ENDPOINT_ORDER_AMBIGUOUS':!checks.lowerBoundary?'LOWER_BOUNDARY_UNCONFIRMED':'CANDLE_TRADE_MISMATCH',...stats};
 let buyTurnover=0,sellTurnover=0;
 for(const t of tape){if(t.side==='BID')buyTurnover+=t.p*t.q;else sellTurnover+=t.p*t.q;}
 return {verified:true,reason:'RECONCILED',...stats,buyTurnover,sellTurnover};
}
export function publicApi(fetcher=fetch){
 return async(path,params)=>{
  if(!['candles/minutes/1','trades/ticks'].includes(path))return fail('ENDPOINT_DENIED');
  const u=new URL('https://api.bithumb.com/v1/'+path);u.search=new URLSearchParams(params).toString();
  let r;
  try{r=await fetcher(u.toString(),{headers:{accept:'application/json','cache-control':'no-cache'},redirect:'manual',signal:AbortSignal.timeout(4500)});}
  catch(e){return fail(e?.name==='AbortError'||e?.name==='TimeoutError'?'FETCH_TIMEOUT':'FETCH_ERROR');}
  if(r.status>=300&&r.status<400)return fail('UPSTREAM_REDIRECT');
  if(!r.ok)return fail('HTTP_'+r.status);
  try{return parsePublicJson(await r.text());}catch(e){return fail(e.message==='TRADE_ID_RAW_TOKEN_INVALID_OR_UNAVAILABLE'?e.message:'INVALID_JSON');}
 };
}
export async function collectMinutePilot(api,market,end,{now=Date.now,maxPages=4}={}){
 const result={market,end,status:'UNKNOWN',reason:null,pages:0,requests:0,bar:null,tradeAudit:null,tape:null,scanner_ready:false,ordersEnabled:false,alertsEnabled:false};
 if(!ALLOWED.has(market)||!Number.isSafeInteger(end)||end%M||!Number.isInteger(maxPages)||maxPages<1||maxPages>4)return {...result,reason:'BAD_REQUEST'};
 const fresh=()=>{const n=now();if(n<end||n>=end+M)return fail('FUTURE_OR_STALE_SLOT');return n};
 let ticks=[],ids=new Set(),cursor,stop='PAGE_LIMIT',previousOldest=Infinity,cursors=new Set();
 try{
  fresh();result.requests++;const rows=await api('candles/minutes/1',{market,to:kst(end),count:'3'});fresh();
  const bar=decodeMinute(rows,market,end);if(!bar)return {...result,reason:'EXACT_MINUTE_MISSING'};
  result.bar=bar;result.status='BAR_ONLY';
  for(let i=0;i<maxPages;i++){
   fresh();result.requests++;const rows=await api('trades/ticks',{market,count:'500',...(cursor?{cursor}:{})});const observedAt=fresh();result.pages++;
   if(!Array.isArray(rows)||rows.length>500)return fail('TRADE_RESPONSE');
   if(!rows.length){stop='EMPTY_PAGE';break;}
   const page=rows.map(t=>normalizeTick(t,market,observedAt));
   if(page.some((t,j)=>j>0&&t.ts>page[j-1].ts))return fail('TRADE_TIME_ORDER');
   if(i>0&&(page[0].ts>=previousOldest||page.some(t=>ids.has(t.id)))){stop='CROSS_PAGE_OVERLAP';break;}
   for(const t of page)ids.add(t.id);
   ticks.push(...page);previousOldest=page.at(-1).ts;
   const audit=reconcileMinute(bar,ticks);result.tradeAudit={...describeTicks(ticks),target:{...audit}};
   if(audit.verified){fresh();result.status='RAW_RECONCILED';result.reason='RECONCILED';result.tape={buyTurnover:audit.buyTurnover,sellTurnover:audit.sellTurnover,trades:audit.received};return result;}
   if(previousOldest<bar.time){stop=audit.reason;break;}
   if(rows.length<500){stop='INCOMPLETE_TAPE';break;}
   const next=page.at(-1).id;
   if(page.filter(t=>t.id===next).length!==1){stop='CURSOR_AMBIGUOUS';break;}
   if(cursors.has(next)){stop='CURSOR_REPEAT';break;}cursors.add(next);cursor=next;
  }
  fresh();result.reason=stop;return result;
 }catch(e){
  return {...result,status:result.bar?'BAR_ONLY':'UNKNOWN',reason:e.message,tape:null};
 }
}

// Short reuse only, per isolate; no cross-request promises or global limit.
export function createMinutePilotReader(api=publicApi(),clock=Date.now){
 const cache=new Map();
 return async market=>{
  const now=clock(),end=Math.floor(now/60000)*60000,prior=cache.get(market);
  if(prior&&now<prior.until&&(prior.value.end===end||['HTTP_429','HTTP_418'].includes(prior.value.reason)))return {...prior.value,reused:true};
  const value=await collectMinutePilot(api,market,end,{now:clock});
  if(ALLOWED.has(market))cache.set(market,{value,until:clock()+(['HTTP_429','HTTP_418'].includes(value.reason)?60000:30000)});
  return {...value,reused:false};
 };
}
