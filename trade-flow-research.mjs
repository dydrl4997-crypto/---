// Read-only isolated research. Never sets an existing strategy grade or sends orders.
// Existing V83 exact ID / V84 closed candle cross-check semantics are retained;
// here 1m resolution, exact duplicate handling, bounded and independent summaries.
import {createHash} from 'node:crypto';
export const M=60000,Q=15*M,MAX_PAGES=120,MAX_ROWS=MAX_PAGES*500;
export const STRATEGIES=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','EARLY_SURGE'];
export const SAFE=Object.freeze({grade:null,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,productionChanged:false});
export const HYPOTHESIS=Object.freeze({buyShare:.55,priorSellShare:.5,priorStrongSellShare:.4,buyShareIncrease:.10,activityRatio:1.2});
export const hash=s=>createHash('sha256').update(s).digest('hex');
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const integer=n=>Number.isSafeInteger(n);
const positive=n=>finite(n)&&n>0;
const marketOK=s=>typeof s==='string'&&/^KRW-[A-Z0-9]+$/.test(s);
const near=(a,b)=>Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),1e-12)*1e-7;
const aligned=t=>integer(t)&&t%M===0;
export function parseTickPage(body,market){
 if(!marketOK(market)||typeof body!=='string'||Buffer.byteLength(body)>1024*1024)throw Error('PAGE_SCOPE_OR_SIZE');
 const a=JSON.parse(body,(k,v,c)=>{if(k==='sequential_id'&&typeof v==='number'){if(!/^\d+$/.test(c?.source??''))throw Error('ID_PRECISION');return c.source;}return v;});
 if(!Array.isArray(a)||a.length>500)throw Error('PAGE_FORMAT');
 return a.map(x=>{
  const id=x?.sequential_id,ts=typeof x?.timestamp==='string'&&/^\d+$/.test(x.timestamp)?Number(x.timestamp):x?.timestamp;
  if(x?.market!==market||typeof id!=='string'||!/^\d{1,19}$/.test(id)||BigInt(id)>9223372036854775807n||!integer(ts)||ts<=0||!positive(x.trade_price)||!positive(x.trade_volume)||!['BID','ASK'].includes(x.ask_bid)||!positive(x.trade_price*x.trade_volume))throw Error('TICK_INVALID');
  return {id:BigInt(id).toString(),ts,p:x.trade_price,q:x.trade_volume,side:x.ask_bid};
 });
}
function empty(t){return {start:t,end:t+M,buyVolume:0,sellVolume:0,buyTurnover:0,sellTurnover:0,trades:0,low:null,high:null,open:null,close:null,first:null,last:null};}
function order(a,b){return a.ts-b.ts||(BigInt(a.id)<BigInt(b.id)?-1:BigInt(a.id)>BigInt(b.id)?1:0);}
function add(a,t){
 if(t.side==='BID'){a.buyVolume+=t.q;a.buyTurnover+=t.p*t.q;}else{a.sellVolume+=t.q;a.sellTurnover+=t.p*t.q;}
 if(![a.buyVolume,a.sellVolume,a.buyTurnover,a.sellTurnover].every(finite))throw Error('NUMERIC_OVERFLOW');
 a.trades++;a.low=a.low===null?t.p:Math.min(a.low,t.p);a.high=a.high===null?t.p:Math.max(a.high,t.p);
 if(a.first===null||order(t,a.first)<0){a.first={id:t.id,ts:t.ts};a.open=t.p;}if(a.last===null||order(t,a.last)>0){a.last={id:t.id,ts:t.ts};a.close=t.p;}
}
function metrics(a){
 const volume=a.buyVolume+a.sellVolume,turnover=a.buyTurnover+a.sellTurnover;
 return {buyVolume:a.buyVolume,sellVolume:a.sellVolume,buyTurnover:a.buyTurnover,sellTurnover:a.sellTurnover,trades:a.trades,volume,turnover,buyVolumeShare:volume>0?a.buyVolume/volume:null,buyTurnoverShare:turnover>0?a.buyTurnover/turnover:null,volumeStrength:a.sellVolume>0?100*a.buyVolume/a.sellVolume:null,turnoverStrength:a.sellTurnover>0?100*a.buyTurnover/a.sellTurnover:null,deltaVolume:a.buyVolume-a.sellVolume,deltaTurnover:a.buyTurnover-a.sellTurnover};
}
function checkCandle(c){
 if(!c||!aligned(c.start)||c.end!==c.start+M||![c.volume,c.turnover].every(n=>finite(n)&&n>=0)||!['open','close','low','high'].every(k=>positive(c[k]))||c.high<Math.max(c.open,c.close,c.low)||c.low>Math.min(c.open,c.close)||((c.volume===0)!==(c.turnover===0)))throw Error('CANDLE_INVALID');
}
// Proof is candle reconciliation, not an exchange signature or proof of actor identity.
// Missing candles are UNKNOWN, not zero. Duplicate identical IDs dedup; conflicts fail
// closed for the entire scope. Strict timestamp boundary prevents future leakage.
export function buildFlow({market,start,end,asOf=end,pages,candles,source,coverageStart=start,coverageEnd=end}){
 if(!marketOK(market)||!aligned(start)||!aligned(end)||!aligned(asOf)||end<=start||end>asOf||end-start>2*86400000||!aligned(coverageStart)||!aligned(coverageEnd)||coverageStart<start||coverageEnd>end||coverageStart>coverageEnd||!Array.isArray(pages)||pages.length>MAX_PAGES||!Array.isArray(candles)||!['SYNTHETIC','BITHUMB_PUBLIC_RAW','USER_PROVIDED_RAW'].includes(source))throw Error('FLOW_SCOPE');
 const byCandle=new Map();for(const c of candles){checkCandle(c);if(c.start<start||c.end>end||byCandle.has(c.start))throw Error('CANDLE_SCOPE_OR_DUPLICATE');byCandle.set(c.start,c);}
 const seen=new Map(),bins=new Map();let duplicates=0,received=0;
 for(const p of pages){
  if(hash(p.body)!==p.sha256)throw Error('RAW_DIGEST');
  for(const t of parseTickPage(p.body,market)){
   if(++received>MAX_ROWS)throw Error('ROW_CAP');
   if(t.ts>=end)throw Error('TICK_SCOPE_OR_FUTURE');
   // A historical API page may extend before the requested lower bound.
   if(t.ts<start)continue;
   const key=t.id,v=seen.get(key);
   if(v){if(v.ts!==t.ts||v.p!==t.p||v.q!==t.q||v.side!==t.side)throw Error('CONFLICTING_ID');duplicates++;continue;}
   seen.set(key,t);const minute=Math.floor(t.ts/M)*M;
   if(!bins.has(minute))bins.set(minute,empty(minute));add(bins.get(minute),t);
  }
 }
 const rows=[];
 for(let t=start;t<end;t+=M){
  const a=bins.get(t)??empty(t),c=byCandle.get(t),m=metrics(a);
  let status='UNVERIFIED',reason='CANDLE_MISSING';
  if(t<coverageStart||t+M>coverageEnd)reason='PAGE_COVERAGE_UNVERIFIED';
  else if(c){
   if(c.volume===0&&c.turnover===0&&!a.trades){status='VERIFIED_NO_TRADE';reason=null;}
   else if(a.trades>0&&near(m.volume,c.volume)&&near(m.turnover,c.turnover)&&['open','close','low','high'].every(k=>near(a[k],c[k]))){status='RECONCILED';reason=null;}
   else reason='CANDLE_TAPE_MISMATCH';
  }
  rows.push({start:t,end:t+M,status,reason,metrics:status==='UNVERIFIED'?null:m,ohlc:status==='RECONCILED'?{open:a.open,high:a.high,low:a.low,close:a.close}:null});
 }
 return {market,source,start,end,asOf,received,unique:seen.size,duplicates,rows,...SAFE};
}
export function summarize(flow,start,end){
 if(!aligned(start)||!aligned(end)||end<=start||end>flow.asOf||start<flow.start||end>flow.end)throw Error('SUMMARY_SCOPE');
 const a=flow.rows.slice((start-flow.start)/M,(end-flow.start)/M);
 if(a.length!==(end-start)/M||a.some((r,i)=>r.start!==start+i*M||!['RECONCILED','VERIFIED_NO_TRADE'].includes(r.status)||!r.metrics))return {start,end,status:'UNVERIFIED',metrics:null};
 const v=empty(start);for(const r of a)for(const k of ['buyVolume','sellVolume','buyTurnover','sellTurnover','trades'])v[k]+=r.metrics[k];
 const m=metrics(v);const price=a.filter(r=>r.ohlc);
 if(m.trades&&!price.length)return {start,end,status:'UNVERIFIED',metrics:null,ohlc:null};
 const ohlc=price.length?{open:price[0].ohlc.open,high:Math.max(...price.map(r=>r.ohlc.high)),low:Math.min(...price.map(r=>r.ohlc.low)),close:price.at(-1).ohlc.close}:null;
 return {start,end,status:m.trades?'RECONCILED':'VERIFIED_NO_TRADE',metrics:m,ohlc};
}
export function at(flow,t){
 if(!aligned(t)||t>flow.asOf||t<=flow.start||t>flow.end)throw Error('AS_OF');
 const w=(n,offset=0)=>t-offset*M-n*M<flow.start?{status:'UNVERIFIED',metrics:null}:summarize(flow,t-offset*M-n*M,t-offset*M);
 // Every strategy shares this one computation, no separate API or indicator votes.
 return {market:flow.market,asOf:t,source:flow.source,windowType:'TRAILING_CLOSED_MINUTES_NOT_REPLACEMENT_CANDLE_FRAMES',minute:w(1),current:w(15),previous:w(15,15),halfHour:w(30),hour:w(60),fourHour:w(240),day:w(1440)};
}
export function strategyObservations(common,contexts){
 const a=common.current,b=common.previous,n=common.minute,h=HYPOTHESIS;
 const valid=x=>x?.status==='RECONCILED'&&x.metrics!==null;
 const output={};
 for(const k of STRATEGIES){
  const c=contexts?.[k];let state='UNVERIFIED',reason='PRICE_CONTEXT_UNVERIFIED';
  if(c?.asOf===common.asOf&&typeof c.baselineCandidate==='boolean'&&c.priceVerified===true){
   if(!c.baselineCandidate){state='NOT_BASELINE_CANDIDATE';reason='BASELINE_UNCHANGED';}
   else if(!valid(a)||!valid(b)||!valid(n))reason='TAPE_UNVERIFIED';
   else{
    const x=a.metrics,y=b.metrics,one=n.metrics,nowBuy=x.buyTurnoverShare>=h.buyShare,improve=x.buyTurnoverShare-y.buyTurnoverShare>=h.buyShareIncrease-1e-12,bidUp=x.buyTurnover>y.buyTurnover,askDown=x.sellTurnover<y.sellTurnover,activity=y.turnover>0&&x.turnover/y.turnover>=h.activityRatio,minuteBuy=one.buyTurnoverShare>=.5;
    const flags={PULLBACK:['supportHeld','reclaimed'],SURGE_PULLBACK:['priorSurge','supportHeld','reclaimed'],REBOUND:['higherTimeframeVerified','supportHeld','reclaimed'],BREAKOUT:['confirmedBreakout','aboveResistance','notExtended'],EARLY_SURGE:['compressed','notExtended']}[k];
    if(!flags.every(f=>typeof c[f]==='boolean'))reason='PRICE_CONTEXT_UNVERIFIED';
    else{
     const geometry=flags.every(f=>c[f]);let support=false;
     if(k==='PULLBACK')support=y.buyTurnoverShare<=h.priorSellShare&&askDown&&bidUp&&improve;
     if(k==='SURGE_PULLBACK')support=y.buyTurnoverShare<=h.priorSellShare&&askDown&&bidUp&&improve&&activity;
     if(k==='REBOUND')support=y.buyTurnoverShare<=h.priorStrongSellShare&&bidUp&&improve;
     if(k==='BREAKOUT')support=bidUp&&activity&&improve;
     if(k==='EARLY_SURGE')support=bidUp&&activity&&improve;
     state=geometry&&support&&nowBuy&&minuteBuy?'SUPPORTS_RESEARCH':'DOES_NOT_CONFIRM';reason=state==='SUPPORTS_RESEARCH'?'SINGLE_FLOW_EVIDENCE_FAMILY':!geometry?'PRICE_STRUCTURE_NOT_CONFIRMED':'FLOW_PATTERN_NOT_CONFIRMED';
    }
   }
  }
  output[k]={state,reason,baselineCandidate:c?.baselineCandidate??null,evidenceFamilies:state==='SUPPORTS_RESEARCH'?['ACTUAL_TRADE_FLOW']:[],...SAFE};
 }
 return {market:common.market,asOf:common.asOf,source:common.source,strategies:output,hypothesis:HYPOTHESIS,...SAFE};
}
// Holdout outcome accounting. This is research comparison, not execution or P&L.
// Unknown overlay decisions counted separately, never treated as successful filters.
export function compare(examples){
 const keys=new Set(),out={};
 for(const k of STRATEGIES)out[k]={total:0,unresolved:0,baselineAllKnown:{tp:0,fp:0,tn:0,fn:0},baseline:{tp:0,fp:0,tn:0,fn:0},overlay:{tp:0,fp:0,tn:0,fn:0}};
 const vote=(m,p,y)=>m[p?(y?'tp':'fp'):(y?'fn':'tn')]++;
 for(const e of examples){
  if(!STRATEGIES.includes(e.strategy)||typeof e.id!=='string'||keys.has(e.strategy+'|'+e.id)||typeof e.baselineCandidate!=='boolean'||![true,false,null].includes(e.outcome)||!['SUPPORTS_RESEARCH','DOES_NOT_CONFIRM','NOT_BASELINE_CANDIDATE','UNVERIFIED'].includes(e.state)||(e.state!=='UNVERIFIED'&&e.baselineCandidate===(e.state==='NOT_BASELINE_CANDIDATE')))throw Error('COMPARISON_INPUT');
  keys.add(e.strategy+'|'+e.id);const r=out[e.strategy];r.total++;
  if(e.outcome!==null)vote(r.baselineAllKnown,e.baselineCandidate,e.outcome);
  if(e.outcome===null||e.state==='UNVERIFIED'){r.unresolved++;continue;}
  vote(r.baseline,e.baselineCandidate,e.outcome);vote(r.overlay,e.baselineCandidate&&e.state==='SUPPORTS_RESEARCH',e.outcome);
 }
 for(const r of Object.values(out))for(const m of [r.baselineAllKnown,r.baseline,r.overlay]){m.recall=m.tp+m.fn?m.tp/(m.tp+m.fn):null;m.falsePositiveRate=m.fp+m.tn?m.fp/(m.fp+m.tn):null;}
 return {byStrategy:out,...SAFE};
}
