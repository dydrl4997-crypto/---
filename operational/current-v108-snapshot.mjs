// Snapshot adapter: no network and no call to analyzeSymbol/legacy scoring.
// Takes trusted source health and bounded candle archive; keeps source/archival files immutable.
import {readFile,writeFile,mkdtemp,rm,rename} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';import {tmpdir} from 'node:os';import {pathToFileURL,fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
import {attachCommonFlowDiagnostics} from './common-trade-shadow-v108.mjs';
import {attachStrategyDiagnostics} from './strategy-integration-shadow-v108.mjs';
import {approvedGrades} from './approved-grades-v108.mjs';
import {decisionQuality,profileInput} from './core-quality-v108.mjs';
const here=dirname(fileURLToPath(import.meta.url)), Q=900000, DAY=86400000;
const safe={ordersEnabled:false,alertsEnabled:false,entryAllowed:false};
export function breakoutObservations(profiles){
  const breakout={};for(const [profile,v] of Object.entries(profiles)){
   const e=v.evidence??{},hasEvidence=typeof e.breakout15==='boolean'&&typeof e.retest15==='boolean';
   breakout[profile]={state:['UNVERIFIED','SEPARATE_MARKET'].includes(v.state)?'DATA_UNVERIFIED':v.state==='BLOCKED'?'RISK_BLOCKED':hasEvidence&&(e.breakout15||e.retest15)?'OBSERVED':v.state==='NO_SETUP'||hasEvidence?'NO_SETUP':'DATA_UNVERIFIED',breakout:e.breakout15===true,retest:e.retest15===true,volumeRecovery:e.volumeRecovery===true,entryAllowed:false};
  }
  return breakout;
}
export async function prepare(root,source,archive,prior=null,extra=null){
 const imp=p=>import(pathToFileURL(resolve(root,p)).href);
 const {boundary,inspectBars,units}=await imp('js/data-health.mjs');
 const {inspectPullback}=await imp('js/pullback-v901.mjs'),{inspectRebound}=await imp('js/rebound-v911.mjs'),{inspectMomentum}=await imp('js/momentum-v92.mjs');
 const {detectDivergences,dailySevenPercentMover,dailyVolatilityExpansion}=await imp('js/engine.mjs'); // shared indicators, never legacy analyzer
 const {surgePullback}=await imp('js/surge-pullback.mjs'),{sharedGapRow}=await imp('server/shared-gap-v110.mjs');
 const {buildReport:marketReport}=await imp('server/market-v106.mjs'),{dayStrength}=await imp('server/market-v106.mjs');
 const {analyzeContext}=await imp('js/exit-wave-v93.mjs'); // existing confirmed-wave and exit context only
 const t=source.analysisAsOf;let finish=source.finishedAt;
 if(!Number.isSafeInteger(t)||t%Q||!Number.isSafeInteger(finish)||finish<t||finish>=t+Q||source.slot!==t||source.version!=='8.9'||archive.schema!==1||archive.dataRevision!==source.dataRevision||!Number.isSafeInteger(archive.savedAt)||archive.savedAt<t||!['OK','PARTIAL'].includes(source.status)||!source.results?.length||source.results.length!==source.total||new Set(source.results.map(r=>r.symbol)).size!==source.total)throw Error('SOURCE_IDENTITY_OR_CUTOFF');
 const extraOK=extra?.version==='11.0-candidate-evidence'&&extra.status==='COMPLETE'&&extra.asOf===t&&Number.isSafeInteger(extra.finishedAt)&&extra.finishedAt>=finish&&extra.finishedAt<t+Q;
 if(extraOK)finish=extra.finishedAt;
 const full=source.metrics?.fullCoverage===true,rows=[],markets={},balanced=[],exitRows=[],sourceRows=[];
 for(const original of source.results){
  if(!/^KRW-[A-Z0-9]+$/.test(original.symbol))throw Error('INVALID_MARKET');
  let row=structuredClone(original);for(const key of ['tier','score','originalScore','strategy','entryReady','entryState','signal','grade','researchQuoteV110','researchTapeV110','researchFlowObservedAt','divergences','surge','dailyMover','day7History','day7PatternState','volatility'])delete row[key];row.entryAllowed=false;
  const sets={};for(const [tf,u] of Object.entries(units)){
   // Source counts preserved. Future candles may exist in persisted archive, never in analysis.
   const end=boundary(t,u),all=archive.markets?.[row.symbol]?.[tf]??[];
   sets[tf]=all.filter(b=>Number.isSafeInteger(b.end)&&b.end<=end).slice(-200);
   try{if(sets[tf].length)inspectBars(sets[tf],u,t,tf);}catch{sets[tf]=[];row.dataHealth=(row.dataHealth??[]).map(h=>h.tf===tf?{...h,sourceFresh:false,error:'ARCHIVE_VALIDATION_FAILED',latest:false}:h);}
  }
  if(extraOK){const e=extra.rows?.[row.symbol];if(e){row.researchQuoteV110=e.quote;if(Number.isSafeInteger(e.flowObservedAt)&&t<=e.flowObservedAt&&e.flowObservedAt<=finish){row.researchTapeV110=e.tape;row.researchFlowObservedAt=e.flowObservedAt;}}}
  row=sharedGapRow(row,sets);const fresh=tf=>{const h=row.dataHealth?.find(x=>x.tf===tf);return h?.sourceFresh===true&&!h.error&&h.latest===true&&row.candleEnds?.[tf]===boundary(t,units[tf])&&sets[tf].at(-1)?.end===boundary(t,units[tf])};
  const m=sets['15m'],mid=boundary(t,1440),tod=m.filter(b=>b.time>=mid),yest=m.filter(b=>b.time>=mid-DAY&&b.end<=mid);const seq=(a,start,n)=>a.length===n&&a.every((b,i)=>b.time===start+i*Q&&b.end===b.time+Q&&b.volume>0&&b.turnover>0);
  const day=fresh('15m')&&tod.length&&seq(tod,mid,(t-mid)/Q)?dailySevenPercentMover(m):{verified:false,qualified:false};
  const prev=fresh('15m')&&seq(yest,mid-DAY,96)?dailySevenPercentMover(yest):{verified:false,qualified:false};
  const vol=day.verified&&seq(yest,mid-DAY,96)?dailyVolatilityExpansion(m):{verified:false};
  row.divergences=['15m','1h','4h'].flatMap(tf=>fresh(tf)?detectDivergences(sets[tf],tf):[]).filter(x=>x.confirmed===true&&x.time<t);
  row.specialResearch={currentDay7:day,previousDay7:prev,surge:day.verified&&day.qualified?surgePullback(m,day):{discovered:false,stage:'UNVERIFIED_OR_NOT_APPLICABLE'},volatility:vol,checkpoint0015:t-mid===Q?'CURRENT_AND_PREVIOUS_DAY_SEPARATE_OBSERVATION':'NOT_SLOT',entryOverride:false};
  const branches={},quality=source.qualityPolicy==='V108_RECENT_CORE_V1'?decisionQuality(row,sets,t):null;
  for(const [k,fn] of Object.entries({PULLBACK:inspectPullback,REBOUND:inspectRebound,MOMENTUM:inspectMomentum})){
   const input=quality?profileInput(row,sets,k,t,quality):row;
   branches[k]=Object.fromEntries(['sensitive','balanced','conservative'].map(p=>[p,fn(input,sets,t,p)]));
  }
  // Independent output for existing breakout evidence (not a new grade or order gate).
  row.specialResearch.breakout=breakoutObservations(branches.MOMENTUM);
  const bb=Object.fromEntries(Object.entries(branches).map(([k,v])=>[k,v.balanced]));const states=Object.values(bb).map(b=>b.state);const st=states.includes('REVIEW_SHADOW')?'REVIEW_SHADOW':states.includes('PREPARING')?'PREPARING':states.includes('DISCOVERED')?'DISCOVERED':states.includes('WATCH_RISK')?'WATCH_RISK':states.includes('WATCH_RECLAIM')?'WATCH_RECLAIM':states.every(x=>x==='NO_SETUP')?'NO_SETUP':'UNVERIFIED_OR_SEPARATE';
  balanced.push({symbol:row.symbol,asOf:t,state:st,branches:bb,...safe});markets[row.symbol]=sets;sourceRows.push(row);exitRows.push(analyzeContext(row,sets,t));rows.push({source:row,sets,branches});
 }
 // Existing market module only receives fresh current strategy data via its validated report interface; no V94 scanner execution.
 const market=marketReport({...source,results:sourceRows,finishedAt:finish},{...archive,markets},{version:'9.4-shadow',asOf:t,total:source.total,mode:'RESEARCH_ONLY',ordersEnabled:false,alertsEnabled:false,sourceStatus:source.status,sourceComplete:full,errors:[],profiles:{balanced:{rows:balanced}}},prior?.marketState??null);
 const {rows:marketRows,dayCohort,leaders,state:marketState,...marketSummary}=market;
 return {asOf:t,finishedAt:finish,fullMarketCoverage:full,rows,market:{...marketSummary,leaders,dayCohort:dayCohort.map(({branches,...q})=>q),source:'V106_DESCRIPTIVE_CURRENT_PROFILE_ADAPTER'},marketState,exitContext:{asOf:t,rows:exitRows,ordersEnabled:false,alertsEnabled:false},legacyScannerUsed:false,...safe};
}
export async function run(root,source,archive,output,prior=null,extra=null,positions=null){
 const batch=await prepare(root,source,archive,prior,extra),dir=await mkdtemp(join(tmpdir(),'dark-v108-'));
 try{const inPath=join(dir,'input.json'),outPath=join(dir,'output.json'),priorPath=join(dir,'prior.json');await writeFile(inPath,JSON.stringify(batch));if(prior)await writeFile(priorPath,JSON.stringify(prior));
  const ret=spawnSync('python3',[join(here,'current-v108-research.py'),root,inPath,outPath,...(prior?['--previous',priorPath]:[])],{stdio:'inherit'});if(ret.status!==0)throw Error('CURRENT_RESEARCH_FAILED');
  const minuteComparison=new Map();const result=attachStrategyDiagnostics(attachCommonFlowDiagnostics(approvedGrades(batch,JSON.parse(await readFile(outPath,'utf8')),prior,minuteComparison),source,archive),batch,minuteComparison);const {buildPositionReview}=await import(pathToFileURL(resolve(root,'server/position-review-v115.mjs')).href);
  // Position rotation must use only current A/B review gate; never B- or risk-blocked B.
  const reviewed={asOf:batch.asOf,sourceComplete:batch.fullMarketCoverage,ordersEnabled:false,alertsEnabled:false,rows:result.report.rows.map(r=>({symbol:r.symbol,branches:Object.fromEntries(Object.entries(r.branches).filter(([,b])=>b.review&&['A','B'].includes(b.currentValidGrade)).map(([k,b])=>[k,{corePass:b.corePass,policies:[b.review],hard:b.sourceHard,executionGates:b.executionGates,quotePlan:b.quotePlan}]))}))};
  result.report.positionContext=buildPositionReview({...source,finishedAt:batch.finishedAt},batch.exitContext,reviewed,positions);
  // One atomic compact bundle; raw ephemeral input deleted. State and report cannot become mismatched.
  const tmp=output+'.tmp';await writeFile(tmp,JSON.stringify(result),{flag:'wx'});await rename(tmp,output);return result;
 }finally{await rm(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [root,sourceDir,out,previous='-',extra='-',positions='-']=process.argv.slice(2);if(!root||!sourceDir||!out)throw Error('usage: current-v108-snapshot.mjs SCANNER_ROOT SOURCE_DIR OUTPUT [PREVIOUS_BUNDLE|-] [EXTRA_EVIDENCE|-] [EXPLICIT_POSITIONS|-]');
 const read=p=>readFile(p,'utf8').then(JSON.parse);const result=await run(root,await read(join(sourceDir,'latest.json')),await read(join(sourceDir,'candles.json')),out,previous==='-'?null:(await read(previous)).tracking,extra==='-'?null:await read(extra),positions==='-'?null:await read(positions));console.log('DARK_CURRENT_UNIFIED '+JSON.stringify({scope:result.report.scope,counts:result.report.counts,market:result.report.market.decision,positions:result.report.positionContext.inputStatus,legacyScannerUsed:false}));
}

