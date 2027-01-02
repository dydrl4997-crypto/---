// L01 read-only candidate. Reuse the existing bounded fetchFlow call; no new exchange call,
// order, grade, signal, public feed schema or synthetic candle. Raw ticks are transient.
import {createHash} from 'node:crypto';
const Q=900000, FIVE=300000, KINDS=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'];
const POLICY='DARK_L01_COMMON_TRADE_SHADOW_V1';
const safe={entryAllowed:false,gradeOverride:false,ordersEnabled:false,alertsEnabled:false};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const pos=x=>finite(x)&&x>0;
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),1e-12)*1e-7;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const no=(market,asOf,reason)=>({policy:POLICY,market,asOf,status:'UNVERIFIED',reason,...safe});
export const barProof=b=>hash([b.time,b.end,b.open,b.high,b.low,b.close,b.volume,b.turnover]);
function barValid(b,t){return b&&Number.isSafeInteger(t)&&t%Q===0&&b.end===t&&b.time===t-Q&&['open','high','low','close','volume','turnover'].every(k=>pos(b[k]))&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);}
function stats(a){let buyTurnover=0,sellTurnover=0,buyVolume=0,sellVolume=0,buyTrades=0,sellTrades=0;
 for(const x of a){if(x.side==='BID'){buyTurnover+=x.p*x.q;buyVolume+=x.q;buyTrades++;}else{sellTurnover+=x.p*x.q;sellVolume+=x.q;sellTrades++;}}
 const turnover=buyTurnover+sellTurnover,volume=buyVolume+sellVolume;
 return {buyTurnover,sellTurnover,buyVolume,sellVolume,buyTrades,sellTrades,turnover,volume,trades:a.length,buyShare:turnover>0?buyTurnover/turnover:null,netTurnover:buyTurnover-sellTurnover,netVolume:buyVolume-sellVolume,strength:sellTurnover>0?buyTurnover/sellTurnover*100:null};}
function matches(s,b,tape){return tape?.complete===true&&tape.end===b.end&&s.trades===tape.trades&&near(s.volume,b.volume)&&near(s.turnover,b.turnover)&&near(s.buyTurnover,tape.buyTurnover)&&near(s.sellTurnover,tape.sellTurnover)&&near(s.buyShare,tape.buyShare)&&finite(tape.deltaVolume)&&Math.abs(s.netVolume-tape.deltaVolume)<=Math.max(s.volume,1e-12)*1e-7;}
function forBar(xs,b,old){const a=xs.filter(x=>x.ts>=b.time&&x.ts<b.end);if(!a.length)return null;
 const s=stats(a),first=a[0].ts,last=a.at(-1).ts;
 if(!matches(s,b,old)||!near(Math.min(...a.map(x=>x.p)),b.low)||!near(Math.max(...a.map(x=>x.p)),b.high)||!a.some(x=>x.ts===first&&near(x.p,b.open))||!a.some(x=>x.ts===last&&near(x.p,b.close)))return null;
 return {a,s};}
export function analyzeCommonTrade({market,bars,ticks,tape,asOf,normalizeTick}){
 const fail=r=>no(market,asOf,r);
 try{
  if(!/^KRW-[A-Z0-9]+$/.test(market)||!Array.isArray(bars)||!barValid(bars.at(-1),asOf))return fail('CLOSED_BAR_UNVERIFIED');
  if(tape?.status!=='VERIFIED'||!Array.isArray(tape.rows))return fail('EXISTING_TAPE_NOT_VERIFIED');
  if(!Array.isArray(ticks)||ticks.length===0||ticks.length>1500)return fail('TAPE_BOUNDED_OR_MISSING');
  const ids=new Set(),xs=[];
  for(const raw of ticks){const x=normalizeTick(raw,market);if(!/^(0|[1-9][0-9]*)$/.test(x.id))return fail('NONCANONICAL_TRADE_ID');
   if(ids.has(x.id))return fail('TRADE_ID_DUPLICATE_OR_CONFLICT');ids.add(x.id);
   if(!pos(x.p*x.q))return fail('TRADE_AMOUNT_UNVERIFIED');
   if(x.ts<asOf)xs.push(x); // never use future/current incomplete bars
  }
  xs.sort((a,b)=>a.ts-b.ts|| (BigInt(a.id)<BigInt(b.id)?-1:1));
  const b=bars.at(-1),old=tape.rows.filter(x=>x.end===asOf);
  if(old.length!==1)return fail('TAPE_CUTOFF_MISMATCH');
  const result=forBar(xs,b,old[0]);if(!result)return fail('FULL_TAPE_OHLCV_TURNOVER_MISMATCH');
  const {a,s}=result,segments=Array.from({length:3},(_,i)=>{const start=b.time+i*FIVE;const v=stats(a.filter(x=>x.ts>=start&&x.ts<start+FIVE));return {start,end:start+FIVE,...v,state:v.trades===0?'NO_TRADES_IN_RECONCILED_TAPE':v.buyShare>=.55?'BUY':v.buyShare<.45?'SELL':'NEUTRAL'};});
  const active=segments.filter(x=>x.trades>0);
  const persistence=active.length<3?'INSUFFICIENT_ACTIVE_WINDOWS':active.every(x=>x.state==='BUY')?'CONSISTENT_BUY':active.every(x=>x.state==='SELL')?'CONSISTENT_SELL':'MIXED';
  let cvd1h=null,cvdBarProofs=null,prior=bars.slice(-4);if(prior.length===4&&prior.every((x,i)=>barValid(x,asOf-(3-i)*Q))&&Array.isArray(tape.cvd1h)&&tape.cvd1h.length===4){
   const each=prior.map(x=>{const old=tape.rows.filter(t=>t.end===x.end);return old.length===1?forBar(xs,x,old[0]):null;});
   if(each.every(Boolean)){let delta=0;const values=each.map(x=>delta+=x.s.netVolume);if(values.every((x,i)=>finite(tape.cvd1h[i])&&Math.abs(x-tape.cvd1h[i])<=Math.max(each.slice(0,i+1).reduce((n,y)=>n+y.s.volume,0),1e-12)*1e-7)){cvd1h=values;cvdBarProofs=prior.map(x=>({end:x.end,proof:barProof(x)}));}}
  }
  // Prior 15m must reconcile independently; no new requests or synthetic ticks.
  const pb=bars.at(-2),po=tape.rows.filter(x=>x.end===asOf-Q);
  const prev=barValid(pb,asOf-Q)&&po.length===1?forBar(xs,pb,po[0]):null;
  const minuteTicks=a.filter(x=>x.ts>=asOf-60000),minute=stats(minuteTicks);
  const minuteOHLC=minuteTicks.length?{
   open:minuteTicks[0].p,close:minuteTicks.at(-1).p,
   high:Math.max(...minuteTicks.map(x=>x.p)),low:Math.min(...minuteTicks.map(x=>x.p)),
   openOrderUnambiguous:minuteTicks.every(x=>x.ts!==minuteTicks[0].ts||x.p===minuteTicks[0].p),
   closeOrderUnambiguous:minuteTicks.every(x=>x.ts!==minuteTicks.at(-1).ts||x.p===minuteTicks.at(-1).p)
  }:null;
  const comparison={previous:prev?{...prev.s,barProof:barProof(pb),end:pb.end,evidenceId:hash([market,pb.end,barProof(pb),prev.a.map(x=>[x.id,x.ts,x.p,x.q,x.side])])}:null,
   minute:{...minute,ohlc:minuteOHLC,start:asOf-60000,end:asOf,basis:'RECONCILED_15M_TAPE_SUBWINDOW_NOT_INDEPENDENT_1M_OHLC'}};
  // Exploratory relative large prints; never label a wallet, whale or signal.
  let largeTrade=null;if(a.length>=20){const amounts=a.map(x=>x.p*x.q).sort((x,y)=>x-y),m=(amounts[Math.floor((amounts.length-1)/2)]+amounts[Math.ceil((amounts.length-1)/2)])/2;
   const observed=a.filter(x=>x.p*x.q>=5*m),l=stats(observed);largeTrade={basis:'EXPLORATORY_5X_MEDIAN_MIN20',thresholdKRW:5*m,count:l.trades,buyTurnover:l.buyTurnover,sellTurnover:l.sellTurnover,share:l.turnover/s.turnover};}
  const absorptionPossible=s.buyShare<.5&&b.close>=b.open&&Math.min(b.open,b.close)-b.low>Math.abs(b.close-b.open);
  const proof=barProof(b),evidenceId=hash([POLICY,market,asOf,proof,a.map(x=>[x.id,x.ts,x.p,x.q,x.side])]);
  return {policy:POLICY,market,asOf,status:'VERIFIED_SHADOW',evidenceId,barProof:proof,latest:s,segments,persistence,cvd1h,cvdBarProofs,comparison,largeTrade,absorptionHint:absorptionPossible?'POSSIBLE_SELL_ABSORPTION_HYPOTHESIS':null,...safe};
 }catch{return fail('RAW_TRADE_VALIDATION_ERROR');}
}
export async function fetchFlowWithCommon({fetchFlow,normalizeTick,api,market,bars,guard,maxPages=3,asOf}){
 const ticks=[];let overflow=false;
 const tap=async(p,args)=>{const rows=await api(p,args);if(p==='v1/trades/ticks'&&args.market===market&&Array.isArray(rows)){if(ticks.length+rows.length>1500)overflow=true;else ticks.push(...rows);}return rows;};
 const tape=await fetchFlow(tap,market,bars,guard,maxPages);
 const common=overflow?no(market,asOf,'CAPTURE_OVERFLOW'):analyzeCommonTrade({market,bars,ticks,tape,asOf,normalizeTick});
 return {tape,common};
}
// Add a single shared diagnostic per attempted symbol; five branch refs refer to it.
// The existing compact feed explicitly selects fields and ignores these new shadow fields.
export function attachCommonFlowDiagnostics(result,source,archive){
 const by=new Map(source.results.map(r=>[r.symbol,r])),t=source.analysisAsOf;
 const counts={attempted:0,verified:0,unverified:0,notRequested:0,cvdInvalidated:0,reasons:{}};
 for(const row of result.report.rows){const original=by.get(row.symbol),e=original?.flow?.common;
  if(!e){counts.notRequested++;continue;}counts.attempted++;
  const last=archive.markets[row.symbol]?.['15m']?.at(-1),h=original.dataHealth?.find(v=>v.tf==='15m');
  let v=e;
  if(e.policy!==POLICY||e.market!==row.symbol||e.asOf!==t||!h?.sourceFresh||h.error||!h.latest||!barValid(last,t)||e.status==='VERIFIED_SHADOW'&&e.barProof!==barProof(last))v=no(row.symbol,t,'FINAL_SOURCE_IDENTITY_OR_QUALITY_MISMATCH');
  if(v.status==='VERIFIED_SHADOW'&&original.flow.tape?.status!=='VERIFIED')v=no(row.symbol,t,'FINAL_TAPE_NOT_VERIFIED');
  if(v.status==='VERIFIED_SHADOW'){counts.verified++;}else{counts.unverified++;counts.reasons[v.reason]=(counts.reasons[v.reason]??0)+1;}
  if(v.status==='VERIFIED_SHADOW'&&v.comparison?.previous){const prev=archive.markets[row.symbol]?.['15m']?.at(-2);if(!barValid(prev,t-Q)||v.comparison.previous.end!==t-Q||v.comparison.previous.barProof!==barProof(prev))v={...v,comparison:{...v.comparison,previous:null}};}
  // CVD is derived from four bars, not only the last bar. Never retain it
  // after a prior archived bar is repaired or replaced; current flow can survive.
  if(v.status==='VERIFIED_SHADOW'&&v.cvd1h!==null&&v.cvd1h!==undefined){
   const recent=archive.markets[row.symbol]?.['15m']?.slice(-4)??[];
   const same=Array.isArray(v.cvd1h)&&v.cvd1h.length===4&&v.cvd1h.every(finite)&&Array.isArray(v.cvdBarProofs)&&v.cvdBarProofs.length===4&&recent.length===4&&recent.every((b,i)=>barValid(b,t-(3-i)*Q)&&v.cvdBarProofs[i]?.end===b.end&&v.cvdBarProofs[i]?.proof===barProof(b));
   if(!same){counts.cvdInvalidated++;v={...v,cvd1h:null,cvdBarProofs:null,cvdQualityReason:'FINAL_CVD_BAR_PROVENANCE_MISMATCH'};}
  }
  row.commonTradeShadow=v;
  for(const kind of KINDS){const b=row.approvedBranches?.[kind];if(b)b.commonTradeShadowRef={status:v.status,evidenceId:v.evidenceId??null,asOf:t,entryAllowed:false,gradeOverride:false};}
 }
 result.report.commonTradeShadow={policy:POLICY,...counts,...safe};return result;
}

