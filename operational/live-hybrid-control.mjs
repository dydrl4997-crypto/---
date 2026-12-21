// One-shot isolated real read-only Bithumb control. Never starts trading, publishing, or full scan.
// Historic prior B/B+ rows are controls, not current watch candidates.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {historicalControls,makePlan,STEP} from './hybrid-policy.mjs';
import {runScoped,scopeApi,trackSidecar} from './hybrid-track.mjs';
import {createHybridFeed} from './hybrid-feed.mjs';
import {collectQuotes} from './refresh-quotes.mjs';
import {createDashboard} from './dashboard.mjs';
const [root,feedPath,out]=process.argv.slice(2);
const load=n=>import(pathToFileURL(resolve(root,'server',n)).href);
const {scanV104,paceApi}=await load('stability-v104.mjs'),{makeApiV83}=await load('trade-api-v83.mjs'),{tickerSnapshot}=await load('evidence-v85.mjs');
const feed=JSON.parse(await readFile(feedPath,'utf8')),selected=historicalControls(feed),now=Date.now();
const summary={schema:'dark-hybrid-control-summary-v1',baselineRunId:feed.runId,baselineAsOf:feed.asOf,selectedControls:selected.length,ordersEnabled:false,alertsEnabled:false,providerWrites:false,productionPublished:false,execution:'HISTORICAL_CONTROLS_ONLY',originalCriteriaChanged:false};
await mkdir(out,{recursive:false});
try{
 const currentPlan=makePlan(feed,Math.floor(now/STEP)*STEP);
 summary.currentPlan=currentPlan.mode;summary.currentPlanReason=currentPlan.reason??null;
 if(!selected.length)throw Error('NO_HISTORICAL_CONTROL_AVAILABLE');
 if(Math.floor(now/STEP)*STEP+STEP-now<300000)await new Promise(r=>setTimeout(r,Math.floor(now/STEP)*STEP+STEP-now+65000));
 const slot=Math.floor(Date.now()/STEP)*STEP;
 const api=paceApi(makeApiV83(),undefined,150);
 const seen=await api('v1/market/all',{isDetails:'true'});
 summary.liveUniverse=seen.filter(r=>/^KRW-[A-Z0-9]+$/.test(r.market)).length;
 summary.controlsPresent=selected.filter(x=>seen.some(r=>r.market===x.symbol)).length;
 if(summary.controlsPresent!==selected.length)throw Error('HISTORICAL_CONTROL_NO_LONGER_LISTED');
 let raw;
 const result=await runScoped({selected,api,scan:async opts=>{raw=await scanV104(opts);summary.rawStatus=raw.status;summary.scan={scope:raw.total,valid:raw.valid,partial:raw.partial,invalid:raw.invalid,requests:raw.metrics.requests,requestErrors:raw.metrics.requestErrors,primaryCompleted:raw.metrics.primaryCompletedMarkets,elapsedMs:raw.metrics.elapsedMs};return raw;},scanOptions:{workers:2,budgetMs:240000,liveLimit:0,dailyLimit:2,targetedLimit:4,repairFrames:4,flowLimit:2,flowPages:4,tapeGapLimit:4,latestCheckLimit:2,originalSampleLimit:2}});
 if(result.coverage.asOf!==slot)throw Error('SLOT_CHANGED');
 const src=resolve(out,'private-source'),reports=resolve(out,'private-reports');await mkdir(src);
 await writeFile(resolve(src,'latest.json'),JSON.stringify(result.internal));
 await writeFile(resolve(src,'candles.json'),JSON.stringify({schema:1,version:'8.9',dataRevision:'10.4',savedAt:Date.now(),markets:result.archive,verified:result.verified}));
 const quote=await collectQuotes(result.internal,scopeApi(api,selected.map(x=>x.symbol)),tickerSnapshot);
 if(quote.status!=='COMPLETE')throw Error('QUOTE_REFRESH_EXPIRED');
 summary.quote={eligible:quote.eligible,requested:quote.quoteRequested,fresh:quote.quoteFresh,requests:quote.requests,errors:quote.errors.length};
 await writeFile(resolve(src,'candidate-evidence-v110.json'),JSON.stringify(quote));
 for(const args of [[resolve(root,'server/sync-pipeline-v112.py'),src,reports],[resolve('operational/p1-strategy-continuity.py'),src,reports]]){
  const proc=spawnSync('python3',args,{encoding:'utf8'});if(proc.status!==0)throw Error('UNCHANGED_PIPELINE_FAILED '+String(proc.stderr).slice(-500));console.log(proc.stdout.slice(-500));
 }
 const p1=JSON.parse(await readFile(resolve(reports,'p1-strategy-research.json'),'utf8'));
 const sidecar=trackSidecar({mode:'HISTORICAL_CONTROL',selected,slot,baselineRunId:feed.runId,baselineAsOf:feed.asOf},result.coverage,p1);
 const base=createDashboard(async()=>new Response(JSON.stringify(feed),{headers:{'content-type':'application/json'}}),Date.now);
 const adapter=createHybridFeed(base,async()=>sidecar,Date.now);
 const old=await adapter.fetch(new Request('https://local.invalid/api/integration-result'));const oldJson=await old.json();
 const side=await adapter.fetch(new Request('https://local.invalid/api/hybrid/status'));const sideJson=await side.json();
 if(side.status!==200||sideJson.status!=='HISTORICAL_CONTROL_ONLY'||sideJson.report.fullMarketAnalysis!==false||oldJson.report?.runId!==feed.runId)throw Error('LOCAL_FEED_SCOPE_OR_OLD_REPORT_GUARD');
 summary.slot=slot;summary.localConnection={oldRun:oldJson.report.runId,oldStatus:oldJson.status,controlStatus:sideJson.status};summary.p1Counts=p1.counts;summary.actualCurrentCandidateCount=null;summary.result='SCOPED_CONTROL_OK';
}catch(e){summary.result='BLOCKED_OR_FAILED';summary.reason=String(e.message).slice(0,800);process.exitCode=1}
finally{await writeFile(resolve(out,'summary.json'),JSON.stringify(summary));console.log('DARK_HYBRID_CONTROL '+JSON.stringify(summary))}
