import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import {mkdir,writeFile} from 'node:fs/promises';
import {inspectDaily,canReuseDaily} from './incremental-daily-boundary.mjs';
const [root,out]=process.argv.slice(2),load=p=>import(pathToFileURL(resolve(root,p)).href);
const {makeApiV83}=await load('server/trade-api-v83.mjs'),{paceApi}=await load('server/stability-v81.mjs'),{kstString}=await load('js/data-health.mjs');
const D=86400000,K=32400000,N=Date.now(),mid=Math.floor((N+K)/D)*D-K;
const cutoffs=[mid,mid+9*3600000,N];if(cutoffs[1]>=N)throw Error('SLOT_NOT_AVAILABLE');
const api=paceApi(makeApiV83(fetch),undefined,150),summary={schema:'dark-daily-real-boundary-v1',provenance:'ACTUAL_BITHUMB_PUBLIC_DAILY',startedAt:N,cutoffs,requests:0,errors:0,tests:[],ordersEnabled:false,alertsEnabled:false,productionPublished:false};
try{
 for(const market of ['KRW-BTC','KRW-ETH','KRW-SOL']){
  let first;
  for(const cutoff of cutoffs){
   summary.requests++;
   try{
    const raw=await api('v1/candles/days',{market,to:kstString(cutoff),count:3}),a=inspectDaily(raw,market,cutoff);
    const row={market,cutoff,gridOffsetUtcMs:a.gridOffsetUtcMs,latestClosedEnd:a.latestClosedEnd,expectedClosedEnd:a.expectedClosedEnd,latestVerified:a.latestVerified,closedCount:a.closed.length,provisionalCount:a.provisional.length,provisionalExcluded:a.closed.every(b=>b.end<=cutoff)};
    if(first){row.reuseFromMidnight=canReuseDaily(first,cutoff);row.reuseMatches=first.latestClosedEnd===a.latestClosedEnd&&['time','end','open','high','low','close','volume','turnover'].every(k=>first.closed.at(-1)[k]===a.closed.at(-1)[k]);row.sameGrid=first.gridOffsetUtcMs===a.gridOffsetUtcMs;}
    else{first=a;row.nextBoundaryBlocked=!canReuseDaily(first,first.expectedClosedEnd+D);}
    summary.tests.push(row);
   }catch(e){summary.errors++;summary.tests.push({market,cutoff,error:String(e.message).slice(0,200)})}
  }
 }
 summary.result=summary.tests.length===9&&summary.errors===0&&summary.tests.every(r=>r.latestVerified&&r.provisionalExcluded&&(r.reuseFromMidnight===undefined?r.nextBoundaryBlocked:r.reuseFromMidnight===r.reuseMatches&&r.sameGrid))?'DAILY_OBSERVED_GRID_PASS':'DAILY_UNVERIFIED';
}catch(e){summary.result='TEST_ERROR';summary.error=String(e.message)}
finally{summary.finishedAt=Date.now();await mkdir(out,{recursive:true});await writeFile(resolve(out,'summary.json'),JSON.stringify(summary));console.log('DARK_DAILY_BOUNDARY '+JSON.stringify(summary));if(summary.result!=='DAILY_OBSERVED_GRID_PASS')process.exitCode=1}
