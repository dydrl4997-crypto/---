// Offline regression tests. Full-market fixture is synthetic, never publish it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDashboard,validate} from './dashboard.mjs';
const sample=JSON.parse(readFileSync(new URL('../live-integration/latest.json',import.meta.url),'utf8'));
const now=sample.finishedAt+500;
assert(validate(sample,now,true));
const fixture={...sample,schema:'dark-live-operational-v1',mode:'LIVE_FULL_RESEARCH',fullMarketAnalysis:true,tickerUniverse:5,tickerCoverage:5,primaryCompleted:5,requests:100,requestErrors:0,elapsedMs:5000};
assert(validate(fixture,now));assert(!validate({...fixture,detailScope:4},now));assert(!validate({...fixture,ordersEnabled:true},now));assert(!validate({...fixture,rows:[...fixture.rows.slice(0,4),fixture.rows[0]]},now));
const worker=createDashboard(async u=>new Response(JSON.stringify(u.includes('operational/latest')?fixture:sample)),()=>now);
const req=p=>new Request('https://example.com'+p);
let r=await worker.fetch(req('/dashboard?q=BTC&strategy=PULLBACK'));assert.equal(r.status,200);let h=await r.text();assert(h.includes('KRW-BTC')&&h.includes('1종목')&&!h.includes('KRW-ETH'));
r=await worker.fetch(req('/sample'));h=await r.text();assert(h.includes('초기 연결 시험'));
const old=createDashboard(async()=>new Response(JSON.stringify(fixture)),()=>fixture.asOf+900000);h=await (await old.fetch(req('/dashboard'))).text();assert(h.includes('이전 검색 결과'));
const broken=createDashboard(async()=>new Response('no',{status:404}),()=>now);r=await broken.fetch(req('/dashboard'));assert.equal(r.status,503);assert((await r.text()).includes('결과 연결 대기'));
const alternate=createDashboard(async u=>u.includes('raw.githubusercontent')?new Response('no',{status:503}):new Response(JSON.stringify(fixture)),()=>now);const j=await (await alternate.fetch(req('/api/integration-result'))).json();assert.equal(j.transport,'GITHUB_CONTENTS');
assert.equal((await worker.fetch(new Request('https://example.com/dashboard',{method:'POST'}))).status,405);
console.log('PASS: real historical sample + synthetic full report, scope checks, search filters, stale result, fallback and write denial');
