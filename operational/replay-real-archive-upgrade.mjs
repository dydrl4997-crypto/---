// Replay exact previously stored exchange candles, all historical markets. ZERO upstream requests.
// This is not proof of what was observed at an earlier historical time or of live fills.
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {verifyReceipt} from './state-continuity.mjs';
import {modules,runScan,decisions,equal} from './scanner-upgrade-replay.mjs';
const [root,copy,feedPath,statePath,out]=process.argv.slice(2);
const policy=process.env.DARK_UPGRADE_POLICY??'v1';
const STEP=900000,summary={schema:'dark-upgrade-actual-archive-v1',startedAt:Date.now(),provenance:'EXACT_PREVIOUSLY_STORED_BITHUMB_CANDLES_RETROSPECTIVE',policy,liveExchangeCalls:0,ordersEnabled:false,alertsEnabled:false,productionPublished:false,optionalLiveQuoteTapeRepairDisabled:true};
const temp=await mkdtemp(resolve(tmpdir(),'dark-upgrade-replay-'));
const compact=x=>({status:x.result.status,valid:x.result.valid,partial:x.result.partial,invalid:x.result.invalid,scope:x.result.total,primary:x.result.metrics.primaryCompletedMarkets,cacheHits:x.result.metrics.cacheHits,stats:x.stat,provider:x.provider,windowSha:x.hash});
const gradeCount=rows=>rows.flatMap(x=>Object.values(x.branches??{}).map(y=>y.grade??'UNRATED')).reduce((a,k)=>(a[k]=(a[k]??0)+1,a),{});
async function downstream(root,x,name){
 const src=resolve(temp,name+'-source'),reports=resolve(temp,name+'-reports');await mkdir(src);
 await writeFile(resolve(src,'latest.json'),JSON.stringify(x.result));await writeFile(resolve(src,'candles.json'),JSON.stringify({schema:1,version:'8.9',dataRevision:'10.4',savedAt:x.asOf+60000,markets:x.archive,verified:x.verified}));
 const run=(file,args)=>{const r=spawnSync('python3',[file,...args],{encoding:'utf8',maxBuffer:1024*1024,env:{...process.env,PYTHONHASHSEED:'0'}});if(r.status!==0)throw Error('DOWNSTREAM_FAILED '+String(r.stderr).slice(-500))};
 run(resolve(root,'server/sync-pipeline-v112.py'),[src,reports]);
 run(resolve('operational/p1-strategy-continuity.py'),[src,reports]);
 const read=async n=>JSON.parse(await readFile(resolve(reports,n),'utf8'));
 const sort=rows=>rows.sort((a,b)=>a.symbol.localeCompare(b.symbol));
 const strategy=sort((await read('strategy-v108-shadow.json')).rows),risk=sort((await read('risk-v107-shadow.json')).rows);
 const p1=await read('p1-strategy-research.json'),wave=sort((await read('wave-watch-v114-shadow.json')).rows),context=sort((await read('context-v113-shadow.json')).rows);
 return {strategy,risk,p1,context,wave};
}
try{
 const report=JSON.parse(await readFile(feedPath,'utf8')),state=await verifyReceipt(statePath,report.stateReceipt);
 if(report.runId!==state.runId||report.asOf!==state.asOf||report.runId!=='50575958347'||report.fullMarketAnalysis!==true||report.detailScope!==report.rows.length||new Set(report.rows.map(x=>x.symbol)).size!==report.rows.length)throw Error('ARCHIVE_RECEIPT_MISMATCH');
 summary.priorRunId=report.runId;summary.priorStateSha=report.stateReceipt.sha256;summary.slot=state.asOf;summary.baselineSlot=state.asOf-STEP;
 const market=report.rows.map(x=>({market:x.symbol,korean_name:x.name,market_warning:'UNKNOWN'})),source=state.candles.markets;
 summary.universe=market.length;summary.archiveMarkets=Object.keys(source).length;
 const m=await modules(root,copy),args={market,source,deps:m.deps,upgradePolicy:policy};
 const a=await runScan({...args,scan:m.orig,slot:summary.baselineSlot}),b=await runScan({...args,scan:m.upgrade,slot:summary.baselineSlot,upgrade:true});
 summary.baseline={original:compact(a),candidate:compact(b),decisionsEqual:equal(decisions(a.result),decisions(b.result)),activeWindowEqual:a.hash===b.hash};
 const a1=await runScan({...args,scan:m.orig,slot:summary.slot,prior:a}),b1=await runScan({...args,scan:m.upgrade,slot:summary.slot,prior:b,upgrade:true});
 const ar=decisions(a1.result),br=decisions(b1.result),by=new Map(br.map(x=>[x.symbol,x]));
 const differing=ar.filter(x=>!equal(x,by.get(x.symbol)));
 summary.comparison={original:compact(a1),candidate:compact(b1),decisionScope:ar.length,decisionMatches:ar.length-differing.length,activeWindowEqual:a1.hash===b1.hash,differenceExamples:differing.slice(0,8).map(x=>({symbol:x.symbol,fields:Object.keys(x).filter(k=>!equal(x[k],by.get(x.symbol)?.[k]))}))};
 const aa=await downstream(root,a1,'original'),bb=await downstream(root,b1,'candidate');
 const count=(a,b)=>{const bm=new Map(b.map(x=>[x.symbol,x]));return a.filter(x=>equal(x,bm.get(x.symbol))).length};
 summary.downstream={scope:aa.strategy.length,originalGrades:gradeCount(aa.strategy),candidateGrades:gradeCount(bb.strategy),strategyMatches:count(aa.strategy,bb.strategy),riskMatches:count(aa.risk,bb.risk),contextMatches:count(aa.context,bb.context),waveMatches:count(aa.wave,bb.wave),p1RowsMatch:Object.keys(aa.p1.rows).filter(s=>equal(aa.p1.rows[s],bb.p1.rows[s])).length,p1CandidateCounts:[aa.p1.watchCandidates.length,bb.p1.watchCandidates.length]};
 const n=market.length;summary.result=summary.baseline.decisionsEqual&&summary.baseline.activeWindowEqual&&summary.comparison.decisionMatches===n&&summary.comparison.activeWindowEqual&&['strategyMatches','riskMatches','contextMatches','waveMatches','p1RowsMatch'].every(k=>summary.downstream[k]===n)?'ARCHIVE_PARITY_PASS':'ARCHIVE_PARITY_DIFFERENCE';
}catch(e){summary.result='ERROR';summary.reason=String(e.message).slice(0,600)}
finally{summary.finishedAt=Date.now();await mkdir(out,{recursive:true});await writeFile(resolve(out,'summary.json'),JSON.stringify(summary));console.log('DARK_UPGRADE_ARCHIVE '+JSON.stringify(summary));await rm(temp,{recursive:true,force:true});if(summary.result!=='ARCHIVE_PARITY_PASS')process.exitCode=1;}
