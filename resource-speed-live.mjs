import {resolve,join,dirname} from 'node:path';import {pathToFileURL} from 'node:url';import {mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {candidatePass} from '/root/engine/operational/candidate-pass-v108.mjs';
import {seedResearch} from '/root/engine/operational/research-seed-v108.mjs';
import {summarizeCore} from '/root/engine/operational/core-quality-v108.mjs';
import {recoveryPlan,trackingBudget} from '/root/engine/operational/daily-v108-recovery.mjs';
import {resourceAdapter} from './resource-integration.mjs';import {openCache} from './resource-cache.mjs';import {verify} from './web2.mjs';import {compact} from '/root/engine/operational/daily-v108-compact.mjs';import {auditBatch,summarizeDiscovery,summarizeFrameQuality} from '/root/engine/operational/v108-data-quality.mjs';import {Q,slotPlan,marketUniverse,trackPlan,pack} from '/root/engine/operational/daily-v108-session.mjs';
const root=resolve(process.argv[2]),out=resolve(process.argv[3]),priorDir=resolve(process.argv[4]),mode=process.argv[5]??'FULL_TEST',imp=p=>import(pathToFileURL(resolve(root,p)).href);
import {enoughTimeForOptional} from './speed-budget.mjs';
const phaseLog=(stage,t,details={})=>console.log('DARK_SPEED_PHASE '+JSON.stringify({stage,ms:Date.now()-t,rssMiB:Math.round(process.memoryUsage().rss/1048576),...details}));
const read=async p=>{try{return JSON.parse(await readFile(join(priorDir,p),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}};
let adapter=null,cache=null,staged=null;
async function main(){
 if(!['FULL_TEST','SCHEDULED','SCHEDULED_RECOVERY','FULL_MANUAL','TRACK_TEST','SCHEDULED_FULL','SCHEDULED_TRACK'].includes(mode))throw Error('MODE');
 let prior=await read('session.json');const priorState=await read('state.json');if(!!prior!==!!priorState||prior&&prior.asOf!==priorState.asOf)throw Error('PRIOR_STATE_MISMATCH');
 const {makeApiV83}=await imp('server/trade-api-v83.mjs'),{paceApi}=await imp('server/stability-v81.mjs');const api=paceApi(makeApiV83(),undefined,200);
 let now=Date.now(),phase=now%Q,recovery=null,slot,plan,kind;
 if(mode==='SCHEDULED_RECOVERY'){
  // A delayed job chooses an actual fully closed cutoff, never backdates a missed slot.
  for(let attempts=0;attempts<4;attempts++){
   recovery=recoveryPlan(Date.now(),prior);
   console.log('DARK_SCHEDULE_RECOVERY '+JSON.stringify(recovery));
   if(recovery.action==='SKIP')return;
   if(recovery.action==='RUN')break;
   await new Promise(r=>setTimeout(r,Math.max(1,recovery.waitUntil-Date.now())));
  }
  if(recovery?.action!=='RUN')throw Error('RECOVERY_WINDOW_UNAVAILABLE');
  slot=recovery.slot;plan=slotPlan(slot);kind=recovery.kind;
  if(kind==='TRACK'){
   let budget=null;try{budget=JSON.parse(await readFile(join(dirname(priorDir),'daily-v108-budget.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
   if(!trackingBudget(budget,plan.day)){console.log('DARK_DAILY_TRACK_BUDGET_SKIP');return;}
  }
 }else{
  if(['SCHEDULED','SCHEDULED_FULL','SCHEDULED_TRACK'].includes(mode)){if(phase<61000)await new Promise(r=>setTimeout(r,61000-phase));if(Date.now()%Q>180000)throw Error('LATE_SCHEDULE_NO_WRONG_SLOT');}
  else if(phase<61000)await new Promise(r=>setTimeout(r,61000-phase));else if(phase>180000)await new Promise(r=>setTimeout(r,Q-phase+61000));
  slot=Math.floor(Date.now()/Q)*Q;plan=slotPlan(slot);kind=mode==='SCHEDULED_FULL'||mode.startsWith('FULL')?'FULL':mode==='SCHEDULED_TRACK'||mode==='TRACK_TEST'?'TRACK':plan.mode;
 }
 if(kind==='OFF'){console.log('DARK_DAILY_OFF');return;}if(prior?.asOf>=slot){console.log('DARK_DAILY_DUPLICATE_SLOT');return;}
 if(kind==='TRACK'&&prior&&!Array.isArray(prior.researchQueue)){try{prior=await seedResearch(prior,priorDir,slot);}catch(e){console.log('DARK_RESEARCH_SEED_SKIPPED '+String(e.message).slice(0,100));prior={...prior,researchQueue:[]};}}
 let calls=0,errors=0,halt=false;const bounded=async(p,args)=>{if(halt||calls>=2550||Date.now()>=slot+Q-15000)throw Error('DAILY_CAP_OR_TIME');if(!/^v1\/(market\/all|ticker|candles\/minutes\/(1|5|15|30|60|240)|trades\/ticks)$/.test(p))throw Error('ENDPOINT_DENIED');calls++;try{return await api(p,args);}catch(e){errors++;if(/HTTP\s*[_ ]?(429|503)/i.test(String(e.message)))halt=true;throw e;}};
 const all=marketUniverse(await bounded('v1/market/all',{isDetails:'true'})),records=[];
 for(let i=0;i<all.length;i+=45){const syms=all.slice(i,i+45).map(x=>x.market);let data,failed=null;try{data=await bounded('v1/ticker',{markets:syms.join(',')});}catch(e){if(halt)throw e;failed=String(e.message);}records.push(...auditBatch(syms,data,Date.now(),failed));}
 const quality=summarizeDiscovery(records,Date.now()),fresh=quality.fresh;
 const picked=kind==='FULL'?{selection:all.map(x=>({symbol:x.market,reason:x.market==='KRW-BTC'?'BTC_BENCHMARK':'ALL_LISTED_MARKETS'})),deferred:[]}:trackPlan(all,prior,fresh,slot);
 const selection=picked.selection,symbols=selection.map(x=>x.symbol),flowSymbols=selection.filter(x=>x.reason==='PREVIOUS_WATCH_RECHECK').map(x=>x.symbol).slice(0,3);
 // Freeze metadata: all symbols share the same immutable listing and candle cutoff.
 const collecting=Date.now();
 const useCache=process.env.DARK_RESOURCE_INCREMENTAL==='1';
 adapter=await resourceAdapter(root,'/root/engine/operational',{dedup:kind==='FULL',partition:true,incremental:useCache});
 const run=adapter.run;
 if(useCache){try{cache=await openCache('/root/dark-derived-candle-cache-v1');}catch(e){console.log('DARK_RESOURCE_CACHE_UNAVAILABLE '+e.message);}}
 const c=await adapter.collect(root,symbols,{...(cache&&kind==='TRACK'?{previousForMarket:(sym,t)=>cache.read(sym,t)}:{}),api:async(p,args)=>p==='v1/market/all'?all:bounded(p,args),flowSymbols,cap:2550,gapLimit:kind==='FULL'?24:12,gapPriority:[...new Set([...flowSymbols,...selection.filter(x=>x.reason==='SENSITIVE_RESEARCH_RECHECK').map(x=>x.symbol)])]});
 if(c.source.analysisAsOf!==slot||halt||Date.now()>=slot+Q-15000||c.source.results.length!==symbols.length||new Set(c.source.results.map(x=>x.symbol)).size!==symbols.length||c.source.results.some(x=>!symbols.includes(x.symbol)))throw Error('COLLECTION_INCOMPLETE');
 phaseLog('COLLECT',collecting,{scope:symbols.length,calls});
 if(cache&&Date.now()<slot+Q-180000){try{staged=await cache.stage(c.proof,symbols,()=>Date.now()<slot+Q-180000);}catch(e){console.log('DARK_RESOURCE_CACHE_STAGE_SKIPPED '+e.message);}}
 c.proof=null; // derived proof staged only; release raw duplicate before analysis
 c.source.qualityPolicy='V108_RECENT_CORE_V1';c.source.metrics.fullCoverage=kind==='FULL'&&symbols.length===all.length;c.source.metrics.requests=calls;c.source.metrics.requestErrors=errors;
 await mkdir(out,{recursive:true});const tmp=join(out,'transient.json'),extraTmp=join(out,'transient-enhanced.json'),validPrior=priorState&&slot-priorState.asOf<=24*3600000?priorState:null;
 const baseStart=Date.now();
 const base=await run(root,c.source,c.archive,tmp,validPrior);
 const baseMs=Date.now()-baseStart;
 phaseLog('BASE',baseStart,{remainingMs:slot+Q-Date.now()});
 const optionalStart=Date.now();
 const evidence=await candidatePass({root,source:c.source,archive:c.archive,base,api:bounded,analyze:s=>run(root,s,c.archive,extraTmp,validPrior),limit:kind==='FULL'?12:6,priorSymbols:prior?.candidates?.map(x=>x.symbol)??[],alreadyRequested:flowSymbols,canProbe:()=>enoughTimeForOptional({now:Date.now(),slot,baseMs,calls,halt})});
 phaseLog('OPTIONAL',optionalStart,{status:evidence.report.status,remainingMs:slot+Q-Date.now()});
 const result=evidence.result,finalSource=evidence.source;finalSource.metrics.requests=calls;finalSource.metrics.requestErrors=errors;
 const end=Date.now();if(end>=slot+Q)throw Error('ANALYSIS_SLOT_EXPIRED');
 const report=compact(result,finalSource,selection,{universe:all.length,fresh:fresh.length,unverified:quality.unverified,qualityCounts:quality.counts,stage:kind,selectionMode:kind==='FULL'?'ALL_LISTED_MARKETS':'FOCUSED_CANDIDATE_AND_LIGHT_SCREEN',allDetail:kind==='FULL',deferred:picked.deferred.length},{calls,errors,detail:c.stats,flowRequested:flowSymbols},process.env.GITHUB_RUN_ID??'local',process.env.DARK_ENGINE_COMMIT??'local',end);
 report.gapAudit=c.stats.gapAudit;report.coreQuality=summarizeCore(report.rows);report.candidateEvidence=evidence.report;report.researchSelected=selection.filter(x=>x.reason==='SENSITIVE_RESEARCH_RECHECK').length;report.quality=summarizeFrameQuality(report.rows);report.scheduleTarget=mode==='SCHEDULED_FULL'||mode==='SCHEDULED_TRACK'?kind:plan.mode;report.sessionMode=mode;if(recovery)report.scheduleRecovery={...recovery,trigger:process.env.DARK_SCHEDULE??null};const bundle=pack(report,prior);
 const state=result.tracking;state.marketState=null;state.branches=Object.fromEntries(Object.entries(state.branches).filter(([,v])=>v.lastGradeAt&&slot-v.lastGradeAt<=24*3600000));if(Buffer.byteLength(JSON.stringify(state))>4000000)throw Error('STATE_CAP');
 await writeFile(join(out,'index.json'),JSON.stringify(bundle.index));await writeFile(join(out,'session.json'),JSON.stringify(bundle.session));await writeFile(join(out,'state.json'),JSON.stringify(state));await mkdir(join(out,'pages'),{recursive:true});for(const [p,s] of Object.entries(bundle.pages))await writeFile(join(out,'pages',p),s);await rm(tmp,{force:true});await rm(extraTmp,{force:true});await rm(extraTmp+'.tmp',{force:true});
 if(staged){try{const v=await verify(out);if(v.d.asOf!==slot||v.d.fullMarketCoverage!==(kind==='FULL'))throw Error('CACHE_RESULT_SCOPE');console.log('DARK_RESOURCE_CACHE_COMMITTED '+JSON.stringify(await cache.commit(staged,v.d.asOf)));staged=null;}catch(e){console.log('DARK_RESOURCE_CACHE_COMMIT_SKIPPED '+e.message);}}
 console.log('DARK_RESOURCE_ROUTE '+JSON.stringify({kind,partition:kind==='FULL'&&symbols.length>60,incrementalEnabled:useCache,collectionModes:c.stats.modes,...adapter.stats()}));
 console.log('DARK_DAILY_ACTUAL '+JSON.stringify({runId:report.runId,asOf:slot,finishedAt:end,scope:report.scope,fullMarketCoverage:report.fullMarketCoverage,discovery:report.discovery,quality:report.quality,coreQuality:report.coreQuality,candidateEvidence:report.candidateEvidence,researchSelected:report.researchSelected,api:report.api,counts:report.counts,candidates:bundle.session.candidates.length,watch:bundle.session.candidates.slice(0,20),pages:bundle.index.pages.length,bytes:bundle.index.pages.reduce((n,p)=>n+p.bytes,0),stateBytes:Buffer.byteLength(JSON.stringify(state)),ordersEnabled:false,alertsEnabled:false}));
}
main().catch(e=>{console.error('DARK_DAILY_FAILED '+String(e.message).slice(0,180));process.exitCode=1;}).finally(async()=>{if(staged&&cache)await cache.discard(staged);if(adapter)await adapter.cleanup();}).catch(e=>{console.error('DARK_RESOURCE_CLEANUP '+e.message);process.exitCode=1;});

