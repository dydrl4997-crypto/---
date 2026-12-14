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
