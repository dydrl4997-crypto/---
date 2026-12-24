// Second, bounded read-only pass over the five still-unknown historical intervals.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {proveNoTrade} from './gap-audit-v108.mjs';
import {historicalParams,probeTarget} from './data-quality-reprobe-v1.mjs';
const units={'15m':15,'30m':30,'1h':60,'4h':240};
const left=new Set(['KRW-TOSHI','KRW-BNT','KRW-BEL','KRW-NEXO','KRW-SUN']);
const valid=b=>b&&Number.isFinite(b.volume)&&b.volume>0&&Number.isFinite(b.turnover)&&b.turnover>0;
export function tickerProof(g,tape,lower,ticker,observedAt){
 if(ticker?.tradeAt>=g.time&&ticker.tradeAt<g.end)return null;
 if(lower.some(b=>b.time>=g.time&&b.end<=g.end&&(b.volume>0||b.turnover>0)))return null;
 return proveNoTrade({g,tape,lower,ticker,observedAt});
}
const root=process.argv[2],source=JSON.parse(await readFile(process.argv[3],'utf8')),imp=p=>import(pathToFileURL(resolve(root,p)).href);
const {requestClosed,gapTape}=await imp('server/repair-v87.mjs'),{aggregateExact}=await imp('server/recovery.mjs'),{tickerSnapshot}=await imp('server/evidence-v85.mjs'),{makeApiV83}=await imp('server/trade-api-v83.mjs'),{paceApi}=await imp('server/stability-v81.mjs');
if(process.argv.includes('--test')){
 const g={time:1000000,end:1900000},tape={status:'LAST_TRADE_BEFORE_GAP_HINT',pages:1,newest:900000,oldest:800000,idTimeConflicts:0,idRepeats:0,identicalRows:0},low=[{time:880000,end:940000,volume:1,turnover:10,close:10}],tick={tradeAt:900000,price:10,generatedAt:2000000,observedAt:2000001};
 const check=(b,msg)=>{if(!b)throw Error(msg)};
 check(tickerProof(g,tape,low,tick,2000002)==='RECENT_TICKER_TAPE_AND_LOWER','clean corroboration');
 check(tickerProof(g,tape,low,{...tick,price:11},2000002)===null,'price mismatch');
 check(tickerProof(g,tape,low,{...tick,generatedAt:1950000},2000002)===null,'stale tick snapshot');
 check(tickerProof(g,tape,low,{...tick,tradeAt:1100000},2000002)===null,'positive in gap');
 check(tickerProof(g,{...tape,idRepeats:1},low,tick,2000002)===null,'duplicate IDs');
 check(tickerProof(g,tape,[...low,{time:g.time,end:g.end,volume:1,turnover:10}],tick,2000002)===null,'positive child');
 console.log('DARK_DQ_FOLLOWUP_TESTS 6/6 PASS');
}else{
 const targets=source.targets.filter(x=>left.has(x.symbol));if(targets.length!==5)throw Error('FIXED_FIVE_REQUIRED');
 const backend=paceApi(makeApiV83(),undefined,250),stats={calls:0,errors:0,halt:null},started=Date.now();
 const api=async(p,args)=>{if(stats.halt||stats.calls>=65||Date.now()-started>120000)throw Error('BUDGET_STOP');if(!/^v1\/(candles\/minutes\/(1|5|15|30|60|240)|trades\/ticks|ticker)$/.test(p)||!left.has(args.market??args.markets))throw Error('SCOPE_DENIED');stats.calls++;try{return await backend(p,args)}catch(e){stats.errors++;if(/429|503/.test(String(e.message)))stats.halt='RATE_OR_SERVICE_STOP';throw e}};
 const results=[];
 for(const x of targets){
  const now=Date.now(),u=units[x.tf],g={time:x.time,end:x.time+u*60000};
  // First repeat the original multi-source probe on the exact historical slot.
  const initial=await probeTarget({x,asOf:source.asOf,now,api,requestClosed,gapTape,aggregateExact});
  if(initial.outcome!=='UNKNOWN'||initial.errors.length){results.push(initial);continue;}
  let outcome='UNKNOWN',methods=[...initial.methods],errors=[];
  try{
   const lower=await requestClosed(api,x.symbol,u===240?5:1,g.end,u===240?48:u,source.asOf);
   if(lower.some(b=>!valid(b)))throw Error('INVALID_LOWER');
   if(lower.some(b=>b.time>=g.time&&b.end<=g.end)){outcome='TRADE_PRESENT_UNRESOLVED';}
   else {
    const cuts=new Set();
    for(const offset of [360,1440]){
     const cut=historicalParams(Math.min(g.end+offset*60000,now-1000),now);
     if(!cut||cut.cut<=g.end||cuts.has(cut.cut))continue;cuts.add(cut.cut);
     const tape=await gapTape(async(p,args)=>{const rows=await api(p,{...args,...cut.params});if(rows.some(r=>!Number.isSafeInteger(Number(r.timestamp))||Number(r.timestamp)>=cut.cut))throw Error('HISTORICAL_CUTOFF_MISMATCH');return rows},x.symbol,g,source.asOf,1);
     methods.push('EXTENDED_HISTORICAL_TAPE:'+tape.status);
     if(tape.status==='UNVERIFIED'){errors.push(tape.reason??'TAPE_UNVERIFIED');break;}
     if(tape.status==='TRADES_PRESENT'){outcome='TRADE_PRESENT_UNRESOLVED';break;}
     if(tickerProof(g,tape,lower,null,Date.now())==='TAPE_BRACKET_AND_LOWER'){outcome='NO_TRADE_SUPPORTED';methods.push('EXTENDED_BRACKET_AND_LOWER');break;}
    }
    if(outcome==='UNKNOWN'&&!errors.length){
     const tape=await gapTape(api,x.symbol,g,source.asOf,1),ticks=await api('v1/ticker',{markets:x.symbol}),observedAt=Date.now();
     if(ticks.length!==1||ticks[0].market!==x.symbol)throw Error('TICKER_SCOPE');
     const ticker=tickerSnapshot(ticks[0],observedAt,source.asOf);
     methods.push('CURRENT_TAPE:'+tape.status,'CURRENT_TICKER:'+ticker.status);
     if(tape.status==='TRADES_PRESENT'||ticker.tradeAt>=g.time&&ticker.tradeAt<g.end)outcome='TRADE_PRESENT_UNRESOLVED';
     else {const proof=tickerProof(g,tape,lower,ticker,observedAt);if(proof){outcome='NO_TRADE_SUPPORTED';methods.push(proof);}}
    }
   }
  }catch(e){errors.push(String(e.message).slice(0,120));}
  results.push({symbol:x.symbol,tf:x.tf,time:x.time,outcome,methods,errors,syntheticBars:0});
 }
 const counts={};for(const r of results)counts[r.outcome]=(counts[r.outcome]??0)+1;
 console.log('DARK_DQ_FOLLOWUP_RESULT '+JSON.stringify({previousRunId:'51551718838',originalSourceRunId:source.sourceRunId,sourceAsOf:source.asOf,observedAt:started,attempted:results.length,counts,stats,syntheticBars:0,productionWrites:0,results}));
 if(stats.halt||results.length!==5)process.exitCode=1;
}
