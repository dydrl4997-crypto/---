import assert from 'node:assert/strict';
import {capture} from './amp-capture.mjs';
import {replay} from './amp-replay.mjs';
const K=32400000,iso=x=>new Date(x).toISOString().slice(0,19);
const mock=async url=>{
 assert.equal(url.hostname,'api.bithumb.com');assert.equal(url.searchParams.get('market'),'KRW-AMP');
 const u=Number(url.pathname.split('/').at(-1)),step=u*60000,to=Date.parse(url.searchParams.get('to')+'+09:00');
 const end=Math.floor((to+K)/step)*step-K;
 const rows=Array.from({length:200},(_,i)=>{const t=end-(i+1)*step;return {market:'KRW-AMP',unit:u,candle_date_time_utc:iso(t),candle_date_time_kst:iso(t+K),opening_price:.59,high_price:.5905,low_price:.5895,trade_price:.59,candle_acc_trade_volume:1000,candle_acc_trade_price:590};});
 return {ok:true,text:async()=>JSON.stringify(rows)};
};
const a=await capture(mock);assert(a.requests<=24);assert.equal(a.frames['15m'].length,576);assert.equal(a.frames['4h'].length,90);assert.equal(a.raw.length,a.requests);
const t=Date.parse('2026-12-31T20:00:00+09:00');
assert.equal(replay(a,t,t).rows[0].status,'COMPRESSION_WATCH');
const bad=structuredClone(a);bad.raw[0].body+=' ';assert.throws(()=>replay(bad,t,t),/RAW_DIGEST/);
const bad2=structuredClone(a);bad2.frames['15m'][0].close=.58;assert.throws(()=>replay(bad2,t,t),/RAW_NORMALIZED_MISMATCH/);
console.log('DARK_AMP_CAPTURE_MOCK_PASS: bounded pagination, raw hashes, normalized equality, tamper rejection');
