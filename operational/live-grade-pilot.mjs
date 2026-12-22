// Read-only, scoped actual Bithumb scan. No full-market claim, no production/cache writes.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const [rootArg,outArg]=process.argv.slice(2);const root=resolve(rootArg),out=resolve(outArg),imp=p=>import(pathToFileURL(resolve(root,p)).href);
const {scanV104,paceApi}=await imp('server/stability-v104.mjs');
const {makeApiV83}=await imp('server/trade-api-v83.mjs');
const STEP=900000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sample=['KRW-AT','KRW-EGLD','KRW-ARK','KRW-BTC','KRW-ETH','KRW-SOL','KRW-WLD','KRW-ENA','KRW-EDEN','KRW-O','KRW-STRK','KRW-PEPE'];
const requested=new Set(sample),stats={calls:0,errors:0,paths:{},halt:null},summary={schema:'dark-grade-pilot-v1',provenance:'ACTUAL_BITHUMB_PUBLIC_REST_SCOPED',startedAt:Date.now(),sample,scopeRequested:sample.length,sourceSelection:'3 prior rated, 3 BTC/ETH/SOL, 2 distinct balance-observed per strategy in prior publication',ordersEnabled:false,alertsEnabled:false,productionPublished:false,officialNoticesCollected:false,stats};
const temp=await mkdtemp(resolve(tmpdir(),'dark-grade-pilot-'));
const guardFetch=async(url,opts={})=>{
 if(stats.halt)throw Error(stats.halt);
 if(stats.calls>=100){stats.halt='PUBLIC_CALL_CAP_100';throw Error(stats.halt);}
 const u=new URL(url);if(u.protocol!=='https:'||u.hostname!=='api.bithumb.com'||(opts.method&&opts.method!=='GET')||!/^\/v1\/(market\/all|ticker|candles\/minutes\/(15|30|60|240)|trades\/ticks)$/.test(u.pathname))throw Error('NON_ALLOWED_PATH');
 if(u.searchParams.has('market')&&!requested.has(u.searchParams.get('market')))throw Error('OUTSIDE_SAMPLE');
 if(u.searchParams.has('markets')&&!u.searchParams.get('markets').split(',').every(s=>requested.has(s)))throw Error('OUTSIDE_SAMPLE');
 stats.calls++;stats.paths[u.pathname]=(stats.paths[u.pathname]??0)+1;
 try{const r=await fetch(url,{...opts,redirect:'error'});if(!r.ok)stats.errors++;if(r.status===429||r.status===503)stats.halt='STOP_HTTP_'+r.status;return r;}catch(e){stats.errors++;throw e;}
};
const raw=makeApiV83(guardFetch);
const api0=async(p,a)=>{const v=await raw(p,a);if(p==='v1/market/all'){summary.exchangeKrwUniverse=v.filter(m=>/^KRW-[A-Z0-9]+$/.test(m.market)).length;return v.filter(m=>requested.has(m.market)).map(m=>({...m,market_warning:typeof m.market_warning==='string'&&m.market_warning?m.market_warning:(typeof m.market_event?.warning==='boolean'?'NONE':'UNKNOWN')}));}return v;};
const api=paceApi(api0,undefined,180);
try{
 let fraction=Date.now()%STEP;if(fraction<61000)await sleep(61000-fraction);
 fraction=Date.now()%STEP;if(fraction>720000)throw Error('INSUFFICIENT_TIME_BEFORE_NEXT_CLOSE');
 const archive={},verified={};
 const data=await scanV104({api,archive,verified,workers:3,repairFrames:0,flowLimit:6,flowPages:3,liveLimit:0,dailyLimit:0,targetedLimit:0,tapeGapLimit:0,latestCheckLimit:0,collectOfficialNotices:false,originalSampleLimit:0,budgetMs:160000});
 summary.scanner={asOf:data.analysisAsOf,finishedAt:data.finishedAt,status:data.status,total:data.total,valid:data.valid,partial:data.partial,invalid:data.invalid,primary:data.metrics.primaryCompletedMarkets,requests:data.metrics.requests,requestErrors:data.metrics.requestErrors,flowMarkets:data.metrics.flowMarkets,flowVerified:data.metrics.flowVerified,scope:data.results.map(r=>({symbol:r.symbol,dataStatus:r.dataStatus,tier:r.tier,marketWarning:r.marketWarning})),fullCoverageWithinSubset:data.metrics.fullCoverage};
 if(stats.halt||!data.metrics.fullCoverage||data.total!==sample.length||!['OK','PARTIAL'].includes(data.status))throw Error('SCOPED_SCAN_INCOMPLETE_OR_RATE_STOP');
 const src=resolve(temp,'source'),reports=resolve(temp,'reports');await mkdir(src);
 await writeFile(resolve(src,'latest.json'),JSON.stringify(data));await writeFile(resolve(src,'candles.json'),JSON.stringify({schema:1,version:'8.9',dataRevision:'10.4',savedAt:data.finishedAt,markets:archive,verified}));
 const run=(file,args)=>{const r=spawnSync('python3',[file,...args],{encoding:'utf8',maxBuffer:1024*1024,env:{...process.env,PYTHONHASHSEED:'0'}});if(r.status!==0)throw Error('PIPELINE_FAILED '+String(r.stderr).slice(-800));};
 run(resolve(root,'server/sync-pipeline-v112.py'),[src,reports]);
 run(resolve('operational/p1-strategy-continuity.py'),[src,reports]);
 const gradePath=resolve(out,'live-grade-summary.json');await mkdir(out,{recursive:true});run(resolve('operational/grade-selection-shadow.py'),['--source',src,'--reports',reports,'--out',gradePath]);
 const grade=JSON.parse(await readFile(gradePath,'utf8'));summary.grade=grade;summary.result='SCOPED_SCAN_AND_SHADOW_COMPLETE';
}catch(e){summary.result='INCOMPLETE';summary.reason=String(e.message).slice(0,500);process.exitCode=1}
finally{summary.finishedAt=Date.now();await mkdir(out,{recursive:true});await writeFile(resolve(out,'live-pilot.json'),JSON.stringify(summary));console.log('DARK_GRADE_PILOT '+JSON.stringify(summary));await rm(temp,{recursive:true,force:true});}
