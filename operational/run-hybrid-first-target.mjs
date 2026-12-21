// One adjacent live target slot from an exact, independently verified private baseline.
// No public artifacts or upload. Operator must use private runtime; production not activated.
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {makePlan,STEP} from './hybrid-policy.mjs';
import {runScoped,scopeApi,trackSidecar} from './hybrid-track.mjs';
import {verifyReceipt,boot,compareArchive} from './state-continuity.mjs';
import {collectQuotes} from './refresh-quotes.mjs';
export function requireFirstTarget(feed,clock=Date.now){
 const slot=Math.floor(clock()/STEP)*STEP,plan=makePlan(feed,slot);
 if(plan.mode!=='TRACK')throw Error('TARGET_BASELINE_NOT_CURRENT '+(plan.reason??plan.mode));
 if(slot!==feed.asOf+STEP)throw Error('FIRST_TARGET_REQUIRES_ADJACENT_FULL_BASELINE');
 if(clock()<slot+60000||clock()>slot+180000)throw Error('TARGET_START_WINDOW_MISSED');
 if(!feed.stateReceipt||feed.stateReceipt.runId!==feed.runId||feed.stateReceipt.asOf!==feed.asOf)throw Error('STATE_RECEIPT_REQUIRED');
 return plan;
}
async function main(){
 const [root,feedPath,statePath,out]=process.argv.slice(2);
 if(!root||!feedPath||!statePath||!out)throw Error('USAGE: SCANNER PRIVATE_BASELINE_REPORT PRIVATE_STATE OUTPUT');
 const feed=JSON.parse(await readFile(feedPath,'utf8')),plan=requireFirstTarget(feed);
 // Check actual state receipt before any exchange request. No empty-state fallback.
 const state=await verifyReceipt(statePath,feed.stateReceipt);
 if(state.runId!==feed.runId||state.asOf!==feed.asOf||state.tracking?.p1?.asOf!==feed.asOf)throw Error('PRIVATE_BASELINE_TRACKING_MISMATCH');
 const local=n=>fileURLToPath(new URL(n,import.meta.url)),load=n=>import(pathToFileURL(resolve(root,'server',n)).href);
 const {scanV104,paceApi}=await load('stability-v104.mjs'),{makeApiV83}=await load('trade-api-v83.mjs'),{tickerSnapshot}=await load('evidence-v85.mjs'),{sameBar}=await load('quality-v104.mjs');
 const {inspectBars}=await import(pathToFileURL(resolve(root,'js/data-health.mjs')).href);
 const prior=await boot({reportFile:feedPath,stateFile:statePath,slot:plan.slot,inspectBars});
 if(prior.mode!=='RESTORED')throw Error('BASELINE_RESTORE_REQUIRED');
 // No grade invented for empty candidates; no request cost beyond verified prerequisites.
 if(!plan.selected.length){await mkdir(out,{mode:0o700});await writeFile(resolve(out,'status.json'),JSON.stringify({status:'NO_VERIFIED_BASELINE_CANDIDATES',slot:plan.slot,fullMarketAnalysis:false,ordersEnabled:false,alertsEnabled:false}),{flag:'wx',mode:0o600});return}
 if(requireFirstTarget(feed).slot!==plan.slot)throw Error('SLOT_CHANGED');
 const api=paceApi(makeApiV83(fetch),undefined,150);
 const w=await runScoped({scan:scanV104,api,selected:plan.selected,cache:prior.archive,archive:prior.archive,verified:prior.verified,operations:prior.operations,scanOptions:{budgetMs:420000,collectOfficialNotices:true}});
 if(w.coverage.asOf!==plan.slot)throw Error('TARGET_SLOT_CHANGED');
 const selected=plan.selected.map(x=>x.symbol),old=Object.fromEntries(selected.filter(x=>Object.hasOwn(prior.archive,x)).map(x=>[x,prior.archive[x]]));
 // Reject conflicts rather than overwriting global candle history.
 if(compareArchive(old,w.archive,sameBar).length)throw Error('TARGET_CANDLE_CONFLICT');
 const tmp=await mkdtemp(resolve(tmpdir(),'dark-private-target-'));
 try{
  const src=resolve(tmp,'source'),reports=resolve(tmp,'reports'),p1out=resolve(tmp,'p1');
  await mkdir(src,{mode:0o700});
  const write=(p,v)=>writeFile(p,JSON.stringify(v),{flag:'wx',mode:0o600});
  await write(resolve(src,'latest.json'),w.internal);
  await write(resolve(src,'candles.json'),{schema:1,version:'8.9',dataRevision:'10.4',savedAt:Date.now(),markets:w.archive,verified:w.verified});
  const quote=await collectQuotes(w.internal,scopeApi(api,selected),tickerSnapshot);
  if(quote.status!=='COMPLETE')throw Error('TARGET_QUOTE_REFRESH_EXPIRED');
  await write(resolve(src,'candidate-evidence-v110.json'),quote);
  const previous=resolve(tmp,'previous.json');await write(previous,{mode:'FIRST_TARGET',baselineRunId:plan.baselineRunId,baselineAsOf:plan.baselineAsOf,selected,previous:state.tracking.p1});
  for(const args of [[resolve(root,'server/sync-pipeline-v112.py'),src,reports],[local('hybrid-p1-scope.py'),src,reports,previous,p1out]]){
   const proc=spawnSync('python3',args,{encoding:'utf8',maxBuffer:1024*1024});if(proc.status!==0)throw Error('UNCHANGED_TARGET_PIPELINE_FAILED');
  }
  const p1=JSON.parse(await readFile(resolve(p1out,'target-p1-report.json'),'utf8')),targetState=JSON.parse(await readFile(resolve(p1out,'target-p1-state.json'),'utf8'));
  const side=trackSidecar(plan,w.coverage,p1);
  if(!side.continuityVerified||Date.now()>=plan.slot+STEP)throw Error('TARGET_CONTINUITY_UNVERIFIED_OR_EXPIRED');
  await mkdir(out,{mode:0o700,recursive:false});
  // Target state stays private. Full baseline and its archive/pointer remain unchanged.
  await write(resolve(out,'target-research.json'),side);
  await write(resolve(out,'target-p1-state.json'),targetState);
  console.log('DARK_TARGET_FIRST '+JSON.stringify({asOf:plan.slot,targetCount:selected.length,continuityVerified:true,fullMarketAnalysis:false,productionPublished:false,ordersEnabled:false,alertsEnabled:false}));
 }finally{await rm(tmp,{recursive:true,force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
