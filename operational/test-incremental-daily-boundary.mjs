import assert from 'node:assert/strict';import {inspectDaily,canReuseDaily} from './incremental-daily-boundary.mjs';
const D=86400000,K=32400000,s='KRW-TEST',now=Date.parse('2026-12-22T00:00:00+09:00');
const row=t=>({market:s,candle_date_time_utc:new Date(t).toISOString().slice(0,-1).split('.')[0],candle_date_time_kst:new Date(t+K).toISOString().slice(0,-1).split('.')[0],opening_price:10,high_price:12,low_price:9,trade_price:11,candle_acc_trade_volume:3,candle_acc_trade_price:31});
const a=inspectDaily([row(now-D),row(now-2*D)],s,now);assert.equal(a.gridOffsetUtcMs,15*3600000);assert.equal(a.latestClosedEnd,now);assert.equal(a.provisional.length,0);assert.ok(canReuseDaily(a,now+9*3600000));assert.equal(canReuseDaily(a,now+D),false);
const b=inspectDaily([row(now),row(now-D)],s,now+9*3600000);assert.equal(b.closed.length,1);assert.equal(b.provisional.length,1);assert.equal(b.latestClosedEnd,now);
const utc=Date.parse('2026-12-22T00:00:00Z'),c=inspectDaily([row(utc-D),row(utc-2*D)],s,utc);assert.equal(c.gridOffsetUtcMs,0);assert.equal(c.latestClosedEnd,utc);
assert.throws(()=>inspectDaily([row(now),row(now-D)],s,now),/CUTOFF/);assert.throws(()=>inspectDaily([row(now-D),row(now-D)],s,now),/GRID/);
assert.throws(()=>inspectDaily([{...row(now-D),candle_date_time_kst:'2026-12-21T03:00:00'},row(now-2*D)],s,now),/FIELD/);
console.log('PASS daily observed UTC/KST grid, exclusive cutoff, provisional exclusion, same-closed-boundary reuse, changed-grid/duplicate rejection');
