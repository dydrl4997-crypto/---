import assert from 'node:assert/strict';
import {M,hash} from './trade-flow-research.mjs';
import {captureAmpTape,replayAmpTape,joinAmpPrice} from './amp-tape-capture.mjs';
const start=Date.parse('2026-12-31T20:00:00+09:00'),end=start+30*M,now=()=>Date.parse('2027-01-01T11:00:00+09:00');
const market='KRW-AMP',rows=[],bars=[];
let id=9007199254740993n;
for(let i=-1;i<30;i++){
 const t=start+i*M,p=.59,b=i<15?30:150,s=i<15?70:50;
 bars.unshift({market,candle_date_time_utc:new Date(t).toISOString().slice(0,19),candle_date_time_kst:new Date(t+9*3600000).toISOString().slice(0,19),unit:1,opening_price:p,trade_price:p,low_price:p,high_price:p,candle_acc_trade_volume:b+s,candle_acc_trade_price:p*(b+s)});
 rows.unshift({market,timestamp:t+1,sequential_id:String(id++),trade_price:p,trade_volume:b,ask_bid:'BID'});
 rows.unshift({market,timestamp:t+2,sequential_id:String(id++),trade_price:p,trade_volume:s,ask_bid:'ASK'});
}
const response=a=>({ok:true,text:async()=>JSON.stringify(a)});
const calls=[];
const get=async u=>{
 const x=new URL(u);calls.push(x);
 assert.equal(x.hostname,'api.bithumb.com');assert.equal(x.searchParams.get('market'),market);
 if(x.pathname.includes('candles'))return response(bars);
 assert.equal(x.searchParams.get('daysAgo'),'1');assert.equal(x.searchParams.get('to'),'20:30:00');
 const c=x.searchParams.get('cursor');return response(c?rows.slice(25):rows.slice(0,25));
};
const cap=await captureAmpTape(start,end,{get,now,pace:async()=>{},maxPages:3});
assert.equal(cap.source,'SYNTHETIC');assert.equal(cap.tradeStop,'LOWER_BOUND_REACHED');assert.equal(calls.length,3);
assert.equal(calls[2].searchParams.get('cursor'),rows[24].sequential_id);
const report=replayAmpTape(cap);assert.deepEqual(report.coverage,{RECONCILED:30});
assert.equal(report.before.current.metrics.buyTurnoverShare,.75);assert.ok(Math.abs(report.before.previous.metrics.buyTurnoverShare-.3)<1e-12);
const price={symbol:market,source:'SYNTHETIC',firstSurge:null,rows:[{asOf:end,status:'COMPRESSION_WATCH',compressed:true,returnPct:0,extensionPct:0,close:.59}]};
assert.equal(joinAmpPrice(price,report).joined[0].overlay.state,'SUPPORTS_RESEARCH');
assert.equal(joinAmpPrice({...price,rows:[{...price.rows[0],status:'DATA_UNVERIFIED'}]},report).joined[0].overlay.state,'UNVERIFIED');
assert.throws(()=>joinAmpPrice({...price,source:'BITHUMB_PUBLIC_CANDLES'},report),/MIXED_SOURCE/);
const tamper=structuredClone(cap);tamper.pages[0].body+=' ';assert.throws(()=>replayAmpTape(tamper),/RAW_DIGEST/);
const overlap=structuredClone(cap);overlap.pages.push(overlap.pages[0]);assert.throws(()=>replayAmpTape(overlap),/CURSOR_OVERLAP/);
const limited=await captureAmpTape(start,end,{get,now,pace:async()=>{},maxPages:1});const partial=replayAmpTape(limited);
assert.equal(limited.tradeStop,'PAGE_CAP');assert.ok(partial.coverage.UNVERIFIED>0);assert.equal(partial.before.previous.status,'UNVERIFIED');
await assert.rejects(()=>captureAmpTape(start,end,{get,now:()=>Date.parse('2027-01-08T11:00:00+09:00'),pace:async()=>{}}),/LOOKBACK_EXPIRED/);
await assert.rejects(()=>captureAmpTape(start,end,{get:async()=>({ok:false,status:429}),now,pace:async()=>{}}),/HTTP_429/);
await assert.rejects(()=>captureAmpTape(start,end,{get:async u=>new URL(u).pathname.includes('candles')?response(bars):response(rows.slice(0,25)),now,pace:async()=>{},maxPages:2}),/CURSOR_OVERLAP/);
console.log('DARK_AMP_TAPE_CAPTURE_MOCK_PASS; 30 synthetic minutes, 2 trade pages, cursor, bound/expired/rate-limit, coverage, hash, source isolation');
