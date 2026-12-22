// Bounded, read-only, retrospective actual exchange candle comparison.
// 12 market sample, 4 time frames, 2 adjacent evaluations. No historical quotes fabricated.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {createIncrementalCollector,exactWindow} from './incremental-candles.mjs';
const [rootArg,out]=process.argv.slice(2);const root=resolve(rootArg),imp=p=>import(pathToFileURL(resolve(root,p)).href);
const {units,boundary,kstString,inspectBars}=await imp('js/data-health.mjs');
const {requestClosed,mergeChecked}=await imp('server/repair-v86.mjs');
const {collectFrame,paceApi}=await imp('server/stability-v81.mjs');
const {makeApiV83}=await imp('server/trade-api-v83.mjs');
const {scanV104}=await imp('server/stability-v104.mjs');
const {sma,rsiSeries,macdHistogram,ichimoku}=await imp('js/engine.mjs');
const collector=createIncrementalCollector({requestClosed,mergeChecked,units,boundary,inspectBars});
const startedAt=Date.now(),STEP=900000,D=86400000;
let t=boundary(startedAt-60000,240);if(t+STEP>startedAt-60000)t-=14400000;
const slots=[t-STEP,t,t+STEP];
const api=paceApi(makeApiV83(fetch),undefined,150),stat={};
function measured(label){
 const s=stat[label]??={calls:0,rows:0,jsonBytes:0,errors:0,ms:0};
 return async(p,a)=>{
  const x=Date.now();s.calls++;
  try{const r=await api(p,a);s.rows+=r.length;s.jsonBytes+=Buffer.byteLength(JSON.stringify(r));return r}
  catch(e){s.errors++;throw e}
  finally{s.ms+=Date.now()-x}
 }
}
const summary={schema:'dark-incremental-actual-comparison-v1',provenance:'ACTUAL_BITHUMB_HISTORICAL_CANDLES',slots,startedAt,scope:'12 stratified markets, closed bars only, retrospective; not live entry, no historical ticker/trade evidence',safety:{ordersEnabled:false,alertsEnabled:false,productionPublished:false},stat};
const temp=await mkdtemp(resolve(tmpdir(),'dark-incremental-test-'));
const fields=['time','end','open','high','low','close','volume','turnover'];
const indicator=bs=>{const c=bs.map(b=>b.close);return {sma20:sma(c,20),sma60:sma(c,60),sma180:sma(c,180),rsi:rsiSeries(c).at(-1),macd:macdHistogram(c).at(-1),cloud:ichimoku(bs)}};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const raw=(b,u,market)=>({market,unit:u,candle_date_time_utc:new Date(b.time).toISOString().slice(0,-1),opening_price:b.open,high_price:b.high,low_price:b.low,trade_price:b.close,candle_acc_trade_volume:b.volume,candle_acc_trade_price:b.turnover});
async function replay(slot,markets,windows,label){
 // Replay ACTUAL captured exchange bars only; no historical ticker or tape fabricated.
 const rows=markets.filter(m=>Object.keys(windows[m.market]??{}).length===4);
 if(!rows.length)throw Error('NO_COMPLETE_REPLAY_SCOPE');
 const quoteNone=[];const frozen=async(p,a)=>{
  if(p==='v1/market/all')return rows.map(m=>({market:m.market,korean_name:m.korean_name,market_warning:'UNKNOWN'}));
  if(p==='v1/ticker')return quoteNone;
  const u=Number(p.split('/').at(-1)),tf=Object.keys(units).find(k=>units[k]===u);
  if(!tf||!p.startsWith('v1/candles/minutes/')||a.to!==kstString(boundary(slot,u)))throw Error('UNRECORDED_OPTIONAL_CALL');
  return windows[a.market][tf].slice(-a.count).reverse().map(b=>raw(b,u,a.market));
 };
 const archive={},verified={};
 const data=await scanV104({api:frozen,now:()=>slot+60000,cache:{},archive,verified,workers:4,collectOfficialNotices:false,liveLimit:0,dailyLimit:0,repairFrames:0,targetedLimit:0,tapeGapLimit:0,latestCheckLimit:0,flowLimit:0,originalSampleLimit:0,wait:async()=>{}});
 if(!data.metrics.fullCoverage||data.total!==rows.length||data.analysisAsOf!==slot||data.metrics.requestErrors!==0)throw Error('REPLAY_SCOPE_OR_REQUEST_FAILURE');
 const src=resolve(temp,label+'-source'),report=resolve(temp,label+'-report');await mkdir(src);
 await writeFile(resolve(src,'latest.json'),JSON.stringify(data));
 await writeFile(resolve(src,'candles.json'),JSON.stringify({schema:1,version:'8.9',dataRevision:'10.4',savedAt:slot+60000,markets:archive,verified}));
 const p=spawnSync('python3',[resolve(root,'server/sync-pipeline-v112.py'),src,report],{encoding:'utf8',maxBuffer:1024*1024});
 if(p.status!==0)throw Error('REPLAY_PIPELINE_FAILED '+String(p.stderr).slice(-600));
 const get=async n=>JSON.parse(await readFile(resolve(report,n),'utf8'));
 const strategy=await get('strategy-v108-shadow.json'),risk=await get('risk-v107-shadow.json'),position=await get('position-review-v115-shadow.json');
 // Compare all baseline grades, scores, data status, risk, and complete research branch rows.
 return {source:data.results.map(r=>({symbol:r.symbol,tier:r.tier,score:r.score,dataStatus:r.dataStatus,entryReady:r.entryReady,signal:r.signal,divergences:r.divergences,health:r.dataHealth})).sort((a,b)=>a.symbol.localeCompare(b.symbol)),branches:strategy.rows.sort((a,b)=>a.symbol.localeCompare(b.symbol)),risk:risk.rows.sort((a,b)=>a.symbol.localeCompare(b.symbol)),position,scope:rows.length};
}
try{
 const list=await measured('selection')('v1/market/all',{isDetails:'true'}),markets=[...new Map(list.filter(m=>/^KRW-[A-Z0-9]+$/.test(m.market)).map(m=>[m.market,m])).values()];
 const ticks=[];for(let i=0;i<markets.length;i+=45)ticks.push(...await measured('selection')('v1/ticker',{markets:markets.slice(i,i+45).map(m=>m.market).join(',')}));
 const turnover=new Map(ticks.filter(x=>Number.isFinite(x.acc_trade_price_24h)&&x.acc_trade_price_24h>=0).map(x=>[x.market,x.acc_trade_price_24h]));
 const ranked=markets.filter(m=>turnover.has(m.market)).sort((a,b)=>turnover.get(b.market)-turnover.get(a.market)||a.market.localeCompare(b.market)),chosen=new Map();
 const add=(arr,n)=>{let count=0;for(const m of arr){if(!chosen.has(m.market)){chosen.set(m.market,m);if(++count===n)return}}};
 add(['KRW-BTC','KRW-ETH','KRW-SOL'].map(s=>ranked.find(m=>m.market===s)).filter(Boolean),3);
 add(ranked,3);add(ranked.slice(Math.floor(ranked.length/2)),3);add(ranked.slice().reverse(),3);
 const sample=[...chosen.values()];if(sample.length!==12)throw Error('SAMPLE_SELECTION_INCOMPLETE');
 summary.marketUniverse=markets.length;summary.sample=sample.map(m=>m.market);summary.sampleCount=sample.length;
 // Cold start once using the existing original collector, preserving its retention policy.
 const state={};let baseFailures=0;
 for(const m of sample){state[m.market]={};for(const [tf,u] of Object.entries(units)){
  const x=await collectFrame({api:measured('baseline'),market:m.market,tf,now:slots[0]+60000,cached:[],repair:false,wait:async()=>{}});
  if(x.meta.error||!x.archive.length)baseFailures++;
  state[m.market][tf]={market:m.market,tf,asOf:slots[0],archive:x.archive,verifiedEnd:x.meta.sourceFresh&&x.bars.at(-1)?.end===boundary(slots[0],u)?boundary(slots[0],u):null,sourceVerified:x.meta.sourceFresh===true,lastFullAt:slots[0]};
 }}
 summary.baselineFailures=baseFailures;summary.comparisons=[];
 for(const [i,slot] of slots.slice(1).entries()){
  const ref={},cand={},r={slot,expectedFrames:sample.length*4,matchedFrames:0,mismatchedFrames:0,failedFrames:0,comparedBars:0,indicatorFrames:0,indicatorMatches:0,modes:{},mismatches:[],quality:{},replay:null};
  for(const m of sample){const s=m.market;ref[s]={};cand[s]={};for(const [tf,u] of Object.entries(units)){
   const baseline=state[s][tf],full=await collectFrame({api:measured('fullReference'),market:s,tf,now:slot+60000,cached:[],repair:false,wait:async()=>{}});
   let x;
   try{x=await collector({api:measured('candidate'),market:s,tf,slot,previous:baseline});r.modes[x.mode]=(r.modes[x.mode]??0)+1;}
   catch(e){r.failedFrames++;r.mismatches.push({symbol:s,tf,reason:String(e.message).slice(0,100)});continue}
   if(!full.meta.sourceFresh||full.meta.error){r.failedFrames++;r.mismatches.push({symbol:s,tf,reason:'FULL_REFERENCE_ERROR'});continue}
   state[s][tf]=x.record;
   // Direct independently fetched 200-bar reference after original retention.
   const same=exactWindow(full.bars,x.bars);r.comparedBars+=Math.min(full.bars.length,x.bars.length);
   if(same)r.matchedFrames++;else{r.mismatchedFrames++;r.mismatches.push({symbol:s,tf,reason:'WINDOW_MISMATCH',fullBars:full.bars.length,candidateBars:x.bars.length});}
   const fullInd=indicator(full.bars),incInd=indicator(x.bars);r.indicatorFrames++;if(isDeepStrictEqual(fullInd,incInd))r.indicatorMatches++;
   ref[s][tf]=full.bars;cand[s][tf]=x.bars;
   const key=(full.bars.at(-1)?.end===boundary(slot,u)?'latest':'latestMissing');r.quality[key]=(r.quality[key]??0)+1;
  }}
  const common=sample.filter(m=>Object.keys(ref[m.market]).length===4&&Object.keys(cand[m.market]).length===4);
  if(common.length){
   const a=await replay(slot,common,ref,'ref-'+i),b=await replay(slot,common,cand,'candidate-'+i);
   const grades=z=>z.branches.flatMap(x=>Object.values(x.branches??{}).map(y=>y.grade??'UNRATED')).reduce((o,x)=>(o[x]=(o[x]??0)+1,o),{});
   r.replay={scope:common.length,sourceExact:isDeepStrictEqual(a.source,b.source),strategyExact:isDeepStrictEqual(a.branches,b.branches),riskExact:isDeepStrictEqual(a.risk,b.risk),positionExact:isDeepStrictEqual(a.position,b.position),gradeCounts:grades(a),sourceGrades:a.source.reduce((o,x)=>(o[x.tier]=(o[x.tier]??0)+1,o),{}),fullWindowHash:hash(ref),candidateWindowHash:hash(cand),historicalQuoteStatus:'NOT_AVAILABLE_NO_LIVE_ENTRY'};
  }
  summary.comparisons.push(r);
 }
 // Separate daily source boundary check. Exchange daily UTC boundary is not KST midnight strategy day.
 const end=Math.floor((startedAt-60000)/D)*D;
 summary.dailyBoundaryTests=[];
 for(const m of sample.slice(0,3)){
  const rows=await measured('dailyCheck')('v1/candles/days',{market:m.market,to:kstString(end),count:2});
  const times=rows.map(r=>Date.parse(r.candle_date_time_utc+'Z'));
  const valid=rows.length===2&&rows.every(r=>r.market===m.market)&&times.every(x=>Number.isSafeInteger(x)&&x%D===0&&x+D<=end)&&new Set(times).size===2;
  summary.dailyBoundaryTests.push({market:m.market,valid,latestClosedEnd:Math.max(...times)+D,expected:end});
 }
 summary.result=summary.comparisons.every(r=>r.matchedFrames===r.expectedFrames&&r.indicatorMatches===r.expectedFrames&&r.replay?.scope===sample.length&&r.replay.sourceExact&&r.replay.strategyExact&&r.replay.riskExact&&r.replay.positionExact)&&summary.dailyBoundaryTests.every(x=>x.valid&&x.latestClosedEnd===x.expected)?'SAMPLE_PARITY_PASS':'SAMPLE_PARITY_INCOMPLETE_OR_DIFFERENT';
}catch(e){summary.result='TEST_ERROR';summary.error=String(e.message).slice(0,800);process.exitCode=1}
finally{
 summary.finishedAt=Date.now();
 await mkdir(out,{recursive:true});await writeFile(resolve(out,'summary.json'),JSON.stringify(summary));
 console.log('DARK_INCREMENTAL_COMPARE '+JSON.stringify(summary));
 await rm(temp,{recursive:true,force:true});
 if(summary.result!=='SAMPLE_PARITY_PASS')process.exitCode=1;
}
