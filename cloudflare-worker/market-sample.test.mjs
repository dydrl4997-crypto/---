import test from 'node:test';
import assert from 'node:assert/strict';
import {collectSample} from './market-sample.mjs';
const now=Date.UTC(2026,11,16,12,7), market='KRW-BTC';
function mock(mode='ok'){
 return async url=>{
 const u=new URL(url), unit=Number(u.pathname.split('/').at(-1));
 if(mode==='http')return new Response('',{status:429});
 if(u.pathname.includes('/candles/')){
 const end=Math.floor(now/(unit*60000))*unit*60000;
 const rows=Array.from({length:21},(_,i)=>({market,unit,candle_date_time_utc:new Date(end-i*unit*60000).toISOString().slice(0,19),opening_price:100,high_price:110,low_price:90,trade_price:105,candle_acc_trade_volume:5}));
 if(mode==='gap')rows.splice(5,1);
 if(mode==='bad')rows[2].high_price=1;
 return new Response(JSON.stringify(rows));
 }
 const row={market,ask_bid:'BID',trade_price:100,trade_volume:1,timestamp:now,sequential_id:1};
 return new Response(JSON.stringify(mode==='duplicate'?[row,row]:[row]));
 };
}
test('closed samples only and never scanner ready',async()=>{const r=await collectSample(market,mock(),now);for(const u of [15,30,60,240]){assert.equal(r.candles[u].status,'sample_ok');assert.equal(r.candles[u].rows.length,20);}assert.equal(r.trades.coverage,'not_reconciled');assert.equal(r.scanner_ready,false);});
test('gaps flagged',async()=>{const r=await collectSample(market,mock('gap'),now);assert.equal(r.candles[15].status,'incomplete');assert.equal(r.candles[15].gaps,1);});
test('invalid OHLC rejected',async()=>{assert.equal((await collectSample(market,mock('bad'),now)).candles[15].reason,'INVALID_CANDLE');});
test('duplicate trades rejected',async()=>{assert.equal((await collectSample(market,mock('duplicate'),now)).trades.status,'unavailable');});
test('rate limit visible',async()=>{assert.equal((await collectSample(market,mock('http'),now)).candles[15].reason,'HTTP_429');});
test('unknown market no request',async()=>{assert.equal((await collectSample('INVALID',()=>{throw Error('unexpected')},now)).status,'invalid_market');});
