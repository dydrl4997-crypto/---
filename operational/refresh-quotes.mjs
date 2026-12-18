// Read-only v110 extension: preserve immutable scan and closed-candle strategy;
// append final public ticker observations as explicitly timestamped sidecar.
import {readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
export async function collectQuotes(source,api,tickerSnapshot,clock=Date.now){
 const asOf=source.analysisAsOf,startedAt=clock(),deadline=asOf+900000-20000;
 if(!source.metrics?.fullCoverage||source.finishedAt>startedAt||startedAt>=deadline||!['OK','PARTIAL'].includes(source.status))throw Error('QUOTE_REFRESH_SOURCE_OR_SLOT_INVALID');
 const syms=source.results.map(r=>r.symbol),rows={},errors=[];let requests=0;
 if(new Set(syms).size!==syms.length||!syms.length)throw Error('QUOTE_REFRESH_SCOPE_INVALID');
 for(let i=0;i<syms.length;i+=45){
  if(clock()>=deadline)break;
  const batch=syms.slice(i,i+45);let data=[];
  try{requests++;data=await api('v1/ticker',{markets:batch.join(',')});if(!Array.isArray(data))throw Error('INVALID_TICKER_RESPONSE');}
  catch(e){data=[];errors.push({batch:i/45,reason:String(e.message)});}
  const observedAt=clock();
  for(const symbol of batch){
   const match=data.filter(x=>x.market===symbol),quote=tickerSnapshot(match.length===1?match[0]:null,observedAt,asOf);
   if(quote.status==='FRESH'&&observedAt-quote.tradeAt>60000)quote.status='STALE';
   rows[symbol]={quote,quoteStatus:quote.status,flowStatus:'NOT_REQUESTED'};
  }
 }
 const finishedAt=clock();for(const x of Object.values(rows)){if(x.quoteStatus==='FRESH'&&finishedAt-x.quote.observedAt>60000)x.quoteStatus=x.quote.status='STALE';}const fresh=Object.values(rows).filter(x=>x.quoteStatus==='FRESH').length;
 return {version:'11.0-candidate-evidence',asOf,startedAt,finishedAt,status:finishedAt<deadline?'COMPLETE':'EXPIRED',rows,errors,requests,eligible:syms.length,quoteRequested:Object.keys(rows).length,quoteFresh:fresh,ordersEnabled:false,alertsEnabled:false};
}
async function main(){
 const [root,dir]=process.argv.slice(2);if(!root||!dir)throw Error('usage: refresh-quotes.mjs scanner source-output');
 const load=n=>import(pathToFileURL(resolve(root,'server',n)).href);
 const {paceApi}=await load('stability-v104.mjs'),{makeApiV83}=await load('trade-api-v83.mjs'),{tickerSnapshot}=await load('evidence-v85.mjs');
 const source=JSON.parse(await readFile(resolve(dir,'latest.json'),'utf8'));
 const report=await collectQuotes(source,paceApi(makeApiV83(fetch),undefined,100),tickerSnapshot);
 if(report.status!=='COMPLETE')throw Error('QUOTE_REFRESH_EXPIRED');
 const path=resolve(dir,'candidate-evidence-v110.json');await writeFile(path+'.tmp',JSON.stringify(report));await rename(path+'.tmp',path);
 console.log('DARK_FINAL_QUOTES '+JSON.stringify({eligible:report.eligible,requested:report.quoteRequested,fresh:report.quoteFresh,requests:report.requests,errors:report.errors.length,status:report.status}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
