// Publication-safe summary of one real research run. Never publishes live action signals.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const [src,reports,out]=process.argv.slice(2);
if(!src||!reports||!out)throw Error('usage: publish-report.mjs INPUT REPORTS OUTPUT');
const json=async(p,n)=>JSON.parse(await readFile(resolve(p,n),'utf8'));
const scope=await json(src,'scope.json'),source=await json(src,'latest.json'),strategy=await json(reports,'strategy-v108-shadow.json'),integrated=await json(reports,'integrated-v94-shadow.json');
const quote=await json(src,'candidate-evidence-v110.json');
const sym=scope.detailSample;
const exact=rows=>Array.isArray(rows)&&rows.length===sym.length&&new Set(rows.map(x=>x.symbol)).size===sym.length&&rows.every(x=>sym.includes(x.symbol));
if(scope.mode!=='LIVE_FULL_MARKET'||scope.source!=='BITHUMB_PUBLIC_REST'||!Number.isInteger(scope.fullTickerUniverse)||scope.fullTickerUniverse!==sym.length||scope.tickersSeen!==scope.fullTickerUniverse||scope.ordersEnabled!==false||scope.alertsEnabled!==false||!['OK','PARTIAL'].includes(source.status)||source.metrics?.fullCoverage!==true||source.metrics?.primaryCompletedMarkets!==sym.length||source.metrics?.tickerCoverage!==sym.length||source.analysisAsOf!==scope.expectedSlot||!exact(source.results)||!exact(strategy.rows)||!exact(integrated.profiles?.balanced?.rows)||strategy.mode!=='RESEARCH_ONLY'||integrated.mode!=='RESEARCH_ONLY'||[strategy,integrated].some(r=>r.asOf!==source.analysisAsOf||r.ordersEnabled!==false||r.alertsEnabled!==false)||!Number.isSafeInteger(source.analysisAsOf)||!Number.isSafeInteger(source.finishedAt)||source.finishedAt<source.analysisAsOf||source.finishedAt>=source.analysisAsOf+900000)throw Error('UNSAFE_SOURCE_OR_REPORT');
if(!Number.isSafeInteger(source.valid)||!Number.isSafeInteger(source.partial)||!Number.isSafeInteger(source.invalid)||source.valid+source.partial+source.invalid!==sym.length||new Set(sym).size!==sym.length||!/^\d+$/.test(process.env.GITHUB_RUN_ID||'')||!/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA||''))throw Error('INVALID_RUN_PROVENANCE');
if(quote.version!=='11.0-candidate-evidence'||quote.status!=='COMPLETE'||quote.asOf!==source.analysisAsOf||quote.finishedAt!==strategy.finishedAt||quote.finishedAt<source.finishedAt||quote.finishedAt>=source.analysisAsOf+900000||quote.ordersEnabled!==false||quote.alertsEnabled!==false||Object.keys(quote.rows).some(s=>!sym.includes(s)))throw Error('QUOTE_SIDECAR_UNSAFE');
const base=new Map(source.results.map(r=>[r.symbol,r]));
const grades=['A','BPLUS','B','C'],branches=['PULLBACK','REBOUND','MOMENTUM'];
const rows=strategy.rows.map(r=>{
 if(r.entryAllowed!==false)throw Error('UNSAFE_ENTRY');
 const row=base.get(r.symbol),turnover=Number.isFinite(row.turnover24h)&&row.turnover24h>=0?row.turnover24h:null;
 return {symbol:r.symbol,name:String(r.koreanName||r.symbol).slice(0,80),dataStatus:row.dataStatus??'UNKNOWN',turnover24h:turnover,liquidity3e8:turnover===null?null:turnover>=3e8,quoteStatus:quote.rows[r.symbol]?.quoteStatus??'NOT_REQUESTED',branches:branches.map(kind=>{
 const b=r.branches[kind];if(!b||b.entryAllowed!==false)throw Error('UNSAFE_BRANCH');
 return {kind,state:String(b.state),grade:row.dataStatus!=='INVALID'&&grades.includes(b.grade)?b.grade:null,score:row.dataStatus!=='INVALID'&&Number.isFinite(b.score)?b.score:null,hard:(b.hard||[]).filter(x=>typeof x==='string').slice(0,3),mode:'RESEARCH_ONLY',entryAllowed:false};
 })};
});
const hash=async(p,n)=>createHash('sha256').update(await readFile(resolve(p,n))).digest('hex');
const result={schema:'dark-live-operational-v1',mode:'LIVE_FULL_RESEARCH',source:'BITHUMB_PUBLIC_REST',runId:process.env.GITHUB_RUN_ID??null,commit:process.env.GITHUB_SHA??null,asOf:source.analysisAsOf,finishedAt:strategy.finishedAt,scanFinishedAt:source.finishedAt,quoteRequested:quote.quoteRequested,quoteFresh:quote.quoteFresh,quoteRequests:quote.requests,quoteErrors:quote.errors.length,generatedAt:Date.now(),tickerUniverse:scope.fullTickerUniverse,tickerCoverage:scope.tickersSeen,detailScope:rows.length,sourceStatus:source.status,sourceComplete:source.status==='OK'&&strategy.sourceComplete===true,fullMarketAnalysis:true,primaryCompleted:source.metrics.primaryCompletedMarkets,requests:source.metrics.requests,requestErrors:source.metrics.requestErrors,elapsedMs:source.metrics.elapsedMs,flowVerified:source.metrics.flowVerified,flowMarkets:source.metrics.flowMarkets,officialNotices:source.officialNotices?.status??'UNKNOWN',valid:source.valid,partial:source.partial,invalid:source.invalid,grades:strategy.gradeCounts,rows,hashes:{snapshot:await hash(src,'latest.json'),strategy:await hash(reports,'strategy-v108-shadow.json'),quotes:await hash(src,'candidate-evidence-v110.json')},scanner_ready:false,ordersEnabled:false,alertsEnabled:false,entryAllowed:false};
await mkdir(out,{recursive:true});
await writeFile(resolve(out,'latest.json'),JSON.stringify(result,null,2));
console.log('DARK_FULL_RESULT '+JSON.stringify({runId:result.runId,asOf:result.asOf,detail:result.detailScope,valid:result.valid,partial:result.partial,invalid:result.invalid,grades:result.grades,bytes:Buffer.byteLength(JSON.stringify(result)),requests:result.requests,elapsedMs:result.elapsedMs,flowVerified:result.flowVerified,flowMarkets:result.flowMarkets,officialNotices:result.officialNotices,quoteRequested:result.quoteRequested,quoteFresh:result.quoteFresh,quoteErrors:result.quoteErrors}));
