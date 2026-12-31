// Offline complete scanner comparison, one 492-symbol snapshot per independent process.
// No live API, no live report/state writes. Linux cgroup memory includes child Python.
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [rootArg,opArg,stageArg,mode]=process.argv.slice(2);
assert(['baseline','optimized'].includes(mode),'MODE');
const root=resolve(rootArg),op=resolve(opArg),stage=resolve(stageArg),Q=900000,T=Date.parse('2026-12-31T07:30:00+09:00');
const iso=x=>new Date(x).toISOString().slice(0,19);
const load=p=>import(pathToFileURL(p).href);
const temp=await mkdtemp(join(tmpdir(),'dark-resource-server-bench-'));
function mock(slot,syms){
 const now=slot+61000;let calls=0,requested=0;
 const api=async(p,a)=>{
  calls++;if(p==='v1/market/all')return syms.map((market,i)=>({market,korean_name:market,market_warning:i%19===8?'CAUTION':'NONE'}));
  if(p==='v1/ticker')return a.markets.split(',').map((market)=>({market,trade_price:100,trade_timestamp:market.endsWith('7')?now-180000:now-1000,timestamp:now-500,acc_trade_price_24h:market.endsWith('3')?1e7:1e9}));
  const u=+p.split('/').at(-1),end=Date.parse(a.to.replace(' ','T')+'+09:00'),step=u*60000;requested+=a.count;
  const ix=syms.indexOf(a.market);
  const price=x=>100+Math.sin(x/step/8)*.5+(ix%3===1?(x-T)/step*.015:ix%3===2?-(x-T)/step*.015:0);
  return Array.from({length:a.count},(_,i)=>{const x=end-(i+1)*step,c=price(x),o=price(x-step),v=1e6*(1+(Math.abs(Math.floor(x/step))%5)/10);return {market:a.market,unit:u,candle_date_time_utc:iso(x),candle_date_time_kst:iso(x+32400000),opening_price:o,high_price:Math.max(c,o)+.2,low_price:Math.min(c,o)-.2,trade_price:c,candle_acc_trade_volume:v,candle_acc_trade_price:v*c};}).filter(x=>!(ix%17===3&&u===15&&Date.parse(x.candle_date_time_utc+'Z')===T-5*Q));
 };
 return {api,now:()=>now,stats:()=>({calls,requested})};
}

async function groupStats(){
 const text=await readFile('/proc/self/cgroup','utf8');
 const path=text.split('\n').find(l=>l.startsWith('0::'))?.slice(3);
 if(!path||path==='/')return {cgroupPeakMiB:null,oom:null,oomKill:null};
 const dir=join('/sys/fs/cgroup',path);
 try{
  const peak=Number((await readFile(join(dir,'memory.peak'),'utf8')).trim());
  const events=Object.fromEntries((await readFile(join(dir,'memory.events'),'utf8')).trim().split('\n').map(l=>l.split(' ')));
  const opt=async name=>{try{const n=Number((await readFile(join(dir,name),'utf8')).trim());return Number.isFinite(n)?+(n/1048576).toFixed(2):null;}catch{return null;}};
  return {cgroupPeakMiB:Number.isFinite(peak)?+(peak/1048576).toFixed(2):null,swapPeakMiB:await opt('memory.swap.peak'),swapAtEndMiB:await opt('memory.swap.current'),oom:Number(events.oom),oomKill:Number(events.oom_kill)};
 }catch{return {cgroupPeakMiB:null,oom:null,oomKill:null};}
}
async function digest(file){
 const h=createHash('sha256');for await(const chunk of createReadStream(file))h.update(chunk);return h.digest('hex');
}
let a=null;
try{
 const start=performance.now(),n=492,syms=['KRW-BTC',...Array.from({length:n-1},(_,i)=>'KRW-T'+i)],m=mock(T+Q,syms);
 let collect,run;
 if(mode==='baseline'){
  collect=(await load(join(op,'current-v108-collect-daily.mjs'))).collectCurrent;
  run=(await load(join(op,'current-v108-snapshot.mjs'))).run;
 }else{
  a=await (await load(join(stage,'resource-integration.mjs'))).resourceAdapter(root,op,{dedup:true,partition:true,incremental:false});
  collect=a.collect;run=a.run;
 }
 const c=await collect(root,syms,{api:m.api,now:m.now,cap:2550,gapLimit:0});
 c.proof=null;
 c.source.qualityPolicy='V108_RECENT_CORE_V1';c.source.metrics.fullCoverage=true;
 const afterCollect=performance.now(),out=join(temp,'report.json');
 const result=await run(root,c.source,c.archive,out);
 assert.equal(result.report.rows.length,n);
 assert(result.report.rows.every(r=>Object.keys(r.approvedBranches).length===5&&Object.values(r.approvedBranches).every(b=>b.entryAllowed===false)));
 assert.equal(result.report.ordersEnabled,false);assert.equal(result.report.alertsEnabled,false);
 const sha256=await digest(out);const g=await groupStats();
 console.log('DARK_RESOURCE_FULL_BENCH '+JSON.stringify({mode,scope:n,sha256,counts:result.report.approvedCounts,collectMs:Math.round(afterCollect-start),elapsedMs:Math.round(performance.now()-start),nodePeakMiB:+(process.resourceUsage().maxRSS/1024).toFixed(2),...g,...m.stats(),...(a?.stats()??{})}));
}finally{if(a)await a.cleanup();await rm(temp,{recursive:true,force:true});}
