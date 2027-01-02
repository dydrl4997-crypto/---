// Current V108 only. Add actual evidence to the same closed-candle snapshot, never relax grades.
import {captureMinuteProof} from './minute-cross-check-shadow-v108.mjs';
import {fetchFlowWithCommon} from './common-trade-shadow-v108.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const Q=900000,DAY=86400000,gradeRank={A:4,B:3,BMINUS:2,C:1};
const active=new Set(['PREPARING','DISCOVERED','WATCH_RISK','WATCH_RECLAIM','REVIEW_SHADOW']);
const blocked=new Set(['INVALIDATED','DATA_UNVERIFIED','NO_SETUP']);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const tapeOK=(r,slot)=>r.flow?.tape?.status==='VERIFIED'&&r.flow.tape.rows?.filter(x=>x.end===slot&&x.complete===true).length===1;
export function selectEvidenceTargets(source,archive,preliminary,{limit=12,priorSymbols=[],alreadyRequested=[]}={}){
 if(!Number.isInteger(limit)||limit<0||limit>12)throw Error('CANDIDATE_TAPE_CAP');
 const slot=source.analysisAsOf,by=new Map(source.results.map(x=>[x.symbol,x])),prior=new Set(priorSymbols),sent=new Set(alreadyRequested),out=[];
 for(const r of preliminary.rows){
  const b=by.get(r.symbol),m=archive.markets[r.symbol]?.['15m']??[],h=b?.dataHealth?.find(x=>x.tf==='15m');
  const approved=Object.values(r.approvedBranches??{}).some(x=>x.evidenceCandidate===true||['A','B','BMINUS'].includes(x.grade));
  if(!b||b.marketWarning!=='NONE'||!h?.sourceFresh||h.error||!h.latest||m.at(-1)?.end!==slot||b.dataStatus==='INVALID'||(!approved&&(sent.has(r.symbol)||tapeOK(b,slot))))continue;
  const lower=m.filter(x=>x.time>=slot-DAY&&x.end<=slot&&finite(x.turnover)&&x.turnover>0).reduce((v,x)=>v+x.turnover,0);
  if(!(b.turnover24h>=3e8||lower>=3e8))continue;
  const branches=Object.values(r.branches).filter(x=>!blocked.has(x.status)&&active.has(x.profiles?.balanced?.state)&&(x.corePass||gradeRank[x.currentGrade]||gradeRank[x.currentValidGrade]||prior.has(r.symbol)||['PRICE_STRUCTURE_AND_TRIGGER','VOLUME_AND_TURNOVER'].every(f=>x.families?.includes(f))));
  if(!branches.length&&!approved)continue;
  const rank=Math.max(approved?1450:0,...branches.map(x=>(x.corePass?1000:0)+(gradeRank[x.currentValidGrade]??gradeRank[x.currentGrade]??0)*100+(finite(x.score)?x.score:0)));
  out.push({symbol:r.symbol,rank:rank+(prior.has(r.symbol)?40:0),prior:prior.has(r.symbol),approved,grades:branches.map(x=>x.currentValidGrade??x.currentGrade??null)});
 }
 out.sort((a,b)=>b.rank-a.rank||a.symbol.localeCompare(b.symbol));return {selected:out.slice(0,limit),deferred:Math.max(0,out.length-limit),eligible:out.length};
}
// Compare actual 1m aggregates with the same actual closed 15m bar. A gap
// is never filled with an invented candle; inability to reconcile is explicit.
export function minuteEvidence(bars,bar,t){
 const no={status:'UNVERIFIED',asOf:t,entryAllowed:false};
 if(!bar||bar.end!==t||!Array.isArray(bars)||!bars.length||bars.length>15||new Set(bars.map(b=>b.time)).size!==bars.length||bars.some(b=>b.time<t-15*60000||b.end>t||b.end!==b.time+60000||b.volume<=0||b.turnover<=0))return no;
 const a=[...bars].sort((x,y)=>x.time-y.time),eq=(x,y)=>finite(x)&&finite(y)&&Math.abs(x-y)<=1e-7*Math.max(1,Math.abs(x),Math.abs(y)),sum=k=>a.reduce((n,b)=>n+b[k],0);
 if(!eq(a[0].open,bar.open)||!eq(a.at(-1).close,bar.close)||!eq(Math.max(...a.map(b=>b.high)),bar.high)||!eq(Math.min(...a.map(b=>b.low)),bar.low)||!eq(sum('volume'),bar.volume)||!eq(sum('turnover'),bar.turnover))return no;
 const z=a.slice(-3),recent=z.length===3&&z.every((b,i)=>b.end===t-(2-i)*60000);
 return {status:'RECONCILED',asOf:t,realMinutes:a.length,lastEnd:a.at(-1).end,state:recent&&z[2].close>z[0].close&&z[2].close>=z[1].close?'RECOVERY':recent?'NEUTRAL_OR_WEAK':'RECENT_MINUTES_MISSING',entryAllowed:false};
}
export async function enrichEvidence(root,{source,archive,preliminary,api,now=Date.now,limit=12,priorSymbols=[],alreadyRequested=[],canProbe=()=>true}){
 const imp=p=>import(pathToFileURL(resolve(root,p)).href),{fetchFlow,normalizeTick}=await imp('server/flow-v84.mjs'),{tickerSnapshot}=await imp('server/evidence-v85.mjs');
 const {requestClosed}=await imp('server/repair-v86.mjs');
 const slot=source.analysisAsOf,deadline=Math.min(slot+Q-90000,now()+45000),targets=selectEvidenceTargets(source,archive,preliminary,{limit,priorSymbols,alreadyRequested});
 const info={policy:'CURRENT_V108_CANDIDATE_EVIDENCE_V1',limit,eligible:targets.eligible,deferred:targets.deferred,requested:0,verified:0,buy:0,neutral:0,sell:0,unverified:0,quotes:0,quoteFresh:0,minuteRequested:0,minuteReconciled:0,calls:0,errors:0,entryAllowed:false,examples:[]};const changed=new Map(),by=new Map(source.results.map(x=>[x.symbol,x]));
 const guard=()=>{if(now()>=deadline||!canProbe())throw Error('선택 작업 시간 제한');};
 const call=async(p,a)=>{guard();info.calls++;try{return await api(p,a);}catch(e){info.errors++;throw e;}};
 for(const x of targets.selected){
  if(now()>=deadline-4000||!canProbe())break;
  const b=by.get(x.symbol),reused=tapeOK(b,slot)||alreadyRequested.includes(x.symbol);
  const observed=reused?{tape:b.flow?.tape??{status:'UNVERIFIED'},common:b.flow?.common}:await fetchFlowWithCommon({fetchFlow,normalizeTick,api:call,market:x.symbol,bars:archive.markets[x.symbol]['15m'],guard,maxPages:3,asOf:slot});
  const tape=observed.tape;info.requested++;const row={...b,flow:{...b.flow,tape,...(observed.common?{common:observed.common}:{})}};
  if((x.approved||source.qualityPolicy==='V108_RECENT_CORE_V1')&&now()<deadline-2500&&canProbe()){
   info.minuteRequested++;try{const bars=await requestClosed(call,x.symbol,1,slot,15,slot);const parent=archive.markets[x.symbol]['15m'].at(-1);row.approvedMinute=minuteEvidence(bars,parent,slot);row.approvedMinuteProof=captureMinuteProof(x.symbol,bars,parent,slot);if(row.approvedMinute.status==='RECONCILED')info.minuteReconciled++;}catch{row.approvedMinute={status:'UNVERIFIED',asOf:slot,entryAllowed:false};delete row.approvedMinuteProof;}
  }
  changed.set(x.symbol,row);
  const match=tape.rows?.filter(r=>r.end===slot&&r.complete===true)??[];
  const valid=tape.status==='VERIFIED'&&match.length===1&&finite(match[0].buyShare)&&match[0].buyShare>=0&&match[0].buyShare<=1;
  let side='UNVERIFIED';if(valid){info.verified++;side=match[0].buyShare>=.55?'BUY':match[0].buyShare<.45?'SELL':'NEUTRAL';info[side.toLowerCase()]++;}else info.unverified++;
  info.examples.push({symbol:x.symbol,side,pages:tape.pages??0,grades:x.grades});
 }
 if(changed.size&&now()<deadline&&canProbe()){
  const ids=[...changed.keys()];info.quotes=ids.length;
  try{
   const ts=await call('v1/ticker',{markets:ids.join(',')}),observedAt=now();
   for(const sym of ids){
    const matches=Array.isArray(ts)?ts.filter(t=>t?.market===sym):[],raw=matches.length===1?matches[0]:null;
    const q=tickerSnapshot(raw,observedAt,slot),r=changed.get(sym),v=raw?.acc_trade_price_24h;
    r.initialTicker=q;r.turnover24h=q.status==='FRESH'&&finite(v)&&v>=0?v:null;if(q.status==='FRESH')info.quoteFresh++;
   }
  }catch(e){for(const sym of ids){const r=changed.get(sym);r.initialTicker={status:'UNVERIFIED'};r.turnover24h=null;}}
 }
 info.unprobed=targets.selected.length-info.requested;
 const end=now();if(end>=slot+Q)throw Error('CANDIDATE_EVIDENCE_EXPIRED');
 return {source:{...source,finishedAt:end,results:source.results.map(r=>changed.get(r.symbol)??r)},info};
}
export function compareEvidence(before,after){
 const map=new Map(before.rows.map(r=>[r.symbol,r]));const diff=[];
 for(const r of after.rows)for(const [k,x] of Object.entries(r.branches)){const p=map.get(r.symbol)?.branches[k];if(!p)throw Error('EVIDENCE_COMPARE_SCOPE');if(p.currentValidGrade!==x.currentValidGrade||p.currentGrade!==x.currentGrade||p.review!==x.review||p.corePass!==x.corePass)diff.push({symbol:r.symbol,kind:k,from:p.currentValidGrade,to:x.currentValidGrade,fromObservation:p.currentGrade,toObservation:x.currentGrade,coreBefore:p.corePass,coreAfter:x.corePass,reviewBefore:p.review,reviewAfter:x.review});}
 return {before:before.counts,after:after.counts,changes:diff,entryAllowed:false};
}
