// Read-only four-strategy diagnostic layer; existing five approved routes remain untouched.
// Common raw trade data is reconciled once, then used for separate diagnostics.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Q,hash,buildFlow,at,SAFE,HYPOTHESIS as H} from './trade-flow-research.mjs';
import {snapshotShadow} from './flow-v108-shadow-adapter.mjs';
import {reviewBottoms,routeBottomReview} from './pullback-bottom-review.mjs';
export const FOUR=Object.freeze(['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT']);
const REF=Object.freeze({PULLBACK:'PULLBACK',SURGE_PULLBACK:'PULLBACK',REBOUND:'REBOUND',BREAKOUT:'MOMENTUM'});
const QUALITY_HASH='4d2a06179130494293a724f5546d944aaa8f0b79d55a2d4f3663c1cfea1dbede';
const known=s=>['REAL_WINDOW_READY','NO_TRADE_OBSERVATION_ONLY'].includes(s);
const status=(s,reason)=>({state:s,reason});
export async function loadQuality(op){
 const p=resolve(op,'core-quality-v108.mjs');
 if(hash(await readFile(p))!==QUALITY_HASH)throw Error('FROZEN_QUALITY_HASH_MISMATCH');
 return (await import(pathToFileURL(p).href)).decisionQuality;
}
function flowFields(t){
 if(![t.current,t.previous,t.minute].every(w=>w?.status==='RECONCILED'&&w.metrics?.turnover>0))return null;
 const c=t.current.metrics,p=t.previous.metrics,m=t.minute.metrics;
 return {buyTurnover:c.buyTurnover,priorBuyTurnover:p.buyTurnover,sellTurnover:c.sellTurnover,priorSellTurnover:p.sellTurnover,buyShare:c.buyTurnoverShare,priorBuyShare:p.buyTurnoverShare,shareChange:c.buyTurnoverShare-p.buyTurnoverShare,bidUp:c.buyTurnover>p.buyTurnover,askDown:c.sellTurnover<p.sellTurnover,askUp:c.sellTurnover>p.sellTurnover,activityRatio:c.turnover/p.turnover,minuteBuyShare:m.buyTurnoverShare,minuteTurnover:m.turnover,minuteParticipation:m.turnover/c.turnover,minuteBelowWindowAverage:m.turnover<c.turnover/15};
}
function classify(k,row,f,quality,geom){
 if(row.baselineCandidate===null)return status('BASELINE_UNVERIFIED','ORIGINAL_DECISION_UNVERIFIED');
 if(row.baselineCandidate===false)return status('NO_BASELINE_CANDIDATE','NOT_A_NEW_SIGNAL');
 if(quality!=='REAL_WINDOW_READY')return status('UNVERIFIED','UPPER_OR_CORE_WINDOW_UNVERIFIED');
 if(!row.context.priceVerified)return status('UNVERIFIED','PRICE_OR_LIQUIDITY_UNVERIFIED');
 if(!f||row.overlay==='UNVERIFIED')return status('UNVERIFIED',row.reason);
 if(row.originalGrade!=='A')return status('PREPARATION_REVIEW','ORIGINAL_B_OR_BMINUS_NOT_CONFIRMED');
 if(row.reason==='PRICE_STRUCTURE_NOT_CONFIRMED')return status('STRUCTURE_RECHECK','ORIGINAL_GEOMETRY_NOT_CONFIRMED');
 // Never promote a single ratio: volume share and absolute BID must agree.
 if(f.shareChange>=H.buyShareIncrease-1e-12&&!f.bidUp)return status('MIXED_FLOW_REVIEW','SHARE_UP_ABSOLUTE_BID_NOT_UP');
 // A rebound in strong selling is not independently proven by buy share.
 if(k==='REBOUND'&&f.askUp)return status('MIXED_FLOW_REVIEW','REBOUND_ASK_TURNOVER_INCREASED');
 if(k==='BREAKOUT'&&geom==='RETEST')return status('RETEST_REVIEW','RETEST_NOT_FRESH_BREAKOUT');
 if(row.overlay==='SUPPORTS_RESEARCH'&&f.minuteBelowWindowAverage)return status('MIXED_FLOW_REVIEW','LAST_MINUTE_ACTIVITY_BELOW_WINDOW_AVERAGE');
 if(row.overlay==='SUPPORTS_RESEARCH')return status('SUPPORTS_RESEARCH','ONE_FLOW_EVIDENCE_FAMILY');
 return status('FLOW_NOT_CONFIRMED','ORIGINAL_FLOW_HYPOTHESIS_NOT_MET');
}
export function reviewFour({bundle,source,archive,market,raw,baselineProvenance,decisionQuality}){
 if(typeof decisionQuality!=='function')throw Error('ORIGINAL_QUALITY_REQUIRED');
 const t=(bundle.report??bundle).asOf;
 if(raw?.market!==market||raw.end!==t||raw.asOf!==undefined&&raw.asOf!==t)throw Error('RAW_MARKET_OR_CUTOFF');
 const built=buildFlow(raw),trade=at(built,t);
 const read=snapshotShadow({bundle,source,archive,market,trade,tradeSource:built.source,baselineProvenance});
 const s=source.results.find(x=>x.symbol===market),frames=archive.markets[market],r=(bundle.report??bundle).rows.find(x=>x.symbol===market),q=decisionQuality(s,frames,t);
 if(q.policy!=='V108_RECENT_CORE_V1')throw Error('ORIGINAL_QUALITY_POLICY');
 const f=read.crossReconciled?flowFields(trade):null;
 const geom=r.context?.geometry??{},g=geom.breakout===true?'BREAKOUT':geom.retest===true?'RETEST':null;
 const bs=Array.isArray(r.approvedBranches)?Object.fromEntries(r.approvedBranches.map(b=>[b.kind,b])):r.approvedBranches;
 const bottomPatterns=reviewBottoms({frames,source:s,quality:q,asOf:t});
 const rows=read.rows.filter(row=>FOUR.includes(row.strategy)).map(row=>{
  const k=row.strategy,b=bs[k],base=q.strategies[REF[k]]?.state;
  const quality=base==='REAL_WINDOW_READY'&&known(q.frames['1h']?.state)&&known(q.frames['4h']?.state)?base:'CORE_UNVERIFIED';
  const result=classify(k,row,f,quality,g);
  const profiles=b.profiles??{};
  return {strategy:k,originalGrade:row.originalGrade,firstGrade:row.firstGrade,baselineStatus:row.baselineStatus,originalOverlay:row.overlay,originalReason:row.reason,baselineCandidate:row.baselineCandidate,coreQualityRechecked:quality,thirtyMinuteAuxiliary:q.frames['30m']?.state??null,sharedLegacyProfile:REF[k],profiles:{sensitive:profiles.sensitive?.state??null,balanced:profiles.balanced?.state??null,conservative:profiles.conservative?.state??null},profileSignals:{sensitive:profiles.sensitive?.signals??null,balanced:profiles.balanced?.signals??null},structureMode:k==='BREAKOUT'?g:null,...(['PULLBACK','SURGE_PULLBACK'].includes(k)?{bottomPattern:routeBottomReview(k,bottomPatterns,b,s,frames['15m']?.at(-1))}:{}),priceFacts:row.context,...result,evidenceFamilies:result.state==='SUPPORTS_RESEARCH'?['ACTUAL_TRADE_FLOW']:[],...SAFE};
 });
 return {schema:'DARK_FOUR_STRATEGY_FLOW_REVIEW_V1',market,asOf:t,source:built.source,baselineProvenance,baselineInputHash:read.baselineInputHash,crossReconciled:read.crossReconciled,commonFlow:f,commonAggregations:1,bottomPatterns,rows,earlySurgeResearchFrozen:true,actualPerformanceVerified:false,wholeMarketRecallVerified:false,...SAFE};
}
export function summarizeReviews(reviews){
 const byStrategy=Object.fromEntries(FOUR.map(k=>[k,{total:0,grades:{},states:{},reasons:{}}])),seen=new Set();
 let sourceType=null;
 for(const x of reviews){
  if(x.schema!=='DARK_FOUR_STRATEGY_FLOW_REVIEW_V1'||x.ordersEnabled!==false||x.alertsEnabled!==false||x.entryAllowed!==false||x.rows.length!==4||!FOUR.every(k=>x.rows.filter(r=>r.strategy===k).length===1))throw Error('REVIEW_SCHEMA');
  if(sourceType!==null&&sourceType!==x.source)throw Error('MIXED_REVIEW_SOURCE');sourceType=x.source;
  const id=x.market+'|'+x.asOf;if(seen.has(id))throw Error('DUPLICATE_REVIEW');seen.add(id);
  for(const r of x.rows){
   if(r.entryAllowed!==false||r.ordersEnabled!==false||r.alertsEnabled!==false||r.grade!==null)throw Error('ROW_SAFETY');
   const o=byStrategy[r.strategy];o.total++;
   for(const [m,k] of [[o.grades,r.originalGrade??'UNRATED'],[o.states,r.state],[o.reasons,r.reason]])m[k]=(m[k]??0)+1;
  }
 }
 return {source:sourceType,count:reviews.length,byStrategy,conditionalDiagnosticsOnly:true,actualPerformanceVerified:false,...SAFE};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [op,bundlePath,sourcePath,archivePath,rawPath,market,out,baselineProvenance]=process.argv.slice(2);
 if(!baselineProvenance)throw Error('usage: node four-strategy-flow-review.mjs OP_DIR BUNDLE SOURCE ARCHIVE RAW MARKET OUT BASELINE_PROVENANCE');
 const read=async p=>JSON.parse(await readFile(p,'utf8'));
 const [bundle,source,archive,raw]=await Promise.all([bundlePath,sourcePath,archivePath,rawPath].map(read));
 const x=reviewFour({bundle,source,archive,market,raw,baselineProvenance,decisionQuality:await loadQuality(op)});
 await writeFile(out,JSON.stringify(x,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({market,asOf:x.asOf,crossReconciled:x.crossReconciled,productionChanged:false}));
}
