// One bounded historical data retrieval, no private endpoints, no external market orders.
// Only raw closed historical candles in ephemeral runner files. Research cohort selected by prior-day outcome.
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import {writeFile,mkdir,readFile} from 'node:fs/promises';
const [rootArg,out,priorPath]=process.argv.slice(2),root=resolve(rootArg),imp=p=>import(pathToFileURL(resolve(root,p)).href);
const {units,boundary,kstString,inspectBars}=await imp('js/data-health.mjs');
const {requestClosed}=await imp('server/repair-v86.mjs');
const {paceApi,assessFrames}=await imp('server/stability-v81.mjs');
const {summarizePolicy}=await imp('server/gap-policy-v89.mjs');
const {sharedGapRow}=await imp('server/shared-gap-v110.mjs');
const {inspectPullback,STABLE_MARKETS}=await imp('js/pullback-v901.mjs');
const {inspectRebound}=await imp('js/rebound-v911.mjs');
const {inspectMomentum}=await imp('js/momentum-v92.mjs');
const {detectDivergences}=await imp('js/engine.mjs'); // shared indicator only; NEVER analyzeSymbol/legacy grades
const DAY=86400000,STEP=900000,dayStart=Date.parse('2026-12-21T00:00:00+09:00'),dayEnd=dayStart+DAY,begin=dayStart-12*3600000,finish=dayEnd+4*3600000;
const stats={calls:0,errors:0,paths:{},halt:null};const summary={schema:'dark-rise-collection-v1',dayStart,dayEnd,begin,finish,now:Date.now(),stats,selection:'Previous KST daily close / preceding daily close >=1.10, priority prior-day turnover >=300m, descending prior-day turnover, max10 nonstable; matched 5 nonrise controls (abs return <=3%)',ordersEnabled:false,alertsEnabled:false,legacyScannerUsed:false};
const api0=async(p,a={})=>{
 if(stats.halt)throw Error(stats.halt);
 if(stats.calls>=130){stats.halt='CALL_CAP_130';throw Error(stats.halt)}
 if(!/^v1\/(market\/all|candles\/days|candles\/minutes\/(15|30|60|240))$/.test(p))throw Error('DENIED_ENDPOINT');
 stats.calls++;stats.paths[p]=(stats.paths[p]??0)+1;
 try{const r=await fetch('https://api.bithumb.com/'+p+'?'+new URLSearchParams(a),{signal:AbortSignal.timeout(12000),redirect:'error',headers:{accept:'application/json'}});if(r.status===429||r.status===503)stats.halt='HTTP_'+r.status;if(!r.ok)throw Error('HTTP_'+r.status);const x=await r.json();if(!Array.isArray(x))throw Error('INVALID_RESPONSE');return x;}catch(e){stats.errors++;throw e;}
};
const api=paceApi(api0,undefined,200);
const K=['open','high','low','close','volume','turnover']; const equal=(a,b)=>K.every(k=>Math.abs(a[k]-b[k])<=1e-9*Math.max(Math.abs(a[k]),Math.abs(b[k]),1e-12));
function daily(r,s){const b={time:Date.parse((r.candle_date_time_utc||'').replace(' ','T')+'Z'),open:Number(r.opening_price),high:Number(r.high_price),low:Number(r.low_price),close:Number(r.trade_price),volume:Number(r.candle_acc_trade_volume),turnover:Number(r.candle_acc_trade_price)};if(r.market!==s||!Number.isSafeInteger(b.time)||boundary(b.time,1440)!==b.time||!K.every(k=>Number.isFinite(b[k]))||!(0<b.low&&b.low<=Math.min(b.open,b.close)&&Math.max(b.open,b.close)<=b.high&&b.volume>0&&b.turnover>0))throw Error('INVALID_DAILY');return b;}
async function pooled(items,fn,n=5){let i=0;await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(i<items.length&&!stats.halt){const v=items[i++];await fn(v)}}))}
const sha=await import('node:crypto'); const hash=x=>sha.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const plans={PULLBACK:inspectPullback,REBOUND:inspectRebound,MOMENTUM:inspectMomentum};
try{
 if(finish>Date.now())throw Error('FUTURE_DATA_REQUEST');
 const prior=JSON.parse(await readFile(priorPath,'utf8'));
 if(prior.schema!=='dark-rise-collection-v1'||prior.result!=='COLLECTED_AND_CURRENT_STRATEGY_PROFILES_READY'||prior.dailyChecked!==489||prior.dayStart!==dayStart||prior.dayEnd!==dayEnd||prior.begin!==begin||prior.finish!==finish||prior.cohorts.length!==15)throw Error('PRIOR_COHORT_MISMATCH');
 const winners=prior.cohorts.filter(x=>x.cohort==='WINNER'),controls=prior.cohorts.filter(x=>x.cohort==='CONTROL');
 if(winners.length!==10||controls.length!==5||new Set(prior.cohorts.map(x=>x.symbol)).size!==15||winners.some(x=>x.pct<10||x.turnover<3e8))throw Error('COHORT_INVALID');
 summary.selection='EXACT_PREVIOUS_10_WINNERS_5_CONTROLS_NO_DAILY_REQUERY';summary.priorCollectionRun=51003431989;summary.dailyChecked=prior.dailyChecked;summary.dailyRequeried=false;
 const selected=[...winners,...controls];summary.cohorts=selected;const collected={};
 await pooled(selected,async m=>{const frames={},errors={};for(const [tf,u] of Object.entries(units)){try{
   // 200 bars at pre-window + actual end: every evaluation uses only previously ended candles; overlap verified.
   const early=await requestClosed(api,m.symbol,u,boundary(begin,u),200,begin);
   const late=await requestClosed(api,m.symbol,u,boundary(finish,u),200,finish);
   const map=new Map(early.map(b=>[b.time,b]));for(const b of late){if(map.has(b.time)&&!equal(map.get(b.time),b))throw Error('OVERLAP_CONFLICT');map.set(b.time,b)}
   frames[tf]=[...map.values()].sort((a,b)=>a.time-b.time);inspectBars(frames[tf],u,finish);
  }catch(e){errors[tf]=String(e.message).slice(0,150);frames[tf]=[];}}
  collected[m.symbol]={...m,frames,errors};
 });
 if(stats.halt)throw Error(stats.halt);summary.frames=Object.values(collected).map(m=>({symbol:m.symbol,errors:m.errors,counts:Object.fromEntries(Object.entries(m.frames).map(([k,v])=>[k,v.length])),sha:hash(m.frames)}));
 summary.priorFrameParity=summary.frames.map(f=>({symbol:f.symbol,match:prior.frames.find(p=>p.symbol===f.symbol)?.sha===f.sha}));
 await mkdir(out,{recursive:true});await writeFile(resolve(out,'collection.json'),JSON.stringify(summary));
 // Only fixed 15-minute cutoffs; no legacy engine execution. Pure current strategy functions and shared health/indicator functions.
 const allRows=[];let truncatedChecks=0;
 for(const m of Object.values(collected)){
  const history=m.frames['15m'];const last=history.find(b=>b.end===dayEnd);m.dayCloseMatches=!!last&&Math.abs(last.close-m.close)<=1e-9*Math.max(last.close,m.close);m.first10=history.find(b=>b.end>dayStart&&b.end<=dayEnd&&b.close/m.priorClose>=1.10-1e-12)?.end??null;
  for(let slot=begin;slot<=dayEnd;slot+=STEP){
   const sets={},meta={};for(const [tf,u] of Object.entries(units)){const end=boundary(slot,u);sets[tf]=m.frames[tf].filter(b=>b.end<=end&&b.end>=end-30*DAY).slice(-200);meta[tf]={sourceFresh:!m.errors[tf]&&sets[tf].length>0,error:m.errors[tf]??null};}
   const health=Object.values(assessFrames(sets,slot,meta));const m15=sets['15m'],rolled=m15.filter(b=>b.time>=slot-DAY&&b.end<=slot);const reliable=rolled.length===96&&rolled.every((b,i)=>b.time===slot-DAY+i*STEP&&b.volume>0&&b.turnover>0);
   const row={symbol:m.symbol,koreanName:m.name,marketWarning:null,initialTicker:{status:'UNVERIFIED'},flow:{tape:{status:'UNVERIFIED'}},dataStatus:health.every(h=>h.sourceFresh&&!h.error&&h.latest&&!h.gaps.length)?'OK':'PARTIAL',dataHealth:health,candleEnds:Object.fromEntries(Object.entries(sets).filter(([,v])=>v.length).map(([k,v])=>[k,v.at(-1).end])),turnover24h:reliable?rolled.reduce((a,b)=>a+b.turnover,0):null,entryAllowed:false,divergences:['15m','1h','4h'].flatMap(tf=>sets[tf].length?detectDivergences(sets[tf],tf):[])};
   row.gapPolicy=summarizePolicy(row,sets);const source=sharedGapRow(row,sets);
   // Profiles run on exact same inputs including unknown as-of warning/quote/tape; no invented NONE.
   const branches=Object.fromEntries(Object.entries(plans).map(([kind,fn])=>[kind,Object.fromEntries(['sensitive','balanced','conservative'].map(p=>[p,fn(source,sets,slot,p)]))]));
   if(Object.values(sets).some(v=>v.some(b=>b.end>slot)))throw Error('LOOKAHEAD');truncatedChecks++;
   allRows.push({symbol:m.symbol,slot,source,branches});
  }
 }
 const outcomes=Object.values(collected).map(m=>({symbol:m.symbol,cohort:m.cohort,dayCloseMatches:m.dayCloseMatches,first10:m.first10,history:m.frames['15m'].filter(b=>b.end>=begin&&b.end<=finish)}));
 // Ephemeral raw input only (not uploaded); Python reads and deletes with workflow cleanup.
 await writeFile(resolve(out,'input.json'),JSON.stringify({summary,rows:allRows,outcomes,frames:Object.fromEntries(Object.entries(collected).map(([k,v])=>[k,v.frames])),truncatedChecks}));summary.result='COLLECTED_AND_CURRENT_STRATEGY_PROFILES_READY';summary.finishedAt=Date.now();await writeFile(resolve(out,'collection.json'),JSON.stringify(summary));console.log('DARK_RISE_COLLECTION '+JSON.stringify({...summary,dailyFailures:(summary.dailyFailures??[]).slice(0,10)}));
}catch(e){summary.result='FAILED';summary.reason=String(e.message).slice(0,500);await mkdir(out,{recursive:true});await writeFile(resolve(out,'collection.json'),JSON.stringify(summary));console.log('DARK_RISE_COLLECTION '+JSON.stringify(summary));process.exitCode=1;}
