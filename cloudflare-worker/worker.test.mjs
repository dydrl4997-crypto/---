import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { readTicker } from './worker.mjs';
const call = (path, method = 'GET') => worker.fetch(new Request('https://pilot.example' + path, { method }));
for (const path of ['/', '/health']) test('GET ' + path, async () => {
  const r = await call(path); const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.status, 'ok'); assert.equal(b.service, 'dark-trading-lab'); assert.equal(b.market_data, 'not_connected'); assert.equal(b.trading, 'disabled'); assert.ok(Number.isFinite(Date.parse(b.checked_at)));
  assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});
test('unknown route', async () => { const r = await call('/trade'); assert.equal(r.status, 404); assert.equal((await r.json()).error, 'NOT_FOUND'); });
for (const method of ['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) test('reject ' + method, async () => { const r = await call('/health', method); assert.equal(r.status, 405); assert.equal(r.headers.get('allow'), 'GET'); });
test('dashboard HTML and honest status', async () => { const r=await call('/dashboard'); assert.equal(r.status,200); assert.match(r.headers.get('content-type'),/text\/html/); assert.match(r.headers.get('content-security-policy'),/default-src 'none'/); const s=await r.text(); for(const word of ['다크 트레이딩 연구소','미연결','미확인','분할 익절','비활성','/health','viewport']) assert.ok(s.includes(word),word); assert.doesNotMatch(s,/<script\b/i); });
test('dashboard rejects write', async () => {const r=await call('/dashboard','POST');assert.equal(r.status,405);});

const now = 1760000000000;
const sample = ['KRW-BTC','KRW-ETH','KRW-SOL'].map(market=>({market,trade_price:100,timestamp:now}));
const mock = rows => async()=>new Response(JSON.stringify(rows));
test('ticker valid sample', async()=>{const r=await readTicker(mock(sample),now);assert.equal(r.status,'ok');assert.equal(r.quotes.length,3);});
test('ticker rejects stale data', async()=>{const r=await readTicker(mock(sample.map(x=>({...x,timestamp:now-121000}))),now);assert.equal(r.status,'unavailable');});
test('ticker rejects missing market', async()=>{assert.equal((await readTicker(mock(sample.slice(1)),now)).status,'unavailable');});
test('ticker rejects HTTP 429', async()=>{assert.equal((await readTicker(async()=>new Response('',{status:429}),now)).reason,'HTTP_429');});
test('ticker rejects writes', async()=>{assert.equal((await call('/api/ticker','POST')).status,405);});
