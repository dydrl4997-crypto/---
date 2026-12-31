// Isolated synthetic benchmark; no market network or production IO.
// Linux Node maxRSS in KiB. Compare separate processes with identical fixtures.
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {researchBatch} from './momentum-compression-research.mjs';
import assert from 'node:assert/strict';
const tf={'15m':900000,'1h':3600000,'4h':14400000},asOf=Date.parse('2026-12-31T12:00:00Z'),MiB=1048576;
const round=v=>Math.round(v*100)/100;
const rss=()=>round(process.memoryUsage().rss/MiB),peak=()=>round(process.resourceUsage().maxRSS/1024);
function fixture(n){
 const source={analysisAsOf:asOf,total:n,dataRevision:'synthetic-memory-bench',results:[]},archive={schema:1,dataRevision:source.dataRevision,markets:{}};
 for(let i=0;i<n;i++){
  const symbol='KRW-X'+i,frames={},candleEnds={},dataHealth=[];
  for(const [t,step] of Object.entries(tf)){
   frames[t]=Array.from({length:200},(_,j)=>{const end=asOf-(199-j)*step,close=.6+(j%5-2)*.00015+i*.00001;return {time:end-step,end,open:close,close,high:close+.0005,low:close-.0005,volume:1000+j%3,turnover:close*(1000+j%3)};});
   candleEnds[t]=asOf;dataHealth.push({tf:t,sourceFresh:true,latest:true});
  }
  source.results.push({symbol,marketWarning:'NONE',dataStatus:'OK',initialTicker:{status:'FRESH'},turnover24h:1e8,dataHealth,candleEnds});
  archive.markets[symbol]=frames;
 }
 return {source,archive};
}
function child(n,mode){
 const {source,archive}=fixture(n);if(global.gc)global.gc();
 const beforeRss=rss(),beforePeak=peak(),beforeHeap=round(process.memoryUsage().heapUsed/MiB),start=performance.now();
 let result=null;
 if(mode==='research'){result=researchBatch(source,archive);assert.equal(result.scope,n);assert.equal(result.gradeChanges,0);assert(result.rows.every(r=>r.grade===null&&r.entryAllowed===false&&r.status==='COMPRESSION_WATCH'));}
 else assert.equal(Object.keys(archive.markets).length,n);
 const durationMs=round(performance.now()-start),afterRss=rss(),afterPeak=peak(),afterHeap=round(process.memoryUsage().heapUsed/MiB);
 // Keep both fixture and result live through measurements.
 assert.equal(source.results.length,n);if(result)assert.equal(result.rows.length,n);
 console.log(JSON.stringify({n,mode,beforeRss,afterRss,beforePeak,afterPeak,peakIncreaseMiB:round(afterPeak-beforePeak),beforeHeap,afterHeap,durationMs}));
}
if(process.argv[2]==='child'){
 const n=Number(process.argv[3]),mode=process.argv[4];assert([60,492].includes(n)&&['baseline','research'].includes(mode));child(n,mode);
}else{
 const rows=[];
 for(const n of [60,492])for(let i=0;i<3;i++)for(const mode of ['baseline','research']){
  const r=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),'child',String(n),mode],{encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
  if(r.status!==0)throw Error('BENCH_CHILD_FAILED '+String(r.stderr).slice(0,300));
  rows.push(JSON.parse(r.stdout));
 }
 const summary=[60,492].map(n=>{const a=rows.filter(x=>x.n===n&&x.mode==='research'),b=rows.filter(x=>x.n===n&&x.mode==='baseline');return {scope:n,trials:a.length,baselinePeakMiB:b.map(x=>x.afterPeak),researchPeakMiB:a.map(x=>x.afterPeak),researchExtraPeakWithinProcessMiB:a.map(x=>x.peakIncreaseMiB),researchDurationMs:a.map(x=>x.durationMs)};});
 console.log(JSON.stringify({mode:'SYNTHETIC_3_FRAMES_200_BARS_NO_PRODUCTION_ENGINE',node:process.version,platform:process.platform,summary,rows},null,2));
}
