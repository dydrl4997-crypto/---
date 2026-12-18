import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPilotStore} from './storage/pilot-store.mjs';
import {createStorageStatusGateway} from './storage/status-gateway.mjs';
import {createShadowGateway} from './shadow-gateway.mjs';
import {createWorker} from '../cloudflare-worker/worker.mjs';
import {collectMinutePilot} from '../cloudflare-worker/trade-reconcile.mjs';
const schema=readFileSync(new URL('./storage/0001_pilot.sql',import.meta.url),'utf8');
const manifest=JSON.parse(readFileSync(new URL('./integration-manifest.json',import.meta.url),'utf8'));
const M=60000,end=Date.UTC(2026,11,17,3),watch=['KRW-BTC','KRW-ETH','KRW-SOL'],market=watch[0];
const safe={ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
const plan=(symbols=watch,e=end)=>({firstMinuteEnd:e,lastMinuteEnd:e,watch:symbols.map(symbol=>({symbol})),status:'PLANNED_OFFLINE',actualScheduler:false,marketCollection:false,...safe});
const candle={market,unit:1,candle_date_time_utc:new Date(end-M).toISOString().slice(0,19),opening_price:100,high_price:101,low_price:100,trade_price:101,candle_acc_trade_volume:3,candle_acc_trade_price:302,timestamp:end-100};
const tick=(id,ts,p,q=1,side='ASK')=>({market,sequential_id:String(id),timestamp:ts,trade_price:p,trade_volume:q,ask_bid:side});
const ticks=[tick(99,end+1000,102),tick(8,end-100,101,2,'BID'),tick(8,end-50000,100),tick(2,end-61000,99)];
const collect=(c=[candle],t=ticks)=>collectMinutePilot(async p=>p.includes('candles')?c:t,market,end,{now:()=>end+5000});
const raw=await collect(),barOnly=await collect([candle],ticks.slice(0,-1)),unknown=await collect([]);
const changedTape=await collect([candle],ticks.map(t=>({...t,ask_bid:t.ask_bid==='BID'?'ASK':'BID'})));
const differentBar=await collect([{...candle,high_price:102}],ticks);
assert.equal(raw.status,'RAW_RECONCILED');assert.equal(barOnly.status,'BAR_ONLY');assert.equal(unknown.status,'UNKNOWN');assert.equal(changedTape.status,'RAW_RECONCILED');assert.equal(differentBar.status,'BAR_ONLY');
// D1 API-shaped adapter uses real on-disk SQLite and atomic SQL transactions;
// it is NOT a real Cloudflare D1 remote binding or emulator.
function binding(sqlite){
 return {prepare(sql){return {bind(...params){return {sql,params}}}},async batch(statements){
  sqlite.exec('BEGIN IMMEDIATE');
  try{
   const results=statements.map(({sql,params})=>{
    const s=sqlite.prepare(sql);
    if(s.columns().length)return {success:true,results:s.all(...params),meta:{changes:0}};
    return {success:true,results:[],meta:{changes:s.run(...params).changes}};
   });
   sqlite.exec('COMMIT');return results;
  }catch(e){sqlite.exec('ROLLBACK');throw e}
 }};
}
function fixture(t,{file=':memory:',mode='FIXTURE',init=true}={}){
 const sqlite=new DatabaseSync(file);sqlite.exec('PRAGMA foreign_keys=ON');if(init)sqlite.exec(schema);
 let n=end+5000,closed=false;
 const db=binding(sqlite),store=createPilotStore(db,{mode,clock:()=>n});
 const close=()=>{if(!closed){sqlite.close();closed=true}};t.after(close);
 return {sqlite,db,store,close,at:v=>{n=v},row:(m=market)=>sqlite.prepare('SELECT * FROM pilot_slot WHERE mode=? AND end_ms=? AND market=?').get(mode,end,m),audit:(from=end,to=end,w=watch)=>store.audit({from,to,watch:w})};
}
test('real collector fixture -> registered SQLite -> raw observation',async t=>{const f=fixture(t);assert.equal((await f.store.register(plan(),end)).expected,3);const r=await f.store.record(raw);assert.equal(r.status,'RAW_RECONCILED');assert.equal(r.changed,true);assert.deepEqual(JSON.parse(f.row().tape_json),{buyTurnover:202,sellTurnover:100,trades:2});assert.equal((await f.audit()).counts.RAW_RECONCILED,1);});
test('restart persists evidence and retrieves pending/unknown/missing separately',async t=>{const dir=mkdtempSync(join(tmpdir(),'dark-pilot-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,'pilot.db'),a=fixture(t,{file});await a.store.register(plan(),end);await a.store.record(raw);await a.store.record({...unknown,market:'KRW-ETH',reason:'HTTP_429'});a.close();const b=fixture(t,{file,init:false});b.at(end+M+5000);const r=await b.audit(end,end+M);assert.equal(r.counts.RAW_RECONCILED,1);assert.equal(r.counts.UNKNOWN,1);assert.equal(r.counts.MISSING,1);assert.equal(r.counts.UNPLANNED,3);assert.equal(r.repairs.find(x=>x.market==='KRW-ETH'&&x.end===end).next,'HISTORICAL_REVIEW_ONLY');assert.equal(JSON.parse(b.row().tape_json).trades,2);});
test('duplicate plan and exact result replay do not create rows or rewrite evidence',async t=>{const f=fixture(t);await f.store.register(plan(),end);await f.store.record(raw);const first=f.row();f.at(end+10000);await f.store.register(plan([...watch].reverse()),end);assert.equal((await f.store.record(raw)).changed,false);assert.deepEqual(f.row(),first);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM pilot_slot').get().n,3);});
test('changed plan is rejected without expanding original scope',async t=>{const f=fixture(t);await f.store.register(plan([market]),end);await assert.rejects(f.store.register(plan(),end),/PLAN_CONFLICT/);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM pilot_slot').get().n,1);});
test('transaction rollback prevents half-registered cycle on failure',async t=>{const f=fixture(t);f.sqlite.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON pilot_slot WHEN NEW.market='KRW-ETH' BEGIN SELECT RAISE(ABORT,'simulated storage failure'); END");await assert.rejects(f.store.register(plan(),end),/simulated storage failure/);for(const table of ['pilot_cycle','pilot_slot'])assert.equal(f.sqlite.prepare('SELECT count(*) n FROM '+table).get().n,0);f.sqlite.exec('DROP TRIGGER fail_insert');assert.equal((await f.store.register(plan(),end)).expected,3);});
test('unknown cause preserved; verified late-in-minute retry can upgrade',async t=>{const f=fixture(t);await f.store.register(plan(),end);assert.equal((await f.store.record(unknown)).status,'UNKNOWN');assert.equal(f.row().reason,'EXACT_MINUTE_MISSING');assert.equal(f.row().bar_json,null);f.at(end+9999);assert.equal((await f.store.record(raw)).status,'RAW_RECONCILED');});
test('rate limited slot never reports a fabricated zero',async t=>{const f=fixture(t);await f.store.register(plan(),end);await f.store.record({...unknown,reason:'HTTP_429'});assert.equal(f.row().bar_json,null);assert.equal(f.row().tape_json,null);assert.equal(f.row().reason,'HTTP_429');assert.equal((await f.audit()).repairs[0].next,'FRESH_RETRY_ONLY');});
test('BAR_ONLY can upgrade only with same bar and verified tape',async t=>{const f=fixture(t);await f.store.register(plan(),end);await f.store.record(barOnly);assert.equal(f.row().tape_json,null);assert.equal((await f.store.record(raw)).status,'RAW_RECONCILED');});
test('raw does not downgrade to bar-only or unknown',async t=>{const f=fixture(t);await f.store.register(plan(),end);await f.store.record(raw);const r=f.row();for(const x of [barOnly,unknown])assert.equal((await f.store.record(x)).changed,false);assert.deepEqual(f.row(),r);});
test('conflicting verified tape quarantines and retains both summaries',async t=>{const f=fixture(t);await f.store.register(plan(),end);await f.store.record(raw);const r=await f.store.record(changedTape);assert.equal(r.status,'CONFLICT');assert.equal(JSON.parse(f.row().tape_json).buyTurnover,202);assert.equal(JSON.parse(f.row().conflict_json).tape.buyTurnover,100);assert.equal((await f.audit()).repairs[0].next,'INDEPENDENT_CONFLICT_REVIEW');const q=f.row();await f.store.record(raw);assert.deepEqual(f.row(),q);});
test('different verified bar quarantined; no silent overwrite',async t=>{const f=fixture(t);await f.store.register(plan(),end);await f.store.record(raw);assert.equal((await f.store.record(differentBar)).status,'CONFLICT');assert.equal(JSON.parse(f.row().bar_json).high,101);assert.equal(JSON.parse(f.row().conflict_json).bar.high,102);});
test('cached, stale, future, unsafe and malformed evidence blocked',async t=>{const f=fixture(t);await f.store.register(plan(),end);for(const x of [{...raw,reused:true},{...raw,scanner_ready:true},{...raw,gradeOverride:true},{...raw,end:end+M},{...raw,tape:{...raw.tape,buyTurnover:999}}])assert.equal((await f.store.record(x)).status,'BLOCKED');assert.equal(f.row().state,'PENDING');f.at(end+M);assert.equal((await f.store.record(raw)).status,'BLOCKED');assert.equal((await f.audit()).counts.MISSING,3);});
test('unregistered cycle and unplanned symbol blocked',async t=>{const f=fixture(t);assert.equal((await f.store.record(raw)).reason,'UNREGISTERED_CYCLE');await f.store.register(plan(['KRW-ETH']),end);assert.equal((await f.store.record(raw)).reason,'NOT_WATCHED');});
test('restricted single-minute scope and strict safe flags',async t=>{const f=fixture(t);for(const p of [plan([...watch,'KRW-X']),plan([market,market]),{...plan(),actualScheduler:true},{...plan(),alertsEnabled:true},{...plan(),lastMinuteEnd:end+M}])await assert.rejects(f.store.register(p,end));assert.equal(f.sqlite.prepare('SELECT count(*) n FROM pilot_cycle').get().n,0);});
test('mode separation prevents fixture rows being read in pilot',async t=>{const f=fixture(t);await f.store.register(plan(),end);await f.store.record(raw);const s=createPilotStore(f.db,{mode:'READ_ONLY_PILOT',clock:()=>end+5000});const r=await s.audit({from:end,to:end,watch});assert.equal(r.counts.UNPLANNED,3);assert.equal(r.counts.RAW_RECONCILED,0);});
test('audit bounds and calendar gaps: never claims complete on absent plan',async t=>{const f=fixture(t);const r=await f.audit();assert.equal(r.counts.UNPLANNED,3);assert.equal(r.repairs[0].next,'PLAN_OR_SCHEDULER_REVIEW');for(const [from,to] of [[end-60*M,end],[end,end+M],[end+1,end+1]])await assert.rejects(f.audit(from,to),/INVALID_AUDIT_WINDOW/);});
test('missing DB schema / broken binding not returned as normal',async t=>{const f=fixture(t,{init:false});await assert.rejects(f.audit(),/no such table/);assert.throws(()=>createPilotStore(null,{mode:'FIXTURE'}),/STORAGE_BINDING/);const b=createPilotStore({prepare(){return {bind(){return {}}}},async batch(){return [{success:false,results:[]}]}},{mode:'FIXTURE',clock:()=>end+5000});await assert.rejects(b.audit({from:end,to:end,watch}),/STORAGE_BATCH_UNVERIFIED/);});
test('clock crossing slot while reading plan blocks delayed writes',async t=>{const f=fixture(t);await f.store.register(plan(),end);let calls=0;const s=createPilotStore(f.db,{mode:'FIXTURE',clock:()=>++calls===1?end+5000:end+M});assert.equal((await s.record(raw)).reason,'STALE_OR_CLOCK_CHANGED');assert.equal(f.row().state,'PENDING');});
test('gateway against existing worker serves aggregate counts only; reads do not write',async t=>{const f=fixture(t);await f.store.register(plan(),end);await f.store.record(raw);const blocked=()=>{throw Error('no upstream')};const base=createShadowGateway(createWorker(async()=>({status:'unavailable',quotes:[]}),blocked,blocked),manifest);const gw=createStorageStatusGateway(base,f.store,{clock:()=>end+5000});const get=(p,method='GET')=>gw.fetch(new Request('https://pilot.example'+p,{method}));const stat=await get('/api/storage-status');assert.equal(stat.status,200);const s=await stat.json();assert.equal(s.mode,'FIXTURE');assert.equal(s.expected,180);assert.equal(s.counts.RAW_RECONCILED,1);assert.equal(s.counts.UNPLANNED,177);assert.equal(s.scanner_ready,false);assert.equal('repairs' in s,false);assert.equal((await get('/api/storage-status','POST')).status,405);assert.equal((await get('/api/integration-status')).status,200);assert.equal((await get('/health')).status,200);assert.match(await(await get('/dashboard')).text(),/다크 트레이딩 연구소/);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM pilot_slot').get().n,3);});
test('gateway DB error becomes 503 and does not leak backend details',async()=>{const gw=createStorageStatusGateway({fetch:async()=>new Response('ok')},{audit:async()=>{throw Error('internal-db-secret')}});const r=await gw.fetch(new Request('https://pilot.example/api/storage-status'));assert.equal(r.status,503);const x=await r.json();assert.equal(x.status,'STORAGE_UNAVAILABLE');assert.equal(x.scanner_ready,false);assert.equal(JSON.stringify(x).includes('internal-db-secret'),false);});

import {runPilotCycle} from './storage/run-pilot-cycle.mjs';
test('durable claim lease and two-attempt cap survive retry and restart',async t=>{
 const f=fixture(t);await f.store.register(plan(),end);
 const a=await f.store.claim(market,end);assert.equal(a.status,'CLAIMED');assert.equal(a.attempt,1);
 assert.equal((await f.store.claim(market,end)).status,'BLOCKED');
 f.at(end+35000);const b=await f.store.claim(market,end);assert.equal(b.attempt,2);
 assert.equal((await f.store.record(raw,{attempt:1})).reason,'ATTEMPT_TOKEN_STALE');
 await f.store.record(unknown,{attempt:2});assert.equal((await f.store.claim(market,end)).status,'BLOCKED');
 assert.equal(f.row().attempts,2);
});
test('production-shaped pilot mode requires a durable claim token',async t=>{
 const f=fixture(t,{mode:'READ_ONLY_PILOT'});await f.store.register(plan(),end);
 assert.equal((await f.store.record(raw)).reason,'ATTEMPT_TOKEN_REQUIRED');
 const a=await f.store.claim(market,end);assert.equal((await f.store.record(raw,{attempt:a.attempt})).status,'RAW_RECONCILED');
 assert.equal((await f.store.claim(market,end)).status,'BLOCKED');
});
test('rate hold across symbols, slot boundary and reopened store',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dark-rate-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,'hold.db'),f=fixture(t,{file});
 await f.store.register(plan(),end);const a=await f.store.claim(market,end);
 await f.store.record({...unknown,reason:'HTTP_429'},{attempt:a.attempt});
 assert.equal((await f.store.claim('KRW-ETH',end)).reason,'RATE_HOLD');f.close();
 const g=fixture(t,{file,init:false});g.at(end+M+1000);await g.store.register(plan(watch,end+M),end+M);
 assert.equal((await g.store.claim('KRW-ETH',end+M)).reason,'RATE_HOLD');
 g.at(end+M+5000);assert.equal((await g.store.claim('KRW-ETH',end+M)).status,'CLAIMED');
});
test('rate hold survives rate-limited retry even if prior BAR_ONLY stays intact',async t=>{
 const f=fixture(t);await f.store.register(plan(),end);let a=await f.store.claim(market,end);
 await f.store.record(barOnly,{attempt:a.attempt});a=await f.store.claim(market,end);
 await f.store.record({...barOnly,reason:'HTTP_418'},{attempt:a.attempt});
 assert.equal(f.row().reason,barOnly.reason);assert.equal((await f.store.claim('KRW-ETH',end)).reason,'RATE_HOLD');
});
test('one-shot runner actual collector -> durable ledger; no repeat API call for completed slot',async t=>{
 const f=fixture(t);let calls=0;const api=async p=>{calls++;return p.includes('candles')?[candle]:ticks};
 const opts={store:f.store,plan:plan([market]),end,api,clock:()=>end+5000};
 const a=await runPilotCycle(opts);assert.equal(a.rows[0].status,'RAW_RECONCILED');assert.equal(calls,2);
 const b=await runPilotCycle(opts);assert.equal(b.rows[0].status,'BLOCKED');assert.equal(calls,2);
 assert.equal((await f.audit(end,end,[market])).counts.RAW_RECONCILED,1);
});
test('one-shot rate limit stops remaining markets and persists hold',async t=>{
 const f=fixture(t);let calls=0;const api=async()=>{calls++;throw Error('HTTP_429')};
 const opts={store:f.store,plan:plan(),end,api,clock:()=>end+5000};
 const a=await runPilotCycle(opts);assert.equal(a.rows.length,1);assert.equal(a.rows[0].reason,'HTTP_429');assert.equal(calls,1);
 const b=await runPilotCycle(opts);assert.equal(b.rows[0].reason,'RATE_HOLD');assert.equal(calls,1);
});
test('storage write failure aborts remaining collection; no unsafe normal result',async t=>{
 const f=fixture(t);let calls=0;const api=async p=>{calls++;return p.includes('candles')?[candle]:ticks};
 const s={...f.store,record:async()=>{throw Error('DB unavailable')}};
 await assert.rejects(runPilotCycle({store:s,plan:plan(),end,api,clock:()=>end+5000}),/DB unavailable/);
 assert.equal(calls,2);assert.equal(f.row().state,'PENDING');
});
test('synthetic 60-minute 3-market workload: 180 slots, 600 table writes, no repeated acquisition',async t=>{
 const f=fixture(t);let upstreamRequests=0,statements=0;
 const db={prepare:f.db.prepare,async batch(q){statements+=q.length;return f.db.batch(q)}};
 let n=end+5000;
 const store=createPilotStore(db,{mode:'FIXTURE',clock:()=>n});
 for(let i=0;i<60;i++){
  const e=end+i*M;n=e+5000;
  const api=async(p,params)=>{
   upstreamRequests++;const m=params.market,shift=e-end;
   if(p.includes('candles'))return [{...candle,market:m,candle_date_time_utc:new Date(e-M).toISOString().slice(0,19),timestamp:e-100}];
   return ticks.map(x=>({...x,market:m,timestamp:x.timestamp+shift}));
  };
  const r=await runPilotCycle({store,plan:plan(watch,e),end:e,api,clock:()=>n});
  assert.equal(r.rows.length,3);assert.ok(r.rows.every(x=>x.status==='RAW_RECONCILED'));
 }
 assert.equal(upstreamRequests,360);
 assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,600);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM pilot_slot').get().n,180);
 const r=await store.audit({from:end,to:end+59*M,watch});assert.equal(r.counts.RAW_RECONCILED,180);assert.equal(r.repairs.length,0);
 assert.equal(statements,1801);
 console.log('FIXTURE workload: 60 cycles, 180 raw reconciled slots, 600 table changes, 360 mocked upstream calls, '+statements+' SQL statements including audit');
});
test('late claimed rate-limit signal holds next slot but never saves stale data',async t=>{
 const f=fixture(t);await f.store.register(plan(),end);const a=await f.store.claim(market,end);
 f.at(end+M+1000);assert.equal((await f.store.record({...unknown,reason:'HTTP_429'},{attempt:a.attempt})).status,'BLOCKED');
 assert.equal(f.row().state,'PENDING');assert.equal(f.row().bar_json,null);
 await f.store.register(plan(watch,end+M),end+M);assert.equal((await f.store.claim('KRW-ETH',end+M)).reason,'RATE_HOLD');
});

import {auditRecovery} from './storage/recovery-audit.mjs';
test('recovery audit distinguishes orphan, expired pending, unknown, unplanned, and verified data without writing',async t=>{
 const f=fixture(t);await f.store.register(plan(),end);await f.store.record(raw);await f.store.record({...unknown,market:'KRW-ETH'});
 f.sqlite.prepare('INSERT INTO pilot_cycle VALUES(?,?,?,?)').run('FIXTURE',end+M,'["KRW-BTC"]',end+M);
 const changes=f.sqlite.prepare('SELECT total_changes() n').get().n;
 const r=await auditRecovery(f.db,{mode:'FIXTURE',from:end,to:end+M,watch,now:end+2*M});
 assert.deepEqual(r.counts,{RAW_RECONCILED:1,UNKNOWN:1,MISSING:1,MISSING_PLANNED_SLOT:1,UNPLANNED:2});
 assert.equal(r.findings.find(x=>x.state==='MISSING_PLANNED_SLOT').next,'INDEPENDENT_STORAGE_REVIEW');
 assert.equal(r.automatic_repair,false);assert.equal(r.sql_statements,2);assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,changes);
});
test('recovery audit catches corrupted stored evidence, never upgrades a partial observation',async t=>{
 const f=fixture(t);await f.store.register(plan(),end);await f.store.record(raw);await f.store.record({...barOnly,market:'KRW-ETH'});
 f.sqlite.prepare("UPDATE pilot_slot SET tape_json=? WHERE market='KRW-BTC'").run('{"buyTurnover":1,"sellTurnover":2,"trades":1}');
 const a=await auditRecovery(f.db,{mode:'FIXTURE',from:end,to:end,watch,now:end+5000});
 assert.equal(a.counts.CORRUPT,1);assert.equal(a.counts.BAR_ONLY,1);assert.equal(a.counts.PENDING,1);
 assert.equal(a.findings.find(x=>x.state==='CORRUPT').next,'INDEPENDENT_STORAGE_REVIEW');
});
test('recovery audit diagnoses extra slot outside registered market scope and separates fixtures',async t=>{
 const f=fixture(t);await f.store.register(plan([market]),end);
 f.sqlite.prepare("INSERT INTO pilot_slot(mode,end_ms,market,state,reason) VALUES('FIXTURE',?,'KRW-SOL','PENDING','AWAITING_DATA')").run(end);
 const base={from:end,to:end,watch:[market],now:end+5000};
 const r=await auditRecovery(f.db,{mode:'FIXTURE',...base});assert.equal(r.counts.LEDGER_INCONSISTENT,1);assert.equal(r.counts.PENDING,1);
 const live=await auditRecovery(f.db,{mode:'READ_ONLY_PILOT',...base});assert.deepEqual(live.counts,{UNPLANNED:1});
});
test('recovery audit rejects invalid scope and fails closed on storage error',async t=>{
 const f=fixture(t);const base={mode:'FIXTURE',from:end,to:end,watch,now:end+5000};
 for(const args of [{...base,watch:['KRW-X']},{...base,from:end-60*M},{...base,to:end+M}])await assert.rejects(auditRecovery(f.db,args),/INVALID_RECOVERY_SCOPE/);
 f.sqlite.exec('DROP TABLE pilot_slot');await assert.rejects(auditRecovery(f.db,base),/no such table/);
});
test('24-hour accelerated FIXTURE replay of 3 symbols with file reopen and per-hour audit',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dark-stability-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,'ledger.db');
 let f=fixture(t,{file}),n=end+5000,calls=0,statements=0,changes=0;
 function instrument(){
  const db={prepare:f.db.prepare,async batch(q){statements+=q.length;const r=await f.db.batch(q);changes+=r.reduce((a,x)=>a+x.meta.changes,0);return r}};
  return {db,store:createPilotStore(db,{mode:'FIXTURE',clock:()=>n})};
 }
 let {db,store}=instrument();
 for(let i=0;i<1440;i++){
  const e=end+i*M;n=e+5000;
  if(i===720){f.close();f=fixture(t,{file,init:false});({db,store}=instrument());}
  const api=async(p,params)=>{
   calls++;const m=params.market,shift=e-end;
   if(p.includes('candles'))return [{...candle,market:m,candle_date_time_utc:new Date(e-M).toISOString().slice(0,19),timestamp:e-100}];
   return ticks.map(x=>({...x,market:m,timestamp:x.timestamp+shift}));
  };
  const r=await runPilotCycle({store,plan:plan(watch,e),end:e,api,clock:()=>n});
  assert.equal(r.rows.length,3);assert.ok(r.rows.every(x=>x.status==='RAW_RECONCILED'));
 }
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM pilot_cycle').get().n,1440);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM pilot_slot').get().n,4320);
 for(let hour=0;hour<24;hour++){
  const a=await auditRecovery(db,{mode:'FIXTURE',from:end+hour*60*M,to:end+(hour*60+59)*M,watch,now:n});
  assert.deepEqual(a.counts,{RAW_RECONCILED:180});assert.equal(a.findings.length,0);
 }
 assert.equal(calls,8640);assert.equal(changes,14400);assert.equal(statements,43248);
 console.log('24h accelerated FIXTURE: 1440 cycles, 4320 verified slots, '+calls+' mock requests, '+changes+' SQLite table changes, '+statements+' SQL statements (including audits), one database reopen; zero live data.');
});
