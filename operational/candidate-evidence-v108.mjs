// Current V108 only. Add actual evidence to the same closed-candle snapshot, never relax grades.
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
  if(!b||b.marketWarning!=='NONE'||!h?.sourceFresh||h.error||!h.latest||m.at(-1)?.end!==slot||b.dataStatus==='INVALID'||sent.has(r.symbol)||tapeOK(b,slot))continue;
  const lower=m.filter(x=>x.time>=slot-DAY&&x.end<=slot&&finite(x.turnover)&&x.turnover>0).reduce((v,x)=>v+x.turnover,0);
  if(!(b.turnover24h>=3e8||lower>=3e8))continue;
  const branches=Object.values(r.branches).filter(x=>!blocked.has(x.status)&&active.has(x.profiles?.balanced?.state)&&(x.corePass||gradeRank[x.currentGrade]||gradeRank[x.currentValidGrade]||prior.has(r.symbol)||['PRICE_STRUCTURE_AND_TRIGGER','VOLUME_AND_TURNOVER'].every(f=>x.families?.includes(f))));
  if(!branches.length)continue;
  const rank=Math.max(...branches.map(x=>(x.corePass?1000:0)+(gradeRank[x.currentValidGrade]??gradeRank[x.currentGrade]??0)*100+(finite(x.score)?x.score:0)));
  out.push({symbol:r.symbol,rank:rank+(prior.has(r.symbol)?40:0),prior:prior.has(r.symbol),grades:branches.map(x=>x.currentValidGrade??x.currentGrade??null)});
 }
 out.sort((a,b)=>b.rank-a.rank||a.symbol.localeCompare(b.symbol));return {selected:out.slice(0,limit),deferred:Math.max(0,out.length-limit),eligible:out.length};
}
export async function enrichEvidence(root,{source,archive,preliminary,api,now=Date.now,limit=12,priorSymbols=[],alreadyRequested=[],canProbe=()=>true}){
 const imp=p=>import(pathToFileURL(resolve(root,p)).href),{fetchFlow}=await imp('server/flow-v84.mjs'),{tickerSnapshot}=await imp('server/evidence-v85.mjs');
 const slot=source.analysisAsOf,deadline=Math.min(slot+Q-90000,now()+45000),targets=selectEvidenceTargets(source,archive,preliminary,{limit,priorSymbols,alreadyRequested});
 const info={policy:'CURRENT_V108_CANDIDATE_EVIDENCE_V1',limit,eligible:targets.eligible,deferred:targets.deferred,requested:0,verified:0,buy:0,neutral:0,sell:0,unverified:0,quotes:0,quoteFresh:0,calls:0,errors:0,entryAllowed:false,examples:[]};const changed=new Map(),by=new Map(source.results.map(x=>[x.symbol,x]));
 const guard=()=>{if(now()>=deadline||!canProbe())throw Error('선택 작업 시간 제한');};
 const call=async(p,a)=>{guard();info.calls++;try{return await api(p,a);}catch(e){info.errors++;throw e;}};
 for(const x of targets.selected){
  if(now()>=deadline-4000||!canProbe())break;
  const b=by.get(x.symbol),tape=await fetchFlow(call,x.symbol,archive.markets[x.symbol]['15m'],guard,3);
  info.requested++;const row={...b,flow:{...b.flow,tape}};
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
