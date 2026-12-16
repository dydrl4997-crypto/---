import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { readTicker, createWorker, createTickerReader } from './worker.mjs';
const call = (path, method = 'GET') => worker.fetch(new Request('https://pilot.example' + path, { method }));
for (const path of ['/', '/health']) test('GET ' + path, async () => {
  const r = await call(path); const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.status, 'ok'); assert.equal(b.service, 'dark-trading-lab'); assert.equal(b.market_data, 'not_connected'); assert.equal(b.trading, 'disabled'); assert.ok(Number.isFinite(Date.parse(b.checked_at)));
  assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});
test('unknown route', async () => { const r = await call('/trade'); assert.equal(r.status, 404); assert.equal((await r.json()).error, 'NOT_FOUND'); });
for (const method of ['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) test('reject ' + method, async () => { const r = await call('/health', method); assert.equal(r.status, 405); assert.equal(r.headers.get('allow'), 'GET'); });
test('dashboard HTML and honest status', async () => { const r=await createWorker(async()=>({status:'unavailable',quotes:[]})).fetch(new Request('https://pilot.example/dashboard')); assert.equal(r.status,200); assert.match(r.headers.get('content-type'),/text\/html/); assert.match(r.headers.get('content-security-policy'),/default-src 'none'/); const s=await r.text(); for(const word of ['다크 트레이딩 연구소','미연결','미확인','분할 익절','비활성','/health','viewport']) assert.ok(s.includes(word),word); assert.doesNotMatch(s,/<script\b/i); });
test('dashboard rejects write', async () => {const r=await call('/dashboard','POST');assert.equal(r.status,405);});

const now = 1760000000000;
const sample = ['KRW-BTC','KRW-ETH','KRW-SOL'].map(market=>({market,trade_price:100,timestamp:now}));
const mock = rows => async()=>new Response(JSON.stringify(rows));
test('ticker valid sample', async()=>{const r=await readTicker(mock(sample),now);assert.equal(r.status,'ok');assert.equal(r.quotes.length,3);});
test('ticker rejects stale data', async()=>{const r=await readTicker(mock(sample.map(x=>({...x,timestamp:now-121000}))),now);assert.equal(r.status,'unavailable');});
test('ticker rejects missing market', async()=>{assert.equal((await readTicker(mock(sample.slice(1)),now)).status,'unavailable');});
test('ticker rejects HTTP 429', async()=>{assert.equal((await readTicker(async()=>new Response('',{status:429}),now)).reason,'HTTP_429');});
test('ticker rejects writes', async()=>{assert.equal((await call('/api/ticker','POST')).status,405);});

const tickerCall = (w,path='/dashboard') => w.fetch(new Request('https://pilot.example'+path));
test('dashboard renders verified ticker prices and timestamp', async()=>{
 const r=await tickerCall(createWorker(async()=>readTicker(mock(sample.map((q,i)=>({...q,trade_price:[60831000,1894000,76150][i]}))),now)));
 const html=await r.text();
 for(const word of ['비트코인 (BTC)','이더리움 (ETH)','솔라나 (SOL)','60,831,000원','1,894,000원','76,150원','시세 수신 정상','데이터 시각','자동 갱신 없음','미연결']) assert.ok(html.includes(word),word);
 assert.equal(r.status,200);
});
test('dashboard preserves failure state without fabricated quotes',async()=>{
 const html=await (await tickerCall(createWorker(async()=>({status:'unavailable',quotes:[]})))).text();
 assert.ok(html.includes('시세 미확인'));assert.equal((html.match(/유효한 최신 시세를 받지 못함/g)||[]).length,3);assert.ok(!html.includes('0원'));
});
test('ticker endpoint retains successful JSON contract',async()=>{
 const r=await tickerCall(createWorker(async()=>readTicker(mock(sample),now)),'/api/ticker');
 assert.equal(r.status,200);assert.equal((await r.json()).quotes.length,3);
});
test('ticker endpoint fails closed',async()=>{
 const r=await tickerCall(createWorker(async()=>({status:'unavailable',quotes:[]})),'/api/ticker');
 assert.equal(r.status,503);assert.equal((await r.json()).quotes.length,0);
});
test('reader briefly reuses completed verified data',async()=>{
 let count=0, time=now;const reader=createTickerReader(async()=>{count++;return new Response(JSON.stringify(sample));},()=>time);
 await reader();await reader();await reader();assert.equal(count,1);
 time+=10000;await reader();assert.equal(count,1);
 time+=6000;await reader();assert.equal(count,2);
});
test('reader backs off on failure, then retries',async()=>{
 let count=0,time=now;const reader=createTickerReader(async()=>{count++;return new Response('',{status:429});},()=>time);
 await reader();time+=15000;await reader();assert.equal(count,1);time+=16000;await reader();assert.equal(count,2);
});
test('ticker rejects duplicate, invalid, and future rows',async()=>{
 for(const rows of [[sample[0],sample[0],sample[2]],sample.map(x=>({...x,trade_price:0})),sample.map(x=>({...x,timestamp:now+61000}))]) assert.equal((await readTicker(mock(rows),now)).status,'unavailable');
});

test('concurrent cold requests do not share in-flight fetches',async()=>{
 let count=0;const reader=createTickerReader(async()=>{count++;return new Response(JSON.stringify(sample));},()=>now);
 const result=await Promise.all([reader(),reader()]);
 assert.equal(count,2); assert.ok(result.every(r=>r.status==='ok'));
});

test('diagnostic separates stale from future and transport errors',async()=>{
 const stale=await readTicker(mock(sample.map(x=>({...x,timestamp:now-121000}))),now);
 assert.equal(stale.reason,'STALE_TIMESTAMP');assert.equal(stale.market,'KRW-BTC');assert.equal(stale.age_seconds,121);
 assert.equal((await readTicker(mock(sample.map(x=>({...x,timestamp:now+61000}))),now)).reason,'FUTURE_TIMESTAMP');
 assert.equal((await readTicker(async()=>{throw Error('failure')},now)).reason,'FETCH_ERROR');
 assert.equal((await readTicker(async()=>new Response('',{status:302}),now)).reason,'UPSTREAM_REDIRECT');
 assert.equal((await readTicker(async()=>new Response('not json'),now)).reason,'INVALID_JSON');
});
test('dashboard exposes safe diagnostic without injecting untrusted data',async()=>{
 const html=await(await tickerCall(createWorker(async()=>({status:'unavailable',reason:'STALE_TIMESTAMP',market:'KRW-SOL',age_seconds:160,quotes:[]})))).text();
 assert.ok(html.includes('STALE_TIMESTAMP'));assert.ok(html.includes('160초 차이'));
 const unsafe=await(await tickerCall(createWorker(async()=>({status:'unavailable',reason:'<script>bad</script>',market:'<script>bad</script>',quotes:[]})))).text();
 assert.ok(!unsafe.includes('<script>'));
});
