// Existing approved grades/tracking/feed are immutable; one shared diagnostic per market.
// L02/03 bottom geometry; L04/05 and L06 use only verified common L01 evidence.
import {reviewBottoms,routeBottomReview} from './pullback-bottom-review.mjs';
import {inspectCompression} from './momentum-compression-research.mjs';
import {crossCheckMinute} from './minute-cross-check-shadow-v108.mjs';
import {dailyPathQuality} from './daily-path-quality-shadow-v108.mjs';
import {decisionQuality} from './core-quality-v108.mjs';
export const KINDS=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'];
const POLICY='DARK_V108_STRATEGY_INTEGRATION_SHADOW_V1',Q=900000;
const SAFE={gradeOverride:false,entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
const ref={PULLBACK:'PULLBACK',SURGE_PULLBACK:'PULLBACK',REBOUND:'REBOUND',BREAKOUT:'MOMENTUM',MOMENTUM:'MOMENTUM'};
const valid=x=>typeof x==='number'&&Number.isFinite(x);
const status=(state,reason)=>({state,reason,...SAFE});
export function flowComparison(e,minute,t,proof=null){
 if(e?.status!=='VERIFIED_SHADOW'||e.asOf!==t)return null;
 const c=e.latest,p=e.comparison?.previous,m=e.comparison?.minute;
 if(!c||!p||!m||p.end!==t-Q||m.end!==t||m.start!==t-60000||![c,p,m].every(x=>valid(x.buyTurnover)&&valid(x.sellTurnover)&&valid(x.turnover)&&x.turnover>0&&valid(x.buyShare)))return null;
 const cross=crossCheckMinute(e,minute,proof,t);
 return {evidenceId:e.evidenceId,priorEvidenceId:p.evidenceId,basis:m.basis,
  buyShare:c.buyShare,priorBuyShare:p.buyShare,shareChange:c.buyShare-p.buyShare,
  bidUp:c.buyTurnover>p.buyTurnover,askDown:c.sellTurnover<p.sellTurnover,askUp:c.sellTurnover>p.sellTurnover,
  buyTurnover:c.buyTurnover,priorBuyTurnover:p.buyTurnover,sellTurnover:c.sellTurnover,priorSellTurnover:p.sellTurnover,
  activityRatio:c.turnover/p.turnover,minuteBuyShare:m.buyShare,minuteTurnover:m.turnover,minuteBelowWindowAverage:m.turnover<c.turnover/15,
  minuteOHLCStatus:cross.status,minuteCrossCheck:cross};
}
export function routeFlow(k,b,geom,f,ready,compression){
 if(!ready)return status('UNVERIFIED','CORE_OR_SCOPE_UNVERIFIED');
 if(!b||!b.facts)return status('UNVERIFIED','BASELINE_UNVERIFIED');
 if(['RISK_BLOCKED','INVALIDATED','LIQUIDITY_FILTER'].includes(b.status)||b.hard?.length)return status('RISK_RECHECK','BASELINE_RISK');
 if(!f)return status('UNVERIFIED','PRIOR_OR_CURRENT_OR_MINUTE_TAPE_UNVERIFIED');
 if(f.minuteOHLCStatus!=='SEPARATE_1M_AGGREGATE_RECONCILED')return status('UNVERIFIED','SEPARATE_1M_AGGREGATE_UNVERIFIED');
 if(f.shareChange>=.1-1e-12&&!f.bidUp)return status('MIXED_FLOW_REVIEW','SHARE_UP_ABSOLUTE_BID_NOT_UP');
 if(k==='REBOUND'&&f.askUp)return status('MIXED_FLOW_REVIEW','REBOUND_ASK_TURNOVER_INCREASED');
 if(k==='BREAKOUT'&&geom?.retest===true&&geom?.breakout!==true)return status('RETEST_REVIEW','RETEST_NOT_FRESH_BREAKOUT');
 if(!Object.values(b.facts).every(x=>x===true))return status('CONTEXT_RECHECK','BASELINE_GEOMETRY_NOT_CONFIRMED');
 if(!geom&&k!=='MOMENTUM')return status('UNVERIFIED','PRICE_GEOMETRY_UNVERIFIED');
 if(geom?.supportLoss===true||geom?.resistanceFailure===true&&k==='BREAKOUT')return status('RISK_RECHECK','PRICE_STRUCTURE_FAILURE');
 if(['PULLBACK','SURGE_PULLBACK','REBOUND'].includes(k)&&!(geom?.reclaim===true||geom?.defended===true))return status('CONTEXT_RECHECK','SUPPORT_RECLAIM_OR_DEFENSE_REQUIRED');
 if(k==='BREAKOUT'&&geom?.breakout!==true)return status('CONTEXT_RECHECK','FRESH_BREAKOUT_NOT_CONFIRMED');
 if(k==='MOMENTUM'&&compression?.status!=='BREAKOUT_RESEARCH')return status('CONTEXT_RECHECK','COMPRESSION_BREAKOUT_NOT_CONFIRMED');
 const common=f.buyShare>=.55&&f.shareChange>=.1-1e-12&&f.bidUp&&f.minuteBuyShare>=.5&&!f.minuteBelowWindowAverage;
 const distinct=k==='PULLBACK'?f.priorBuyShare<=.5&&f.askDown:k==='SURGE_PULLBACK'?f.priorBuyShare<=.5&&f.askDown&&f.activityRatio>=1.2:k==='REBOUND'?f.priorBuyShare<=.4&&!f.askUp:f.activityRatio>=1.2;
 if(!common||!distinct)return status('FLOW_NOT_CONFIRMED','FLOW_HYPOTHESIS_NOT_MET');
 return {...status('SUPPORTS_RESEARCH','ONE_ACTUAL_TRADE_FLOW_FAMILY'),evidenceFamilies:['ACTUAL_TRADE_FLOW']};
}
export function attachStrategyDiagnostics(result,batch){
 const by=new Map(batch.rows.map(x=>[x.source.symbol,x])),t=batch.asOf;
 const counts=Object.fromEntries(KINDS.map(k=>[k,{}])),bottomCounts={PULLBACK:{},SURGE_PULLBACK:{}},compressionCounts={},dailyPathCounts={};
 const increment=(o,k)=>o[k]=(o[k]??0)+1;
 for(const row of result.report.rows){
  const x=by.get(row.symbol);if(!x)throw Error('STRATEGY_INTEGRATION_SOURCE_MISSING');
  const {source,sets}=x,q=decisionQuality(source,sets,t);
  const bottom=reviewBottoms({frames:sets,source,quality:q,asOf:t});
  const compression=inspectCompression(source,sets,t),flow=flowComparison(row.commonTradeShadow,source.approvedMinute,t,source.approvedMinuteProof);
  increment(compressionCounts,compression.status);
  const dailyPath=dailyPathQuality(source,sets['15m'],t);increment(dailyPathCounts,dailyPath.reason);
  const scope=source.marketWarning==='NONE'&&['OK','PARTIAL','QUALIFIED'].includes(source.dataStatus)&&source.initialTicker?.status==='FRESH'&&source.turnover24h>=3e8;
  const routes={};
  for(const k of KINDS){
   const b=row.approvedBranches[k],ready=scope&&q.strategies[ref[k]]?.state==='REAL_WINDOW_READY'&&q.frames['1h']?.state==='REAL_WINDOW_READY'&&q.frames['4h']?.state==='REAL_WINDOW_READY';
   const f=routeFlow(k,b,row.context?.geometry,flow,ready,compression);
   const pattern=['PULLBACK','SURGE_PULLBACK'].includes(k)?routeBottomReview(k,bottom,b,source,sets['15m']?.at(-1)):null;
   if(pattern)increment(bottomCounts[k],pattern.state);
   increment(counts[k],f.state);
   routes[k]={baselineGrade:b?.grade??null,baselineStatus:b?.status??null,sharedLegacyProfile:ref[k],profileStates:Object.fromEntries(Object.entries(b?.profiles??{}).map(([p,v])=>[p,v.state])),coreState:q.strategies[ref[k]]?.state??'CORE_UNVERIFIED',aux30m:q.frames['30m']?.state??null,flow:f,bottom:pattern,compressionRef:k==='MOMENTUM'?compression.status:null,...SAFE};
  }
  row.strategyIntegrationShadow={policy:POLICY,asOf:t,bottom,compression,flow,dailyPath,routes,existingEvidenceRefs:['context.earlyStrengthResearch','context.dipReclaimResearch','context.geometry','context.wave','context.divergences'],...SAFE};
 }
 result.report.strategyIntegrationShadow={policy:POLICY,scope:result.report.rows.length,flowStates:counts,bottomStates:bottomCounts,compressionStates:compressionCounts,dailyPathReasons:dailyPathCounts,actualPerformanceVerified:false,...SAFE};
 return result;
}
