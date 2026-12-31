// Full 24h synthetic high-row-count checkpoint test. No network or server.
import assert from 'node:assert/strict';
import {mkdtemp,readdir,stat,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {performance} from 'node:perf_hooks';
import {M} from './trade-flow-research.mjs';
import {checkpointCapture} from './amp-tape-checkpoint.mjs';
const market='KRW-AMP',start=Date.parse('2026-12-31T00:00:00+09:00'),end=start+1440*M,anchor=start-M,now=()=>Date.parse('2027-01-01T11:00:00+09:00'),id0=9007199254740993n,perMinute=40,total=1441*perMinute,p=.59;
const response=a=>({ok:true,text:async()=>JSON.stringify(a)});
let calls=0;
const get=async u=>{
 const x=new URL(u);calls++;
 if(x.pathname.includes('candles')){
  const to=Date.parse(x.searchParams.get('to')+'+09:00'),a=[];
  for(let t=to-M;t>=anchor&&a.length<200;t-=M)a.push({market,unit:1,candle_date_time_utc:new Date(t).toISOString().slice(0,19),candle_date_time_kst:new Date(t+32400000).toISOString().slice(0,19),opening_price:p,trade_price:p,low_price:p,high_price:p,candle_acc_trade_volume:perMinute,candle_acc_trade_price:p*perMinute});
  return response(a);
 }
 const c=x.searchParams.get('cursor'),max=c?Number(BigInt(c)-id0)-1:total-1,a=[];
 for(let i=max;i>=0&&a.length<500;i--){
  const minute=Math.floor(i/perMinute),j=i%perMinute,t=anchor+minute*M+j+1;
  a.push({market,timestamp:t,sequential_id:String(id0+BigInt(i)),trade_price:p,trade_volume:1,ask_bid:j%2?'BID':'ASK'});
 }
 return response(a);
};
const dir=await mkdtemp(join(tmpdir(),'dark-amp-bench-')),t=performance.now();
try{
 const result=await checkpointCapture(dir,start,end,{get,now,pace:async()=>{},deadlineMs:120000});
 assert.equal(result.status,'BOUNDS_REACHED');assert.deepEqual(result.report.coverage,{RECONCILED:1440});
 let bytes=0;for(const f of await readdir(dir))bytes+=(await stat(join(dir,f))).size;
 const before=calls,r=await checkpointCapture(dir,start,end,{get,now,pace:async()=>{}});assert.equal(r.status,'ALREADY_CAPTURED');assert.equal(calls,before);
 console.log(JSON.stringify({marker:'DARK_AMP_CHECKPOINT_BENCH_MOCK_PASS',source:'SYNTHETIC',minutes:1440,inRangeTicks:1440*perMinute,rawRowsIncludingPriorMinute:total,networkMockCalls:calls,rawBodyMiB:result.rawBytes/1048576,totalCheckpointStorageMiB:bytes/1048576,peakProcessRSSMiB:process.resourceUsage().maxRSS/1024,elapsedMs:Math.round(performance.now()-t),includesCompletedReadback:true,productionChanged:false,actualServerMeasured:false}));
}finally{await rm(dir,{recursive:true,force:true});}
