// Sidecar only. Reads the existing V108 approved five-route output and same-cutoff archive.
// Does not execute scanner, generate grade, mutate source, place orders, or publish to UI.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Q,M,STRATEGIES,SAFE,hash,at,buildFlow,strategyObservations,compare} from './trade-flow-research.mjs';
import {replayAmpTape} from './amp-tape-capture.mjs';
import {inspectAt} from './amp-replay.mjs';
const POLICY='V108_APPROVED_FIVE_20261223',DAY=86400000;
const kinds=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'];
const mapKind=k=>k==='MOMENTUM'?'EARLY_SURGE':k;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const positive=n=>finite(n)&&n>0;
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),1e-12)*1e-7;
const grade=g=>[null,'A','B','BMINUS'].includes(g);
const digest=x=>hash(JSON.stringify(x));
const safe=x=>x?.entryAllowed===false&&x.ordersEnabled===false&&x.alertsEnabled===false;
const rawSafe=x=>x&&['entryAllowed','ordersEnabled','alertsEnabled'].every(k=>x[k]===undefined||x[k]===false);
function approved(row){
 const x=row.approvedBranches,bs=Array.isArray(x)?x:Object.entries(x??{}).map(([k,v])=>{if(k!==v.kind)throw Error('BRANCH_ID');return v;});
 if(bs.length!==5||new Set(bs.map(b=>b.kind)).size!==5||bs.some(b=>!kinds.includes(b.kind)||!grade(b.grade)||b.validGrade!==b.grade||!safe(b)||typeof b.evidenceCandidate!=='boolean'))throw Error('APPROVED_BRANCHES_REQUIRED');return bs;
}
function candle(b,step){
 return b&&Number.isSafeInteger(b.time)&&b.time%step===0&&b.end===b.time+step&&['open','high','low','close'].every(k=>positive(b[k]))&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&positive(b.volume)&&positive(b.turnover);
}
const allBool=(x,keys)=>keys.every(k=>typeof x?.[k]==='boolean');
function sameCandle(w,b){
 return w?.status==='RECONCILED'&&w.metrics&&w.ohlc&&w.start===b.time&&w.end===b.end&&near(w.metrics.volume,b.volume)&&near(w.metrics.turnover,b.turnover)&&['open','high','low','close'].every(k=>near(w.ohlc[k],b[k]));
}
const invalidStatus=new Set(['DATA_UNVERIFIED','INVALIDATED','LIQUIDITY_FILTER']);
function baselineState(b){
 if(b.grade!==null)return true;
 if(b.status==='DATA_UNVERIFIED'||b.coreQuality!=='REAL')return null;
 return false;
}
function derive({b,source,row,frames,t,priceOK,scopeOK}){
 const k=mapKind(b.kind),base=baselineState(b),ctx={asOf:t,baselineCandidate:base,priceVerified:false};
 if(base===null||!priceOK||!scopeOK||invalidStatus.has(b.status)||b.coreQuality!=='REAL')return ctx;
 ctx.priceVerified=true;
 if(base===false)return ctx;
 const f=b.facts??{},g=row.context?.geometry,z=frames['15m'].at(-1),prev=frames['15m'].at(-2);
 const last=z.close,up=z.close>prev.close;
 const support=g?.support?.level,resistance=g?.resistance?.level;
 const pivOK=p=>positive(p?.level)&&Number.isSafeInteger(p.confirmedAt)&&p.confirmedAt<=z.time;
 const supportKnown=pivOK(g?.support)&&allBool(g,['supportLoss','defended','reclaim']);
 const resistanceKnown=pivOK(g?.resistance)&&allBool(g,['breakout','retest']);
 const defended=supportKnown?last>=support&&!g.supportLoss:null;
 // Research hypothesis: reclamation OR defended support with rising close.
 // Does not claim actual reclaim when only defense is observed.
 const recovered=supportKnown?g.reclaim||g.defended&&up:null;
 const ext=r=>positive(r)?100*(last/r-1)<=8&&100*(last/prev.close-1)<=8:null;
 if(k==='PULLBACK'&&allBool(f,['trendSupport','pullbackStructure'])&&supportKnown)Object.assign(ctx,{supportHeld:f.trendSupport&&defended,reclaimed:f.pullbackStructure&&recovered});
 if(k==='SURGE_PULLBACK'&&allBool(f,['verifiedSurge','trendSupport','pullbackStructure'])){
  const s=source.specialResearch?.surge??row.context?.special?.surge;
  if(positive(s?.low)&&allBool(s,['discovered','trigger','chasing']))Object.assign(ctx,{priorSurge:f.verifiedSurge,supportHeld:f.trendSupport&&last>=s.low&&!s.chasing,reclaimed:f.pullbackStructure&&s.discovered&&s.trigger});
 }
 if(k==='REBOUND'&&allBool(f,['fourHourReversalContext','defendedLow','reversalStructure'])&&supportKnown)Object.assign(ctx,{higherTimeframeVerified:f.fourHourReversalContext,supportHeld:f.defendedLow&&defended,reclaimed:f.reversalStructure&&recovered});
 if(k==='BREAKOUT'&&allBool(f,['resistanceDefined','breakoutPreparation'])&&resistanceKnown)Object.assign(ctx,{confirmedBreakout:f.resistanceDefined&&f.breakoutPreparation&&(g.breakout||g.retest),aboveResistance:last>=resistance,notExtended:ext(resistance)});
 if(k==='EARLY_SURGE'&&allBool(f,['baseCompression','activityExpansion'])){
  // AMP price-research hypothesis applied as explicitly separate compression test.
  const p=inspectAt(frames,t);
  if(p.status!=='DATA_UNVERIFIED')Object.assign(ctx,{compressed:f.baseCompression&&p.compressed,notExtended:p.returnPct<=8&&p.extensionPct<=8});
 }
 return ctx;
}
export function snapshotShadow({bundle,source,archive,market,trade,tradeSource='SYNTHETIC',baselineProvenance='SYNTHETIC'}){
 const r=bundle?.report??bundle,t=r?.asOf;
 if(!['SYNTHETIC','BITHUMB_PUBLIC_RAW','USER_PROVIDED_RAW'].includes(tradeSource)||!['SYNTHETIC','USER_PROVIDED_V108_ARCHIVE'].includes(baselineProvenance)||(tradeSource==='SYNTHETIC')!==(baselineProvenance==='SYNTHETIC'))throw Error('TRADE_SOURCE_OR_MIXED_BASELINE');
 if(r?.approvedPolicy!==POLICY||!Number.isSafeInteger(t)||t%Q||!safe(r)||!rawSafe(source)||source.analysisAsOf!==t||source.slot!==t||!Number.isSafeInteger(source.finishedAt)||source.finishedAt<t||source.finishedAt>=t+Q||archive?.schema!==1||typeof source.dataRevision!=='string'||archive.dataRevision!==source.dataRevision||!Number.isSafeInteger(archive.savedAt)||archive.savedAt<t||!Array.isArray(r.rows)||!Array.isArray(source.results)||!/^KRW-[A-Z0-9]+$/.test(market)||trade?.market!==market||trade.asOf!==t||trade.source!==tradeSource)throw Error('SNAPSHOT_SCOPE_OR_CUTOFF');
 const rr=r.rows.filter(x=>x.symbol===market),sr=source.results.filter(x=>x.symbol===market);
 if(rr.length!==1||sr.length!==1)throw Error('MARKET_IDENTITY');
 const row=rr[0],s=sr[0],bs=approved(row),inputHash=digest({row,s,frames:archive.markets?.[market]});
 const frames={};
 for(const [tf,step] of Object.entries({'15m':Q,'30m':2*Q,'1h':4*Q,'4h':16*Q})){
  const bars=archive.markets?.[market]?.[tf]??[];
  // Fail closed on future candles, duplicate or misordered rows. Day boundary KST
  // for 4h can differ from UTC, so align by KST as in existing engine.
  const ok=Array.isArray(bars)&&bars.every((b,i)=>Number.isSafeInteger(b.time)&&(b.time+9*3600000)%step===0&&b.end===b.time+step&&b.end<=t&&(!i||b.time>=bars[i-1].end)&&['open','high','low','close'].every(k=>positive(b[k]))&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&positive(b.volume)&&positive(b.turnover));
  if(!ok)throw Error('ARCHIVE_SEQUENCE_OR_FUTURE');
  frames[tf]=bars;
 }
 const a=frames['15m'],recent=a.slice(-2),health=s.dataHealth?.find(h=>h.tf==='15m');
 const priceOK=recent.length===2&&recent[0].end===t-Q&&recent[1].end===t&&recent.every(b=>candle(b,Q))&&health?.sourceFresh===true&&!health?.error&&health.latest===true&&health.expected===t&&health.count===a.length;
 // Market warning and known turnover remain explicit and conservative in this
 // sidecar (a missing field must not become a passing baseline).
 const scopeOK=s.marketWarning==='NONE'&&['OK','PARTIAL','QUALIFIED'].includes(s.dataStatus)&&finite(s.turnover24h)&&s.turnover24h>=3e8;
 const cross=priceOK&&sameCandle(trade.current,recent[1])&&sameCandle(trade.previous,recent[0]);
 const effective=cross?trade:{...trade,current:{status:'UNVERIFIED',metrics:null},previous:{status:'UNVERIFIED',metrics:null},minute:{status:'UNVERIFIED',metrics:null}};
 const contexts={};for(const b of bs)contexts[mapKind(b.kind)]=derive({b,source:s,row,frames,t,priceOK,scopeOK});
 const research=strategyObservations(effective,contexts);
 const rows=bs.map(b=>{
  const strategy=mapKind(b.kind),obs=research.strategies[strategy],c=contexts[strategy];
  return {strategy,originalKind:b.kind,originalGrade:b.grade,firstGrade:b.firstGrade??null,baselineCandidate:c.baselineCandidate,baselineStatus:b.status,preTapeEvidenceCandidate:b.evidenceCandidate,originalPlan:b.plan??null,context:c,overlay:obs.state,reason:!cross&&c.baselineCandidate===true&&c.priceVerified?'BASELINE_15M_TAPE_NOT_RECONCILED':obs.reason,evidenceFamilies:obs.evidenceFamilies,...SAFE};
 });
 if(inputHash!==digest({row,s,frames:archive.markets?.[market]}))throw Error('BASELINE_MUTATION');
 return {schema:'V108_TRADE_FLOW_SHADOW_V1',market,asOf:t,baselineFinishedAt:source.finishedAt,earliestOutcomeStart:t+Q,source:tradeSource,baselineProvenance,scopeOK,priceOK,crossReconciled:!!cross,baselineInputHash:inputHash,rows,hindsightReconstruction:true,liveLeadTimeVerified:false,...SAFE};
}
// Fixed 4h evaluation horizon is a research comparison assumption only, not a
// trading recommendation. 15m next-open after slot is a proxy, not actual fill.
export function outcomeFor(row,start,bars,{horizonBars=16,costBps=null}={}){
 if(!Number.isSafeInteger(start)||start%Q||!Number.isInteger(horizonBars)||horizonBars<1||horizonBars>96||costBps!==null&&(!finite(costBps)||costBps<0||costBps>1000))throw Error('OUTCOME_CONFIG');
 const unknown=reason=>({outcome:null,reason,netReturnPct:null});
 const p=row.originalPlan;if(!positive(p?.stopTrigger)||!positive(p?.target1)||p.stopTrigger>=p.target1)return unknown('ORIGINAL_PLAN_UNAVAILABLE');
 if(!Array.isArray(bars)||bars.some((b,i)=>!candle(b,Q)||i&&b.time<bars[i-1].end))throw Error('OUTCOME_CANDLE_INVALID');
 const a=bars.filter(b=>b.time>=start&&b.time<start+horizonBars*Q),first=a[0];
 if(!first||first.time!==start)return unknown('OUTCOME_START_UNAVAILABLE');
 const entry=first.open;if(entry<=p.stopTrigger||entry>=p.target1)return unknown('OPEN_OUTSIDE_PLAN');
 const finish=(outcome,reason,px,b)=>({outcome,reason,entryProxy:entry,exitProxy:px,exitBarEnd:b.end,grossReturnPct:100*(px/entry-1),netReturnPct:costBps===null?null:100*(px/entry-1)-costBps/100,simulationOnly:true});
 for(let i=0;i<horizonBars;i++){
  const b=a[i];if(!b||b.time!==start+i*Q)return unknown('OUTCOME_GAP_OR_PENDING');
  // A gap beyond a barrier on a later bar uses its open, conservatively.
  if(b.open<=p.stopTrigger)return finish(false,'STOP_GAP',b.open,b);
  if(b.open>=p.target1)return finish(true,'TARGET_GAP',b.open,b);
  const hitStop=b.low<=p.stopTrigger,hitTarget=b.high>=p.target1;
  if(hitStop&&hitTarget)return unknown('SAME_BAR_ORDER_AMBIGUOUS');
  if(hitStop)return finish(false,'STOP_FIRST',p.stopTrigger,b);
  if(hitTarget)return finish(true,'TARGET_FIRST',p.target1,b);
 }
 return finish(false,'TARGET_NOT_REACHED_IN_HORIZON',a.at(-1).close,a.at(-1));
}
export function assessSnapshots(snapshots,outcomes,config={}){
 if(new Set(snapshots.map(x=>x.source==='SYNTHETIC')).size>1)throw Error('MIXED_SYNTHETIC_ACTUAL');
 const seen=new Set(),examples=[],detail=[],coverage={unknownBaseline:0,noBaselineCandidate:0,unknownOverlay:0,unknownOutcome:0,excludedPriorOverlap:0};
 const last=new Map();
 for(const s of [...snapshots].sort((a,b)=>a.asOf-b.asOf)){
  if(s.schema!=='V108_TRADE_FLOW_SHADOW_V1'||!safe(s)||!Array.isArray(s.rows)||s.rows.length!==5||!STRATEGIES.every(k=>s.rows.filter(r=>r.strategy===k).length===1))throw Error('SNAPSHOT_UNVERIFIED');
  for(const r of s.rows){
   const id=s.market+'|'+s.asOf+'|'+r.strategy;if(seen.has(id))throw Error('DUPLICATE_SNAPSHOT');seen.add(id);
   if(r.baselineCandidate===null){coverage.unknownBaseline++;continue;}
   // The existing strategy supplies plans only for graded candidates. Label
   // coverage is therefore conditional; universe-wide recall is not measurable.
   if(!r.baselineCandidate){coverage.noBaselineCandidate++;continue;}
   const key=s.market+'|'+r.strategy,prior=last.get(key);if(prior!==undefined&&s.asOf<prior){coverage.excludedPriorOverlap++;continue;}
   last.set(key,s.earliestOutcomeStart+(config.horizonBars??16)*Q);
   const y=outcomeFor(r,s.earliestOutcomeStart,outcomes[s.market]??[],config);
   if(r.overlay==='UNVERIFIED')coverage.unknownOverlay++;if(y.outcome===null)coverage.unknownOutcome++;
   examples.push({id,strategy:r.strategy,baselineCandidate:true,outcome:y.outcome,state:r.overlay});
   detail.push({id,overlay:r.overlay,...y});
  }
 }
 return {schema:'V108_TRADE_FLOW_SHADOW_COMPARISON_V1',sourceTypes:[...new Set(snapshots.map(x=>x.source))],coverage,comparison:compare(examples),detail,conditionalOnExistingCandidate:true,wholeMarketRecallVerified:false,liveImprovementVerified:false,config:{horizonBars:config.horizonBars??16,costBps:config.costBps??null},...SAFE};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [bundlePath,sourcePath,archivePath,rawPath,market,out,baselineProvenance]=process.argv.slice(2);if(!out||!baselineProvenance)throw Error('usage: node flow-v108-shadow-adapter.mjs BUNDLE SOURCE ARCHIVE RAW MARKET OUT BASELINE_PROVENANCE');
 const read=async p=>JSON.parse(await readFile(p,'utf8'));const [bundle,source,archive,raw]=await Promise.all([bundlePath,sourcePath,archivePath,rawPath].map(read));
 const t=(bundle.report??bundle).asOf;let trade,tradeSource;
 if(raw.schema==='AMP_TAPE_CAPTURE_V1'){const a=replayAmpTape(raw);trade=a.windows.find(w=>w.asOf===t);tradeSource=a.source;}
 else{const a=buildFlow(raw);trade=at(a,t);tradeSource=a.source;}
 if(!trade)throw Error('NO_SAME_CUTOFF_TAPE');
 const report=snapshotShadow({bundle,source,archive,market,trade,tradeSource,baselineProvenance});await writeFile(out,JSON.stringify(report)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({market,asOf:t,crossReconciled:report.crossReconciled,productionChanged:false}));
}
