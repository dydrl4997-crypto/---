// Read-only, fixed historical targets. No grades, orders, alerts or feed writes.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {proveNoTrade} from './gap-audit-v108.mjs';
const units={'15m':15,'30m':30,'1h':60,'4h':240};
const lowers={15:[5,1],30:[15,5,1],60:[15,5,1],240:[60,15,5]};
const valid=b=>['time','end','open','close','high','low','volume','turnover'].every(k=>Number.isFinite(b?.[k]))&&b.end>b.time&&b.low>0&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&b.volume>0&&b.turnover>0;
const near=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(Math.abs(a),Math.abs(b),1e-12);
const same=(a,b)=>a.time===b.time&&a.end===b.end&&['open','close','high','low','volume','turnover'].every(k=>near(a[k],b[k]));
const day=t=>Math.floor((t+32400000)/86400000);
export function historicalParams(t,now){
 const cut=Math.floor(t/1000)*1000,daysAgo=day(now)-day(cut);
 if(cut>now||daysAgo<0||daysAgo>7)return null;
 const to=new Date(cut+32400000).toISOString().slice(11,19);
 return {cut,params:{to,...(daysAgo?{daysAgo}:{})}};
}
export async function probeTarget({x,asOf,now,api,requestClosed,gapTape,aggregateExact}){
 const u=units[x.tf],g={time:x.time,end:x.time+u*60000};
 if(!u||!/^KRW-[A-Z0-9]+$/.test(x.symbol)||!Number.isSafeInteger(x.time)||g.end>asOf||g.end>now)throw Error('UNSAFE_TARGET');
 const methods=[],errors=[],lowerSets=[],candidates=[];let positive=false,halt=false;
 const request=async(unit,count)=>{
  if(halt)return null;
  try{const rows=await requestClosed(api,x.symbol,unit,g.end,count,asOf);
   if(rows.some(b=>!valid(b)))throw Error('INVALID_REAL_BAR');
   return rows;
  }catch(e){errors.push(String(e.message).slice(0,120));if(/BUDGET|429|503/.test(String(e.message)))halt=true;return null;}
 };
 const direct=await request(u,8);const hit=direct?.find(b=>b.time===g.time&&b.end===g.end);
 if(hit){candidates.push({method:'DIRECT_REAL',bar:hit});positive=true;}
 for(const l of lowers[u]){
  const rows=await request(l,u/l);if(!rows)continue;
  const part=rows.filter(b=>b.time>=g.time&&b.end<=g.end);
  if(part.length)positive=true;
  lowerSets.push({unit:l,rows,part});
  const agg=aggregateExact(part,g.time,u,l);
  if(agg&&valid(agg))candidates.push({method:'AGGREGATE_REAL_'+l,bar:agg});
 }
 if(candidates.length){
  const first=candidates[0].bar;
  // A partial child or a conflicting complete parent cannot contradict a recovery.
  const conflict=candidates.some(c=>!same(first,c.bar))||lowerSets.some(({part})=>part.some(b=>b.high>first.high&&!near(b.high,first.high)||b.low<first.low&&!near(b.low,first.low))||['volume','turnover'].some(k=>{const sum=part.reduce((s,b)=>s+b[k],0);return sum>first[k]&&!near(sum,first[k]);}));
  return {symbol:x.symbol,tf:x.tf,time:x.time,outcome:conflict||errors.length?'CONFLICT_OR_INCOMPLETE':'RECOVERED_REAL',methods:candidates.map(c=>c.method),errors,syntheticBars:0};
 }
 if(positive)return {symbol:x.symbol,tf:x.tf,time:x.time,outcome:'TRADE_PRESENT_UNRESOLVED',methods,errors,syntheticBars:0};
 // A failed request must not be mistaken for an empty response. The historical
 // tape is a one-page observation only; never stitch or guess IDs.
 if(!errors.length&&!halt)for(const offset of [30,120]){
  const cut=historicalParams(Math.min(g.end+offset*60000,now-1000),now);
  if(!cut||cut.cut<=g.end)continue;
  const tape=await gapTape(async(p,args)=>{
   const rows=await api(p,{...args,...cut.params});
   if(!Array.isArray(rows)||rows.some(r=>!Number.isSafeInteger(Number(r.timestamp))||Number(r.timestamp)>=cut.cut))throw Error('HISTORICAL_CUTOFF_MISMATCH');
   return rows;
  },x.symbol,g,asOf,1);
  methods.push('HISTORICAL_TAPE:'+tape.status);
  if(tape.status==='UNVERIFIED'){errors.push(tape.reason??'TAPE_UNVERIFIED');break;}
  if(tape.status==='TRADES_PRESENT')return {symbol:x.symbol,tf:x.tf,time:x.time,outcome:'TRADE_PRESENT_UNRESOLVED',methods,errors,syntheticBars:0};
  // Require independent, exact historical lower bars, no positive child in any
  // queried timeframe, a clean one-page bracket and a lower bar before the gap.
  if(lowerSets.some(({rows})=>proveNoTrade({g,tape,lower:rows,ticker:null,observedAt:now})==='TAPE_BRACKET_AND_LOWER')){
   return {symbol:x.symbol,tf:x.tf,time:x.time,outcome:'NO_TRADE_SUPPORTED',methods:[...methods,'HISTORICAL_TAPE_BRACKET_AND_LOWER'],errors,syntheticBars:0};
  }
 }
 return {symbol:x.symbol,tf:x.tf,time:x.time,outcome:'UNKNOWN',methods,errors,syntheticBars:0};
}
export async function main(root,sourcePath){
 const imp=p=>import(pathToFileURL(resolve(root,p)).href);
 const {requestClosed,gapTape}=await imp('server/repair-v87.mjs');
 const {aggregateExact}=await imp('server/recovery.mjs');
 const {makeApiV83}=await imp('server/trade-api-v83.mjs');
 const {paceApi}=await imp('server/stability-v81.mjs');
 const source=JSON.parse(await readFile(sourcePath,'utf8')),now=Date.now(),start=now,stats={calls:0,errors:0,halt:null};
 if(source.targets.length!==20||source.targets.some(t=>t.outcome!=='UNKNOWN')||new Set(source.targets.map(t=>t.symbol+'|'+t.tf+'|'+t.time)).size!==20)throw Error('FIXED_SCOPE');
 const allowed=new Set(source.targets.map(t=>t.symbol)),backend=paceApi(makeApiV83(),undefined,250);
 const api=async(p,args)=>{
  if(stats.halt||stats.calls>=140||Date.now()-start>180000)throw Error(stats.halt??'BUDGET_STOP');
  if(!/^(v1\/candles\/minutes\/(1|5|15|30|60|240)|v1\/trades\/ticks)$/.test(p)||!allowed.has(args.market))throw Error('SCOPE_DENIED');
  stats.calls++;try{return await backend(p,args);}catch(e){stats.errors++;if(/429|503/.test(String(e.message)))stats.halt='RATE_OR_SERVICE_STOP';throw e;}
 };
 const results=[];
 for(const x of source.targets){if(stats.halt)break;results.push(await probeTarget({x,asOf:source.asOf,now,api,requestClosed,gapTape,aggregateExact}));}
 const counts={};for(const r of results)counts[r.outcome]=(counts[r.outcome]??0)+1;
 console.log('DARK_DQ_FIXED_RESULT '+JSON.stringify({sourceRunId:source.sourceRunId,sourceAsOf:source.asOf,observedAt:now,baselineUnknown:20,attempted:results.length,counts,stats,finishedAt:Date.now(),syntheticBars:0,productionWrites:0,results}));
 if(stats.halt||results.length!==20)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main(...process.argv.slice(2));
