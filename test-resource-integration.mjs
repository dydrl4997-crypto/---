import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {resourceAdapter} from './resource-integration.mjs';
const root=resolve(process.argv[2]),op=resolve(process.argv[3]),sizes=process.argv[4]?process.argv[4].split(',').map(Number):[60,492];
const temp=await mkdtemp(join(tmpdir(),'dark-resource-regression-')),Q=900000,T=Date.parse('2026-12-31T07:30:00+09:00');
const hash=x=>createHash('sha256').update(x).digest('hex'),iso=x=>new Date(x).toISOString().slice(0,19);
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
const semantic=r=>({markets:r.archive.markets,rows:r.source.results.map(row=>({...row,dataHealth:row.dataHealth.map(({notes,requests,...h})=>h)}))});
const a=await resourceAdapter(root,op,{incremental:true});
try{
 for(const n of sizes){
  const syms=['KRW-BTC',...Array.from({length:n-1},(_,i)=>'KRW-T'+i)],m=mock(T,syms);
  const first=await a.baselineCollector.collectCurrent(root,syms,{api:m.api,now:m.now,cap:2550,gapLimit:0});
  const prev=first.proof;const cold=mock(T+Q,syms),inc=mock(T+Q,syms);
  const x=await a.baselineCollector.collectCurrent(root,syms,{api:cold.api,now:cold.now,cap:2550,gapLimit:0});
  const y=await a.collect(root,syms,{api:inc.api,now:inc.now,cap:2550,gapLimit:0,previousForMarket:async sym=>({schema:prev.schema,asOf:prev.asOf,frames:Object.fromEntries(Object.entries(prev.frames).filter(([k])=>k.startsWith(sym+'|')))})});
  assert.deepEqual(semantic(x),semantic(y));assert(inc.stats().requested<cold.stats().requested);
  // Same captured inputs to actual baseline and integrated full analysis. Real frozen market/position/grade modules.
  x.source.qualityPolicy='V108_RECENT_CORE_V1';x.source.metrics.fullCoverage=n>60;
  const o1=join(temp,n+'-old.json'),o2=join(temp,n+'-new.json');
  const before=hash(JSON.stringify({source:x.source,archive:x.archive}));
  const old=await a.baseline.run(root,x.source,x.archive,o1),next=await a.run(root,x.source,x.archive,o2);
  assert.deepEqual(old,next);assert.equal(hash(JSON.stringify({source:x.source,archive:x.archive})),before);
  assert(next.report.rows.every(r=>Object.keys(r.approvedBranches).length===5&&Object.values(r.approvedBranches).every(b=>b.entryAllowed===false)));
  assert.equal(next.report.ordersEnabled,false);assert.equal(next.report.alertsEnabled,false);
  const hashes=await Promise.all([o1,o2].map(p=>readFile(p).then(hash)));assert.equal(hashes[0],hashes[1]);
  console.log('DARK_RESOURCE_SCOPE_PASS '+JSON.stringify({scope:n,full:n>60,sha256:hashes[0],counts:next.report.approvedCounts,cold:cold.stats(),incremental:inc.stats(),...a.stats()}));
 }
 console.log('DARK_RESOURCE_INTEGRATION_PASS');
}finally{await a.cleanup();await rm(temp,{recursive:true,force:true});}
