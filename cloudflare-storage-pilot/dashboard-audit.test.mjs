import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createProofWorker} from './dashboard-audit.mjs';
const schema=readFileSync(new URL('../integration/storage/0001_pilot.sql',import.meta.url),'utf8'),seed=readFileSync(new URL('./fixture.sql',import.meta.url),'utf8');
const clock=()=>1797465720000,worker=createProofWorker({clock});
const invoke=(path='/api/storage-proof',db,method='GET')=>worker.fetch(new Request('https://isolated.example'+path,{method}),{...(db?{PILOT_DB:db}:{}),PILOT_PROOF_UNTIL_MS:String(clock()+600000)});
function binding(sqlite,{meta=true,fail=false,writes=0}={}){
 return {prepare(sql){if(!/^\s*SELECT\s/i.test(sql))throw Error('non-read query');return {bind(...params){return {sql,params}}}},async batch(q){
  if(fail)throw Error('private backend error');
  return q.map(({sql,params})=>{const results=sqlite.prepare(sql).all(...params);return {success:true,results,meta:meta?{rows_read:results.length,rows_written:writes}:{}}});
 }};
}
function fixture(t,{init=true,seeded=true,filename=':memory:'}={}){
 const db=new DatabaseSync(filename);db.exec('PRAGMA foreign_keys=ON');if(init)db.exec(schema);if(seeded)db.exec(seed);t.after(()=>{try{db.close()}catch{}});
 return db;
}
test('remote-proof worker fixture: repeat seed and reopen SQLite, exact aggregate and payload',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dark-d1-proof-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,'pilot.db'),db=fixture(t,{filename:file});
 db.exec(seed);assert.equal(db.prepare('SELECT count(*) n FROM pilot_slot').get().n,3);db.close();
 const reopened=fixture(t,{filename:file,init:false,seeded:false});const before=reopened.prepare('SELECT total_changes() n').get().n;
 const r=await invoke('/api/storage-proof',binding(reopened));assert.equal(r.status,200);const x=await r.json();assert.equal(x.status,'FIXTURE_MATCH');assert.equal(x.db_verified,true);assert.equal(x.fixture_payload_verified,true);assert.equal(x.fixture_isolated,true);assert.equal(x.counts.UNPLANNED,3);assert.equal(x.counts.MISSING,1);assert.equal(x.counts.RAW_RECONCILED,1);assert.equal(x.scanner_ready,false);assert.equal(x.marketCollection,false);assert.equal(x.usage.statements,3);assert.equal(x.usage.rows_written,0);assert.equal(reopened.prepare('SELECT total_changes() n').get().n,before);
});
test('health is reachability only, absent binding fails proof',async()=>{const h=await invoke('/health');assert.equal((await h.json()).db_verified,false);const r=await invoke();assert.equal(r.status,503);assert.equal((await r.json()).status,'BINDING_MISSING');});
test('no external write route, no upstream work, no query on wrong method',async()=>{const db={prepare(){throw Error('must not query')},batch(){throw Error('must not query')}};assert.equal((await invoke('/api/storage-proof',db,'POST')).status,405);assert.equal((await invoke('/trade',db)).status,404);});
test('missing migration returns 503; seed absent returns fixture mismatch',async t=>{const empty=fixture(t,{init:false,seeded:false});assert.equal((await invoke('/api/storage-proof',binding(empty))).status,503);const migrated=fixture(t,{seeded:false});assert.equal((await invoke('/api/storage-proof',binding(migrated))).status,409);});
test('payload corruption detected even if states match',async t=>{const db=fixture(t);db.prepare("UPDATE pilot_slot SET tape_json=? WHERE market='KRW-BTC'").run('{"buyTurnover":999,"sellTurnover":100,"trades":2}');const r=await invoke('/api/storage-proof',binding(db));assert.equal(r.status,409);assert.equal((await r.json()).fixture_payload_verified,false);});
test('fixture partition mixing fails closed',async t=>{const db=fixture(t);db.exec("INSERT INTO pilot_cycle(mode,end_ms,watch_json,registered_at) SELECT 'READ_ONLY_PILOT',end_ms,watch_json,registered_at FROM pilot_cycle WHERE mode='FIXTURE'; INSERT INTO pilot_slot(mode,end_ms,market,state,reason) VALUES('READ_ONLY_PILOT',1797465600000,'KRW-BTC','PENDING','AWAITING_DATA')");const r=await invoke('/api/storage-proof',binding(db));assert.equal(r.status,409);assert.equal((await r.json()).fixture_isolated,false);});
test('usage is unknown if remote metadata is absent; unexpected write fails proof',async t=>{const db=fixture(t);const r=await invoke('/api/storage-proof',binding(db,{meta:false}));const x=await r.json();assert.equal(x.usage_measured,false);assert.equal(x.usage.rows_written,null);assert.equal((await invoke('/api/storage-proof',binding(db,{writes:1}))).status,503);});
test('backend failure returns safe generic 503',async t=>{const db=fixture(t);const r=await invoke('/api/storage-proof',binding(db,{fail:true}));assert.equal(r.status,503);assert.equal((await r.text()).includes('private backend error'),false);});

test('proof is disabled by default, with expired or excessive time window, before D1 calls',async()=>{
 const db={prepare(){throw Error('must not query')},batch(){throw Error('must not query')}};
 for(const value of [undefined,String(clock()-1),String(clock()+900001),'bad']){
  const env={PILOT_DB:db};if(value!==undefined)env.PILOT_PROOF_UNTIL_MS=value;
  const r=await worker.fetch(new Request('https://isolated.example/api/storage-proof'),env);
  assert.equal(r.status,403);assert.equal((await r.json()).status,'PROOF_DISABLED');
 }
});
