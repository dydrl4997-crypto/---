import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {M} from './trade-flow-research.mjs';
import {checkpointCapture,readCompletedCheckpoint} from './amp-tape-checkpoint.mjs';
const root=await mkdtemp(join(tmpdir(),'dark-amp-checkpoint-')),start=Date.parse('2026-12-31T20:00:00+09:00'),end=start+30*M,now=()=>Date.parse('2027-01-01T11:00:00+09:00'),market='KRW-AMP',rows=[],bars=[];
let id=9007199254740993n;
for(let i=-1;i<30;i++){
 const t=start+i*M,p=.59,b=i<15?30:150,s=i<15?70:50;
 bars.unshift({market,candle_date_time_utc:new Date(t).toISOString().slice(0,19),candle_date_time_kst:new Date(t+9*3600000).toISOString().slice(0,19),unit:1,opening_price:p,trade_price:p,low_price:p,high_price:p,candle_acc_trade_volume:b+s,candle_acc_trade_price:p*(b+s)});
 rows.unshift({market,timestamp:t+1,sequential_id:String(id++),trade_price:p,trade_volume:b,ask_bid:'BID'});
 rows.unshift({market,timestamp:t+2,sequential_id:String(id++),trade_price:p,trade_volume:s,ask_bid:'ASK'});
}
const response=a=>({ok:true,text:async()=>JSON.stringify(a)});
let calls=0,stop=true;
const get=async u=>{calls++;const x=new URL(u);if(x.pathname.includes('candles'))return response(bars);if(x.searchParams.has('cursor'))return stop?{ok:false,status:429}:response(rows.slice(25));return response(rows.slice(0,25));};
const opts={get,now,pace:async()=>{},maxPages:3};
try{
 const p=join(root,'capture');
 await assert.rejects(()=>checkpointCapture(p,start,end,opts),/HTTP_429/);
 assert.deepEqual((await readdir(p)).sort(),['manifest.json','page-0001.json','page-0002.json']);
 assert.equal(calls,3);
 const first=await readFile(join(p,'page-0001.json'),'utf8'),second=await readFile(join(p,'page-0002.json'),'utf8');
 stop=false;const r=await checkpointCapture(p,start,end,opts);
 assert.equal(r.status,'BOUNDS_REACHED');assert.equal(r.cache,2);assert.equal(r.network,1);assert.deepEqual(r.report.coverage,{RECONCILED:30});
 assert.equal(await readFile(join(p,'page-0001.json'),'utf8'),first);assert.equal(await readFile(join(p,'page-0002.json'),'utf8'),second);
 const final=await readCompletedCheckpoint(p);assert.equal(final.cap.source,'SYNTHETIC');assert.deepEqual(final.report.coverage,{RECONCILED:30});assert(!(await readdir(p)).includes('capture.json'));
 const n=calls,r2=await checkpointCapture(p,start,end,opts);assert.equal(r2.status,'ALREADY_CAPTURED');assert.equal(calls,n);
 await assert.rejects(()=>checkpointCapture(p,start,end,{...opts,now:()=>now()+86400000}),/SCOPE_OR_KST_DAY_CHANGED/);
 const tamper=JSON.parse(first);tamper.body+=' ';await writeFile(join(p,'page-0001.json'),JSON.stringify(tamper));await assert.rejects(()=>checkpointCapture(p,start,end,opts),/RAW_DIGEST/);
 const locked=join(root,'locked');await mkdir(locked,{mode:0o700});await writeFile(join(locked,'capture.lock'),'unrelated',{mode:0o600});await assert.rejects(()=>checkpointCapture(locked,start,end,opts),/EEXIST/);assert.equal(await readFile(join(locked,'capture.lock'),'utf8'),'unrelated');
 const guard=join(root,'guard');let checks=0;
 await assert.rejects(()=>checkpointCapture(guard,start,end,{...opts,resourceCheck:async()=>{if(++checks>1)throw Error('RESOURCE_STOP');}}),/RESOURCE_STOP/);
 assert.deepEqual((await readdir(guard)).sort(),['manifest.json','page-0001.json']);
 let clock=now();const timed=join(root,'timed');
 const timedGet=async u=>{clock+=10000;return get(u);};
 await assert.rejects(()=>checkpointCapture(timed,start,end,{...opts,get:timedGet,now:()=>clock,deadlineMs:15000}),/TIME_BUDGET/);
 assert.deepEqual((await readdir(timed)).sort(),['manifest.json','page-0001.json']);
 console.log(JSON.stringify({marker:'DARK_AMP_CHECKPOINT_MOCK_PASS',source:'SYNTHETIC',preservedPagesAfter429:2,resumedNetworkCalls:1,resumedCachedPages:2,reconciledMinutes:30,checks:['immutable pages','completed no re-download','tamper stop','different KST day stop','lock safety','resource stop','time stop'],productionChanged:false,actualMarketVerified:false}));
}finally{await rm(root,{recursive:true,force:true});}
