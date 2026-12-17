import test from 'node:test';
import assert from 'node:assert/strict';
import {collectSample,createSampleReader} from './market-sample.mjs';
import {createWorker} from './worker.mjs';
const now=Date.UTC(2026,11,16,12,7), market='KRW-BTC';
function mock(mode='ok',counter={n:0}){
 return async url=>{
 counter.n++;
 const u=new URL(url), unit=Number(u.pathname.split('/').at(-1));
 if(mode==='http')return new Response('',{status:429});
 if(mode==='redirect')return new Response('',{status:302});
 if(mode==='timeout')throw new DOMException('timeout','TimeoutError');
 if(mode==='json')return new Response('invalid');
 if(u.pathname.includes('/candles/')){
 assert.equal(u.searchParams.get('count'),'21');
 const end=Math.floor(now/(unit*60000))*unit*60000;
 const rows=Array.from({length:21},(_,i)=>({market,unit,candle_date_time_utc:new Date(end-i*unit*60000).toISOString().slice(0,19),opening_price:100,high_price:110,low_price:90,trade_price:105,candle_acc_trade_volume:5}));
 if(mode==='gap')rows.splice(5,1);
 if(mode==='bad')rows[2].high_price=1;
 if(mode==='null')rows[2]=null;
 if(mode==='duplicate_candle')rows[2]=rows[3];
 if(mode==='stale_candle')rows.shift(),rows.shift();
 return new Response(JSON.stringify(rows));
 }
 assert.equal(u.searchParams.get('count'),'100');
 const rows=Array.from({length:100},(_,i)=>({market,ask_bid:i%2?'BID':'ASK',trade_price:100,trade_volume:1,timestamp:String(now-i*1000-(mode==='stale_trade'?180000:0)),sequential_id:i+1}));
 if(mode==='duplicate')rows[1]=rows[0];
 if(mode==='short')rows.pop();
 if(mode==='null_trade')rows[0]=null;
 return new Response(JSON.stringify(rows));
 };
}
test('20 closed each; 100 unique recent trades, never scanner ready',async()=>{const r=await collectSample(market,mock(),now);assert.equal(r.status,'sample_ok');for(const u of [15,30,60,240]){assert.equal(r.candles[u].status,'sample_ok');assert.equal(r.candles[u].closed_count,20);assert.equal(r.candles[u].open_excluded,1);}assert.equal(r.trades.coverage,'not_reconciled');assert.equal(r.trades.unique,100);assert.equal(r.trades.bid_count+r.trades.ask_count,100);assert.equal(r.requests,5);assert.equal(r.scanner_ready,false);});
test('gaps flagged',async()=>{const r=await collectSample(market,mock('gap'),now);assert.equal(r.candles[15].status,'incomplete');assert.equal(r.candles[15].gaps,1);});
for(const mode of ['bad','null'])test('invalid candle '+mode,async()=>assert.equal((await collectSample(market,mock(mode),now)).candles[15].reason,'INVALID_CANDLE'));
test('duplicate candles rejected',async()=>assert.equal((await collectSample(market,mock('duplicate_candle'),now)).candles[15].duplicates,1));
test('stale candles incomplete',async()=>assert.equal((await collectSample(market,mock('stale_candle'),now)).candles[15].fresh,false));
for(const mode of ['duplicate','null_trade'])test('trade invalid '+mode,async()=>assert.equal((await collectSample(market,mock(mode),now)).trades.status,'unavailable'));
for(const mode of ['short','stale_trade'])test('trade incomplete '+mode,async()=>assert.equal((await collectSample(market,mock(mode),now)).trades.status,'incomplete'));
test('429 stops further upstream calls',async()=>{const r=await collectSample(market,mock('http'),now);assert.equal(r.requests,1);assert.equal(r.candles[15].reason,'HTTP_429');assert.equal(r.trades.reason,'SKIPPED_AFTER_HTTP_429');});
for(const [mode,reason] of [['timeout','FETCH_TIMEOUT'],['redirect','UPSTREAM_REDIRECT'],['json','INVALID_JSON']])test(mode,async()=>assert.equal((await collectSample(market,mock(mode),now)).candles[15].reason,reason));
test('unknown market no request',async()=>{const count={n:0};assert.equal((await collectSample('INVALID',mock('ok',count),now)).status,'invalid_market');assert.equal(count.n,0);});
test('completed reuse only, market-specific',async()=>{const count={n:0};let time=now;const read=createSampleReader(mock('ok',count),()=>time);await read(market);assert.equal((await read(market)).reused,true);assert.equal(count.n,5);time+=61000;assert.equal((await read(market)).reused,false);assert.equal(count.n,10);});
test('no upstream on health, invalid market, or POST; ticker unchanged',async()=>{let calls=0;const w=createWorker(async()=>({status:'ok',quotes:[]}),async()=>{calls++;return {status:'sample_ok',scanner_ready:false}});const req=(p,m='GET')=>w.fetch(new Request('https://pilot.example'+p,{method:m}));assert.equal((await req('/api/market-sample')).status,400);assert.equal((await req('/api/market-sample?market=KRW-BTC&market=KRW-ETH')).status,400);assert.equal((await req('/api/market-sample?market=KRW-BTC','POST')).status,405);assert.equal((await req('/health')).status,200);assert.equal((await req('/api/ticker')).status,200);assert.equal(calls,0);assert.equal((await req('/api/market-sample?market=KRW-BTC')).status,200);assert.equal(calls,1);});
test('incomplete route fails closed',async()=>{const w=createWorker(undefined,async()=>({status:'sample_incomplete',scanner_ready:false}));assert.equal((await w.fetch(new Request('https://pilot.example/api/market-sample?market=KRW-BTC'))).status,503);});

// Exact large IDs must remain distinct despite IEEE-754 rounding.
test('lossless int64 IDs from original JSON token',async()=>{
 const base=mock();
 const f=async url=>{
  if(url.includes('/candles/'))return base(url);
  const text=Array.from({length:100},(_,i)=>JSON.stringify({market,ask_bid:'BID',trade_price:100,trade_volume:1,timestamp:now,sequential_id:'REPLACE'}).replace('"REPLACE"',String(9007199254740992n+BigInt(i)))).join(',');
  return new Response('['+text+']');
 };
 const r=await collectSample(market,f,now);
 assert.equal(r.trades.status,'sample_only');
 assert.equal(r.trades.unique,100);
 assert.equal(r.trades.lossless_ids_recovered,100);
});
test('invalid trade field diagnostics are distinct',async()=>{
 const r=await collectSample(market,mock('duplicate'),now);
 assert.equal(r.trades.issues.duplicate_id,1);assert.equal(r.trades.issues.id,0);
});
