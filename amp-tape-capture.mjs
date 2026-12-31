// AMP only, historic 2026-12-31 KST public read-only API. No scanner access.
// Explicit interval; choose from the actual OHLCV first-surge anchor, not screenshots.
import {writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {M,MAX_PAGES,hash,parseTickPage,buildFlow,at,strategyObservations} from './trade-flow-research.mjs';
const MARKET='KRW-AMP',KST=9*3600000,DAY=24*3600000;
const DAY_START=Date.parse('2026-12-31T00:00:00+09:00'),DAY_END=DAY_START+DAY;
const iso=t=>new Date(t+KST).toISOString().slice(0,19);
const day=t=>Math.floor((t+KST)/DAY);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const validRange=(s,e)=>Number.isSafeInteger(s)&&Number.isSafeInteger(e)&&s%M===0&&e%M===0&&s>=DAY_START-DAY&&e>DAY_START&&e<=DAY_END&&e>s&&e-s<=DAY;
const request=(path,params)=>'https://api.bithumb.com/'+path+'?'+new URLSearchParams(params);
function validateCandlePage(body,to){
 const xs=JSON.parse(body);if(!Array.isArray(xs)||xs.length>200)throw Error('CANDLE_PAGE');
 let last=to;const out=[];
 for(const x of xs){
  const t=Date.parse(x.candle_date_time_utc+'Z');
  if(x.market!==MARKET||x.unit!==1||!Number.isSafeInteger(t)||t%M||t!==Date.parse(x.candle_date_time_kst+'+09:00')||t+M>last)throw Error('CANDLE_ORDER_OR_IDENTITY');
  last=t;out.push({start:t,end:t+M,open:x.opening_price,close:x.trade_price,low:x.low_price,high:x.high_price,volume:x.candle_acc_trade_volume,turnover:x.candle_acc_trade_price});
 }
 return out;
}
function bounds(pages,start,end){
 let previous=null,oldest=null;
 for(const p of pages){
  if(hash(p.body)!==p.sha256)throw Error('RAW_DIGEST');
  const x=parseTickPage(p.body,MARKET);
  if(!x.length){if(p!==pages.at(-1))throw Error('EMPTY_NONFINAL_PAGE');break;}
  for(const t of x){
   if(t.ts>=end||previous&&(t.ts>previous.ts||BigInt(t.id)>=BigInt(previous.id)))throw Error('CURSOR_OVERLAP_OR_ORDER');
   previous=t;oldest=t.ts;
  }
 }
 // Never infer no-trade intervals solely from a short/empty response.
 return oldest===null?end:oldest<start?start:Math.min(end,Math.floor(oldest/M)*M+M);
}
export async function captureAmpTape(start,end,{get=fetch,now=Date.now,maxPages=MAX_PAGES,pace=sleep}={}){
 if(!validRange(start,end)||!Number.isInteger(maxPages)||maxPages<1||maxPages>MAX_PAGES)throw Error('AMP_INTERVAL_OR_CAP');
 const d=day(now())-day(end-1);
 if(d<1||d>7)throw Error('HISTORICAL_LOOKBACK_EXPIRED_OR_NOT_CLOSED_DAY');
 let calls=0;
 async function raw(url){if(day(now())-day(end-1)!==d)throw Error('KST_DAY_CHANGED');calls++;
  const r=await get(url,{signal:AbortSignal.timeout(10000),redirect:'error',headers:{accept:'application/json'}});
  if(!r.ok)throw Error('HTTP_'+r.status);
  const body=await r.text();if(Buffer.byteLength(body)>1024*1024)throw Error('RESPONSE_CAP');
  await pace(300);return {request:url,body,sha256:hash(body)};
 }
 const candles=[],pages=[];let to=end,candleStop='PAGE_CAP',tradeStop='PAGE_CAP';
 // 24 hours needs 8 pages for a minute-by-minute market; sparse data still checked.
 for(let i=0;i<9&&to>start;i++){
  const p=await raw(request('v1/candles/minutes/1',{market:MARKET,to:iso(to),count:'200'}));
  const a=validateCandlePage(p.body,to);candles.push(p);
  if(!a.length){candleStop='EMPTY_PAGE';break;}to=a.at(-1).start;
  if(to<=start){candleStop='LOWER_BOUND_REACHED';break;}
 }
 let cursor=null,prev=null;
 for(let i=0;i<maxPages;i++){
  const params={market:MARKET,count:'500',daysAgo:String(d)};
  if(end!==DAY_END)params.to=iso(end).slice(11,19);
  if(cursor)params.cursor=cursor;
  const p=await raw(request('v1/trades/ticks',params));const rows=parseTickPage(p.body,MARKET);
  for(const t of rows){if(t.ts>=end||prev&&(t.ts>prev.ts||BigInt(t.id)>=BigInt(prev.id)))throw Error('CURSOR_OVERLAP_OR_ORDER');prev=t;}
  pages.push(p);
  if(!rows.length){tradeStop='EMPTY_PAGE';break;}
  if(rows.at(-1).ts<start){tradeStop='LOWER_BOUND_REACHED';break;}
  cursor=rows.at(-1).id;
 }
 return {schema:'AMP_TAPE_CAPTURE_V1',market:MARKET,source:get===fetch?'BITHUMB_PUBLIC_RAW':'SYNTHETIC',start,end,daysAgo:d,capturedAt:now(),calls,candleStop,tradeStop,candles,pages};
}
export function replayAmpTape(x){
 if(x?.schema!=='AMP_TAPE_CAPTURE_V1'||x.market!==MARKET||!validRange(x.start,x.end)||!Array.isArray(x.candles)||!x.candles.length||x.candles.length>9||!Array.isArray(x.pages)||!x.pages.length||x.pages.length>MAX_PAGES||!['BITHUMB_PUBLIC_RAW','SYNTHETIC','USER_PROVIDED_RAW'].includes(x.source))throw Error('AMP_CAPTURE_REQUIRED');
 if(!Number.isSafeInteger(x.capturedAt)||!Number.isInteger(x.daysAgo)||x.daysAgo<1||x.daysAgo>7||day(x.capturedAt)-day(x.end-1)!==x.daysAgo)throw Error('CAPTURE_DATE_METADATA');
 const cs=[];let to=x.end;
 for(const p of x.candles){
  if(p.request!==request('v1/candles/minutes/1',{market:MARKET,to:iso(to),count:'200'}))throw Error('CANDLE_REQUEST_METADATA');
  if(hash(p.body)!==p.sha256)throw Error('RAW_DIGEST');const a=validateCandlePage(p.body,to);
  if(!a.length){if(p!==x.candles.at(-1))throw Error('CANDLE_EMPTY_NONFINAL');break;}
  to=a.at(-1).start;cs.push(...a.filter(c=>c.start>=x.start));
 }
 let cursor=null;for(const p of x.pages){
  const params={market:MARKET,count:'500',daysAgo:String(x.daysAgo)};if(x.end!==DAY_END)params.to=iso(x.end).slice(11,19);if(cursor)params.cursor=cursor;
  if(p.request!==request('v1/trades/ticks',params))throw Error('CURSOR_OVERLAP_OR_REQUEST_METADATA');
  const rows=parseTickPage(p.body,MARKET);cursor=rows.at(-1)?.id??null;
 }
 const proof=buildFlow({market:MARKET,start:x.start,end:x.end,pages:x.pages,candles:cs,source:x.source,coverageStart:bounds(x.pages,x.start,x.end)});
 const windows=[];for(let t=Math.ceil(x.start/(15*M))*15*M;t<=x.end;t+=15*M){if(t<=x.start)continue;const c=at(proof,t);windows.push(c);}
 const counts={};for(const r of proof.rows)counts[r.status]=(counts[r.status]??0)+1;
 // No trade signal or asserted event onset: input end is a research cutoff.
 const before=at(proof,x.end);
 return {market:MARKET,source:x.source,interval:{start:x.start,end:x.end},coverage:counts,tradeStop:x.tradeStop,candleStop:x.candleStop,received:proof.received,unique:proof.unique,duplicates:proof.duplicates,before,windows,minuteRows:proof.rows,historicalWarning:'UNVERIFIED',actualProfitVerified:false,grade:null,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,productionChanged:false};
}
// Join separately verified price replay timestamps to flow windows; price context
// remains research only. No manufactured baseline candidate or live grade.
export function joinAmpPrice(price,flow){
 if(price?.symbol!==MARKET||flow?.market!==MARKET||!Array.isArray(price.rows)||!Array.isArray(flow.windows))throw Error('AMP_JOIN_SCOPE');
 if((price.source==='SYNTHETIC')!==(flow.source==='SYNTHETIC'))throw Error('MIXED_SOURCE');
 const map=new Map(flow.windows.map(w=>[w.asOf,w]));
 const joined=[];
 for(const r of price.rows){const w=map.get(r.asOf);if(!w)continue;
  const priceVerified=r.status!=='DATA_UNVERIFIED'&&typeof r.compressed==='boolean'&&typeof r.returnPct==='number'&&typeof r.extensionPct==='number';
  const context={asOf:r.asOf,priceVerified,baselineCandidate:priceVerified&&r.compressed&&['COMPRESSION_WATCH','BREAKOUT_RESEARCH','BREAKOUT_ACTIVITY_UNVERIFIED'].includes(r.status),compressed:r.compressed===true,notExtended:r.returnPct<=8&&r.extensionPct<=8};
  const x=strategyObservations(w,{EARLY_SURGE:context}).strategies.EARLY_SURGE;
  joined.push({asOf:r.asOf,priceStatus:r.status,close:r.close??null,flow:w.current,overlay:x});
 }
 return {market:MARKET,source:{price:price.source,flow:flow.source},firstPriceSurge:price.firstSurge??null,joined,firstFlowSupportAt:joined.find(x=>x.overlay.state==='SUPPORTS_RESEARCH')?.asOf??null,grade:null,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,productionChanged:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,a,b,c]=process.argv.slice(2);let result,out;
 if(mode==='capture'){out=c;result=await captureAmpTape(Date.parse(a),Date.parse(b));}
 else if(mode==='replay'){out=b;result=replayAmpTape(JSON.parse(await readFile(a,'utf8')));}
 else if(mode==='join'){out=c;result=joinAmpPrice(JSON.parse(await readFile(a,'utf8')),JSON.parse(await readFile(b,'utf8')));}
 else throw Error('usage: capture FROM_ISO TO_ISO OUT | replay RAW REPORT | join PRICE FLOW REPORT');
 if(!out)throw Error('OUTPUT_REQUIRED');
 await writeFile(out,JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({mode,market:MARKET,coverage:result.coverage??null,tradeStop:result.tradeStop??null,productionChanged:false}));
}
