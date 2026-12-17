import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createLiveWorker} from './dashboard-live-bundle.mjs';
const M=60000,end=Date.UTC(2026,11,18,0),market='KRW-SOL',token='test-token-which-is-not-a-real-secret-000';
const candle={market,unit:1,candle_date_time_utc:new Date(end-M).toISOString().slice(0,19),opening_price:100,high_price:101,low_price:100,trade_price:101,candle_acc_trade_volume:3,candle_acc_trade_price:302,timestamp:end-100};
const tick=(id,ts,p,q=1,side='ASK')=>({market,sequential_id:String(id),timestamp:ts,trade_price:p,trade_volume:q,ask_bid:side});
const ticks=[tick(99,end+1000,102),tick(8,end-100,101,2,'BID'),tick(7,end-50000,100),tick(2,end-61000,99)];
const schema=readFileSync(new URL('../integration/storage/0001_pilot.sql',import.meta.url),'utf8');
function fixture(t,{apiResult,clock=()=>end+5000}={}){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');sql.exec(schema);t.after(()=>sql.close());
 let calls=0;
 const db={prepare(text){return {bind(...params){return {text,params}}}},async batch(statements){
  sql.exec('BEGIN IMMEDIATE');try{const out=statements.map(({text,params})=>{const s=sql.prepare(text);const read=s.columns().length>0;const results=read?s.all(...params):[];const changes=read?0:s.run(...params).changes;return {success:true,results,meta:{changes,rows_read:results.length,rows_written:changes}};});sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}
 }};
 const env={PILOT_DB:db,PILOT_LIVE_END_MS:String(end),PILOT_LIVE_MARKET:market,PILOT_LIVE_TOKEN:token};
 const api=async(path,p)=>{calls++;assert.equal(p.market,market);return apiResult?apiResult(path,p):path.includes('candles')?[candle]:ticks;};
 const w=createLiveWorker({clock,api});
 const invoke=(e=env,method='POST',k=token)=>w.fetch(new Request('https://private.invalid/api/storage-collect',{method,headers:{'x-dark-pilot-token':k}}),e);
 return {invoke,env,sql,calls:()=>calls};
}
test('real collector + ledger stores a reconciled candle and verified tape; second invocation cannot recollect',async t=>{
 const f=fixture(t),r=await f.invoke(),v=await r.json();assert.equal(r.status,200);assert.equal(v.status,'PERSISTED_READBACK');assert.equal(v.tape_saved,true);assert.equal(v.bar_saved,true);assert.equal(v.usage.upstream_requests,2);assert.ok(v.usage.statements<=25);assert.equal(v.scanner_ready,false);
 const row=f.sql.prepare('SELECT * FROM pilot_slot').get();assert.equal(row.mode,'READ_ONLY_PILOT');assert.equal(row.state,'RAW_RECONCILED');assert.equal(JSON.parse(row.tape_json).buyTurnover,202);assert.equal((await f.invoke()).status,409);assert.equal(f.calls(),2);
});
test('closed when token missing/wrong, market not permitted, or method not POST; no SQL/upstream',async t=>{
 const f=fixture(t);for(const [env,method,k] of [[{},'POST',token],[f.env,'POST','wrong'],[{...f.env,PILOT_LIVE_MARKET:'KRW-X'},'POST',token],[f.env,'GET',token]])assert.ok([403,405].includes((await f.invoke(env,method,k)).status));assert.equal(f.calls(),0);assert.equal(f.sql.prepare('SELECT count(*) n FROM pilot_cycle').get().n,0);
});
test('expired fixed minute fails closed',async t=>{const f=fixture(t,{clock:()=>end+M});assert.equal((await f.invoke()).status,403);assert.equal(f.calls(),0);});
test('incomplete tape never saved as complete',async t=>{const f=fixture(t,{apiResult:p=>p.includes('candles')?[candle]:ticks.slice(0,-1)});const x=await(await f.invoke()).json();assert.equal(x.bar_saved,true);assert.equal(x.tape_saved,false);assert.equal(x.observation.status,'BAR_ONLY');assert.equal(f.sql.prepare('SELECT tape_json FROM pilot_slot').get().tape_json,null);});
test('upstream rate limit is recorded, no fabricated market data, no retry',async t=>{const f=fixture(t,{apiResult:()=>{throw Error('HTTP_429')}});const x=await(await f.invoke()).json();assert.equal(x.db_verified,true);assert.equal(x.bar_saved,false);assert.equal(x.observation.reason,'HTTP_429');assert.equal(f.sql.prepare('SELECT reason FROM pilot_rate_hold').get().reason,'HTTP_429');assert.equal((await f.invoke()).status,409);assert.equal(f.calls(),1);});
test('missing database schema returns 503 without upstream calls',async t=>{const f=fixture(t);f.sql.exec('DROP TABLE pilot_slot; DROP TABLE pilot_cycle');assert.equal((await f.invoke()).status,503);assert.equal(f.calls(),0);});
test('prior reservation cannot be overwritten even if watch differs',async t=>{const f=fixture(t);f.sql.prepare('INSERT INTO pilot_cycle VALUES(?,?,?,?)').run('READ_ONLY_PILOT',end,'["KRW-ETH"]',end);assert.equal((await f.invoke()).status,409);assert.equal(f.calls(),0);assert.equal(f.sql.prepare('SELECT watch_json FROM pilot_cycle').get().watch_json,'["KRW-ETH"]');});
