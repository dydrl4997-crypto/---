import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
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
