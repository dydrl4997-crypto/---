// Independent bounded 1/3/5m public candle arithmetic; never a trade/grade gate.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const POS=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const Q=900000;
const fields=['open','high','low','close','volume','turnover'];
function clean(b){return fields.every(k=>POS(b[k]))&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);}
export function decode(rows,market,unit,end){
 const step=unit*60000,n=15/unit;
 if(![1,3,5].includes(unit)||!Array.isArray(rows)||rows.length>n+2)throw Error('BAD_RESPONSE');
 const bars=rows.map(x=>{
   let date=String(x.candle_date_time_utc).replace(' ','T');if(!date.endsWith('Z'))date+='Z';
   const time=Date.parse(date),b={time,end:time+step,open:x.opening_price,high:x.high_price,low:x.low_price,close:x.trade_price,volume:x.candle_acc_trade_volume,turnover:x.candle_acc_trade_price};
   if(x.market!==market||Number(x.unit)!==unit||!Number.isSafeInteger(time)||time%step||time>=end||!clean(b))throw Error('BAD_CANDLE_FIELDS');
   return b;
 });
 if(new Set(bars.map(x=>x.time)).size!==bars.length)throw Error('DUPLICATE_CANDLE');
 const selected=bars.filter(x=>x.time>=end-Q&&x.end<=end).sort((a,b)=>a.time-b.time);
 const complete=selected.length===n&&selected.every((x,i)=>x.time===end-Q+i*step);
 if(!complete)return {status:'INCOMPLETE',expected:n,matched:selected.length,aggregate:null};
 const a={time:end-Q,end,open:selected[0].open,high:Math.max(...selected.map(x=>x.high)),low:Math.min(...selected.map(x=>x.low)),close:selected.at(-1).close,volume:selected.reduce((s,x)=>s+x.volume,0),turnover:selected.reduce((s,x)=>s+x.turnover,0)};
 return {status:'COMPLETE_CLOSED_BARS',expected:n,matched:n,aggregate:a};
}
export function compare(a,b){
 if(!a||!b||a.time!==b.time||a.end!==b.end||!clean(a)||!clean(b))return {status:'PARENT_UNVERIFIED'};
 const mismatch=fields.filter(k=>Math.abs(a[k]-b[k])>Math.max(1e-9,Math.abs(b[k])*(['volume','turnover'].includes(k)?1e-7:1e-10)));
 return {status:mismatch.length?'AGGREGATE_MISMATCH':'AGGREGATE_MATCH',mismatch};
}
function test(){
 const end=Q*100,market='KRW-TEST';
 const make=(u)=>Array.from({length:15/u},(_,i)=>({market,unit:u,candle_date_time_utc:new Date(end-Q+i*u*60000).toISOString().slice(0,19),opening_price:1,high_price:2,low_price:1,trade_price:2,candle_acc_trade_volume:u,candle_acc_trade_price:2*u}));
 const parent={time:end-Q,end,open:1,high:2,low:1,close:2,volume:15,turnover:30};
 for(const u of [1,3,5]){let a=make(u);assert.equal(compare(decode(a,market,u,end).aggregate,parent).status,'AGGREGATE_MATCH');assert.equal(decode(a.slice(1),market,u,end).status,'INCOMPLETE');assert.throws(()=>decode([...a,a[0]],market,u,end),/DUPLICATE/);}
 assert.equal(compare({...parent,close:1},parent).status,'AGGREGATE_MISMATCH');
 console.log('PASS synthetic lower-frame contiguous bars, gaps, duplicates, mismatches; no raw trade reconciliation');
}
async function main(){
 const [root,source,priorPath,currentPath,out]=process.argv.slice(2);if(!out)throw Error('ARGS');
 const old=JSON.parse(await readFile(priorPath)),r=JSON.parse(await readFile(currentPath)),c=JSON.parse(await readFile(resolve(source,'candles.json'))),snap=JSON.parse(await readFile(resolve(source,'latest.json')));
 for(const x of [old,r])assert(x.ordersEnabled===false&&x.alertsEnabled===false&&x.entryAllowed===false);
 assert.equal(r.asOf,snap.analysisAsOf);assert.equal(r.stateReceipt.asOf,r.asOf);
 const end=r.asOf;let selected=new Map();
 function add(report,reason,limit){for(const row of report.rows){if(selected.size>=limit)break;if(row.branches.some(x=>['B','BPLUS'].includes(x.grade))){if(!selected.has(row.symbol))selected.set(row.symbol,[]);selected.get(row.symbol).push(reason);}}}
 add(old,'LAST_PUBLISHED_B_BPLUS',2);add(r,'CURRENT_B_BPLUS',4);
 const load=n=>import(pathToFileURL(resolve(root,'server',n)).href),{makeApiV83}=await load('trade-api-v83.mjs'),{paceApi}=await load('stability-v104.mjs');
 const api=paceApi(makeApiV83(),undefined,150);let requests=0,rateStopped=false;
 const results=[];
 for(const [market,reasons] of selected){
  const row={market,reasons,frames:[]};const parent=(c.markets[market]?.['15m']||[]).filter(b=>b.time===end-Q&&b.end===end);
  const gap=Object.values(snap.operations?.queue||{}).some(x=>x.symbol===market&&x.tf==='15m'&&x.time===end-Q);
  const verified=parent.length===1&&c.verified[market]?.['15m']===end&&!gap;
  row.parent15mVerified=verified;
  for(const unit of [1,3,5]){
   if(rateStopped){row.frames.push({unit,status:'RATE_LIMIT_STOP'});continue;}
   try{
    requests++;const to=new Date(end+9*3600000).toISOString().slice(0,19);
    const raw=await api('v1/candles/minutes/'+unit,{market,to,count:15/unit+2});
    const d=decode(raw,market,unit,end);const comparison=verified?compare(d.aggregate,parent[0]):{status:'PARENT_UNVERIFIED'};
    row.frames.push({unit,barStatus:d.status,matched:d.matched,expected:d.expected,...comparison});
   }catch(e){const msg=String(e.message);if(/429|418/.test(msg))rateStopped=true;row.frames.push({unit,status:'UNKNOWN',reason:msg.slice(0,120)});}
  }
  results.push(row);
 }
 const result={schema:'dark-lower-frame-independent-arithmetic-v1',actualGitHubRunId:process.env.GITHUB_RUN_ID,slot:end,selected:results.length,requests,results,tradeTapeVerified:false,gradeOverride:false,entryOverride:false,ordersEnabled:false,alertsEnabled:false,aggregationTolerance:'price rel1e-10, volume/turnover rel1e-7, abs1e-9; not original grade threshold'};
 await writeFile(out,JSON.stringify(result));console.log('DARK_ACTUAL_LOWER_FRAME_BARS '+JSON.stringify(result));
}
if(process.argv[2]==='--test')test();else await main();
