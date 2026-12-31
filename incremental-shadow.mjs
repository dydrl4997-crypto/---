// Research only. Frozen engine adapter, synthetic API, never touches live services or cache.
import {readFile,writeFile,mkdtemp,mkdir,rm,lstat,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const MiB=1048576,Q=900000,DAY=86400000,SCHEMA='dark-current-candle-proof-v1',TF=['15m','30m','1h','4h'],BASE=Date.parse('2026-12-31T07:30:00+09:00');
const hashes={'current-v108-collect-daily.mjs':'9447845485b8ad5ebdc7c030e5c73c23bb4947f20cd4139c5591234be9fe4630','incremental-candles-v2.mjs':'114a866a109d6ca457e43c8e62e5516ec013516807e8b91bc7e69bb9018d6b07','gap-audit-v108.mjs':'da07a086e54bfd1b8e6939003577094cd91f67e9be65ad08978ddadeba1961de','core-quality-v108.mjs':'4d2a06179130494293a724f5546d944aaa8f0b79d55a2d4f3663c1cfea1dbede'};
const digest=x=>createHash('sha256').update(x).digest('hex'),hash=x=>digest(JSON.stringify(x));
const marketOK=x=>typeof x==='string'&&/^KRW-[A-Z0-9]{1,32}$/.test(x);
function once(s,a,b){assert.equal(s.split(a).length,2,'PATCH_ANCHOR '+a);return s.replace(a,b);}
export async function makeCollector(operational){
 const dir=await mkdtemp(join(tmpdir(),'dark-incremental-shadow-'));
 try{
  for(const [f,h] of Object.entries(hashes)){const b=await readFile(join(operational,f));assert.equal(digest(b),h,'FROZEN_SOURCE_MISMATCH '+f);await writeFile(join(dir,f),b);}
  const f='current-v108-collect-daily.mjs';let base=await readFile(join(dir,f),'utf8');
  // Omit unused snapshot CLI only; retain entire collection, quality, and repair path.
  base=once(base,"import {run} from './current-v108-snapshot.mjs';",'');
  const tail=base.indexOf('if(process.argv[1]&&import.meta.url===');assert(tail>0);base=base.slice(0,tail);
  await writeFile(join(dir,'baseline.mjs'),base);
  let s=once(base,'previous=null,flowSymbols=[]','previous=null,previousForMarket=null,flowSymbols=[]');
  s=once(s,'if(previous&&(previous.schema!==SCHEMA','if(previous&&previousForMarket)throw Error("AMBIGUOUS_PRIOR");\n if(previousForMarket&&typeof previousForMarket!=="function")throw Error("INVALID_PRIOR_LOADER");\n if(previous&&(previous.schema!==SCHEMA');
  s=once(s,"const sets={},meta={};for(const tf of Object.keys(units)){","const prior=previousForMarket?await previousForMarket(sym,slot):previous;if(prior&&(prior.schema!==SCHEMA||!Number.isSafeInteger(prior.asOf)||prior.asOf>=slot))throw Error('PREVIOUS_PROOF_CUTOFF');const sets={},meta={};for(const tf of Object.keys(units)){");
  s=once(s,'prev=previous?.frames?.[key]','prev=prior?.frames?.[key]');
  s=once(s,'prev.asOf!==previous.asOf','prev.asOf!==prior.asOf');
  // Alias only exact same ordered bar references. If they differ, preserve independent archive.
  s=once(s,'const archive=r.archive.slice(-200);frames[key]','const tail=r.archive.slice(-200);const archive=tail.length===r.bars.length&&tail.every((b,i)=>b===r.bars[i])?r.bars:tail;frames[key]');
  s=once(s,'const archive=b.slice(-200);frames[key]','const archive=b.length<=200?b:b.slice(-200);frames[key]');
  await writeFile(join(dir,'candidate.mjs'),s);
  return {dir,cleanup:()=>rm(dir,{recursive:true,force:true})};
 }catch(e){await rm(dir,{recursive:true,force:true});throw e;}
}
function shardPath(dir,sym){assert(marketOK(sym),'BAD_MARKET');return join(dir,sym+'.json');}
function validate(p,sym,slot){
 if(p?.schema!==SCHEMA||p.market!==sym||!Number.isSafeInteger(p.asOf)||p.asOf%Q||p.asOf>=slot||!p.frames||typeof p.frames!=='object'||Array.isArray(p.frames))throw Error('SHARD_IDENTITY_OR_CUTOFF');
 for(const [k,f] of Object.entries(p.frames)){
  if(!TF.includes(f?.tf)||k!==sym+'|'+f.tf||f.market!==sym||f.asOf!==p.asOf||!Array.isArray(f.archive)||f.archive.length>200||f.hash!==hash(f.archive)||typeof f.sourceVerified!=='boolean')throw Error('SHARD_FRAME_PROOF_MISMATCH');
 }
 return p;
}
export async function readShard(dir,sym,slot){
 const file=shardPath(dir,sym);let st;try{st=await lstat(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
 if(!st.isFile()||st.isSymbolicLink()||st.size>512*1024)throw Error('SHARD_FILE_UNSAFE');
 const env=JSON.parse(await readFile(file,'utf8'));if(env?.sha256!==hash(env.payload))throw Error('SHARD_DIGEST_MISMATCH');
 return validate(env.payload,sym,slot);
}
// Scratch-only writes to a new generation. Never replace existing shards or real historical data.
async function saveShards(dir,proof,symbols){
 await mkdir(dir,{mode:0o700});
 for(const sym of symbols){const frames={};for(const tf of TF){const k=sym+'|'+tf;if(proof.frames[k])frames[k]=proof.frames[k];}
  const payload=validate({schema:SCHEMA,market:sym,asOf:proof.asOf,frames},sym,proof.asOf+Q);
  await writeFile(shardPath(dir,sym),JSON.stringify({payload,sha256:hash(payload)}),{flag:'wx',mode:0o600});
 }
}
const symbols=n=>['KRW-BTC',...Array.from({length:n-1},(_,i)=>'KRW-T'+i)];
function mock(slot,syms,fault=null){
 let calls=0,candleCalls=0,barRequests=0,barReceived=0;const now=slot+61000,iso=x=>new Date(x).toISOString().slice(0,19);
 const api=async(p,a)=>{
  calls++;if(p==='v1/market/all')return syms.map(market=>({market,korean_name:market,market_warning:'NONE'}));
  if(p==='v1/ticker')return a.markets.split(',').map(market=>({market,trade_price:100,trade_timestamp:now-1000,timestamp:now-500,acc_trade_price_24h:1e9}));
  if(fault==='rate')throw Error('HTTP 429');
  const u=+p.split('/').at(-1),end=Date.parse(a.to.replace(' ','T')+'+09:00'),step=u*60000;
  candleCalls++;barRequests+=a.count;
  const rows=Array.from({length:a.count},(_,i)=>{const x=end-(i+1)*step;if(fault==='unknown-gap'&&u===15&&a.market===syms[0]&&x===BASE-Q)return null;return {market:a.market,unit:u,candle_date_time_utc:iso(x),candle_date_time_kst:iso(x+32400000),opening_price:100,high_price:fault==='conflict'&&u===15&&a.market===syms[0]&&i===1?102:101,low_price:99,trade_price:100,candle_acc_trade_volume:fault==='unknown-gap'?1e6*u/15:1e6,candle_acc_trade_price:fault==='unknown-gap'?1e8*u/15:1e8};}).filter(Boolean);
  barReceived+=rows.length;return rows;
 };
 return {api,now:()=>now,stats:()=>({calls,candleCalls,barRequests,barReceived})};
}
const load=(d,name)=>import(pathToFileURL(join(d,name+'.mjs')).href).then(x=>x.collectCurrent);
const semantic=r=>({markets:r.archive.markets,rows:r.source.results.map(row=>({...row,dataHealth:row.dataHealth.map(({notes,requests,...h})=>h)}))});
function aliasCount(r){let count=0,total=0;for(const [sym,sets] of Object.entries(r.archive.markets))for(const [tf,b] of Object.entries(sets)){const f=r.proof.frames[sym+'|'+tf];if(f){total++;if(f.archive===b)count++;}}return {count,total};}
const rss=()=>Math.round(process.resourceUsage().maxRSS/1024*100)/100;
async function child(root,dir,cache,n,mode,slot){
 const collect=await load(dir,mode==='lazy'?'candidate':'baseline'),syms=symbols(n),api=mock(slot,syms);
 const opts={api:api.api,now:api.now,cap:2550,gapLimit:0};
 if(mode==='eager')opts.previous=JSON.parse(await readFile(join(cache,'monolith.json'),'utf8'));
 if(mode==='lazy')opts.previousForMarket=(sym,t)=>readShard(join(cache,'shards'),sym,t);
 const before=rss(),start=Date.now();const r=await collect(root,syms,opts),peak=rss(),elapsedMs=Date.now()-start;
 assert.equal(r.source.total,n);assert(r.source.results.every(x=>x.entryAllowed===false));
 // Retain all resulting source + archive + proof through measurement, then compare semantic digest.
 console.log(JSON.stringify({n,mode,slot,api:api.stats(),modes:r.stats.modes,alias:aliasCount(r),peakRssMiB:peak,beforePeakMiB:before,elapsedMs,digest:hash(semantic(r)),quality:r.source.results.reduce((a,x)=>(a[x.dataStatus]=(a[x.dataStatus]??0)+1,a),{})}));
}
async function main(){
 const [root0,op0]=process.argv.slice(2);if(!root0||!op0)throw Error('SCANNER_AND_OPERATIONAL_REQUIRED');
 const root=resolve(root0),op=resolve(op0),work=await mkdtemp(join(tmpdir(),'dark-incremental-fixture-')),c=await makeCollector(op);
 try{
  const baseline=await load(c.dir,'baseline'),candidate=await load(c.dir,'candidate'),report=[];
  for(const n of [60,492]){
   const cache=join(work,String(n));await mkdir(cache);const syms=symbols(n),m=mock(BASE,syms);
   const seed=await baseline(root,syms,{api:m.api,now:m.now,cap:2550});assert(seed.source.results.every(x=>x.dataStatus==='OK'));
   await saveShards(join(cache,'shards'),seed.proof,syms);
   await writeFile(join(cache,'monolith.json'),JSON.stringify(seed.proof),{flag:'wx',mode:0o600});
   // Separate child processes; mixed scheduling window at 07:45 (only 15m advances).
   const runs=[];
   for(const mode of ['cold','eager','lazy']){
    const p=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'child',root,c.dir,cache,String(n),mode,String(BASE+Q)],{encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
    if(p.status!==0)throw Error('CHILD_FAILED '+(p.error?.message??p.stderr).slice(0,600));runs.push(JSON.parse(p.stdout));
   }
   assert.equal(new Set(runs.map(x=>x.digest)).size,1,'SEMANTIC_MISMATCH');
   assert.equal(runs[2].alias.count,runs[2].alias.total);
   report.push({scope:n,seedCalls:m.stats(),runs,semanticMatch:true});
  }
  // Rotating watchlist, different previous cutoff per symbol, 08:00 all four frames advance.
  const syms=symbols(3),cache=join(work,'rotate');await mkdir(cache);
  const collect=async(slot,list,loader,fault=null)=>{const m=mock(slot,list,fault);const r=await candidate(root,list,{api:m.api,now:m.now,previousForMarket:loader,cap:2550});return {r,api:m.stats()};};
  const first=await collect(BASE,syms);await saveShards(join(cache,'a'),first.r.proof,syms);
  const second=await collect(BASE+Q,syms.slice(0,2),(s,t)=>readShard(join(cache,'a'),s,t));await saveShards(join(cache,'b'),second.r.proof,syms.slice(0,2));
  const mixed=(s,t)=>readShard(join(cache,'b'),s,t).then(v=>v??readShard(join(cache,'a'),s,t));
  const third=await collect(BASE+2*Q,syms,mixed),cold=await collect(BASE+2*Q,syms);
  assert.deepStrictEqual(semantic(third.r),semantic(cold.r));assert(third.api.barRequests<cold.api.barRequests);
  const conflict=await collect(BASE+2*Q,syms,mixed,'conflict');const h=conflict.r.source.results[0].dataHealth.find(x=>x.tf==='15m');assert.equal(h.sourceFresh,false);assert.match(h.error,/CLOSED_BAR_CONFLICT/);assert.equal(conflict.r.proof.frames[syms[0]+'|15m'].sourceVerified,false);
  const audit=await collect(BASE+DAY+Q,syms,mixed);assert.equal(audit.r.stats.modes.FULL,12);
  await assert.rejects(collect(BASE+2*Q,syms,mixed,'rate'),/429|RATE_OR_SERVICE_STOP/);
  const g1=await collect(BASE,syms,null,'unknown-gap');await saveShards(join(cache,'gap'),g1.r.proof,syms);
  const g2=await collect(BASE+Q,syms,(s,t)=>readShard(join(cache,'gap'),s,t),'unknown-gap'),gc=await collect(BASE+Q,syms,null,'unknown-gap');
  for(const x of [g2.r,gc.r]){const gh=x.source.results[0].dataHealth.find(h=>h.tf==='15m');assert(gh.gaps.some(g=>g.time===BASE-Q&&g.kind==='UNKNOWN'));assert.equal(x.source.results[0].dataStatus,'PARTIAL');assert(!x.archive.markets[syms[0]]['15m'].some(b=>b.time===BASE-Q));}
  await assert.rejects(readShard(join(cache,'a'),syms[0],BASE),/SHARD_IDENTITY_OR_CUTOFF/);
  const p=shardPath(join(cache,'a'),syms[0]),b=JSON.parse(await readFile(p,'utf8'));b.payload.frames[syms[0]+'|15m'].archive[0].close+=1;await writeFile(p,JSON.stringify(b));await assert.rejects(readShard(join(cache,'a'),syms[0],BASE+Q),/SHARD_DIGEST_MISMATCH/);
  console.log(JSON.stringify({mode:'FROZEN_ENGINE_MOCK_API_ONLY',node:process.version,report,mixedCutoff:{cold:cold.api,incremental:third.api,semanticMatch:true},checks:['exact-candle-and-quality-digest','rotating-prior-cutoffs','closed-bar-conflict-fail-closed','periodic-full-audit','rate-limit-halt','unknown-gap-preserved','future-prior-rejected','tampered-shard-rejected','exact-reference-alias'],productionChanged:false},null,2));
 }finally{await c.cleanup();await rm(work,{recursive:true,force:true});}
}
if(process.argv[2]==='child')child(process.argv[3],process.argv[4],process.argv[5],Number(process.argv[6]),process.argv[7],Number(process.argv[8])).catch(e=>{console.error(e);process.exitCode=1;});
else main().catch(e=>{console.error(e);process.exitCode=1;});
