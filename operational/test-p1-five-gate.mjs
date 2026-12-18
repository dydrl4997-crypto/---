import assert from 'node:assert/strict';import {observe,decodeFive} from './p1-five-minute.mjs';
const end=1800000, symbol='KRW-TEST',now=()=>end+1000;
const raw=[{market:symbol,unit:5,candle_date_time_utc:new Date(end-300000).toISOString().slice(0,19),opening_price:10,high_price:10,low_price:10,trade_price:10,candle_acc_trade_volume:2,candle_acc_trade_price:20}];
assert.equal(decodeFive(raw,symbol,end).end,end);assert.throws(()=>decodeFive([...raw,...raw],symbol,end));assert.throws(()=>decodeFive([{...raw[0],unit:1}],symbol,end));
const a=await observe(async p=>p.includes('candles')?raw:[],()=>{},()=>{},symbol,end,{clock:now,maxPages:1});assert.equal(a.status,'BAR_ONLY');assert.equal(a.flow,null);assert.equal(a.gradeOverride,false);
const b=await observe(async()=>[],()=>{},()=>{},symbol,end,{clock:now,maxPages:1});assert.equal(b.status,'UNKNOWN');assert.equal(b.bar,null);
console.log('PASS 5m exact candle/future/duplicate and no fabricated flow');
