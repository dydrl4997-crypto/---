// Offline evidence checks; uses pinned original r14 tickerSnapshot, not exchange data.
import assert from 'node:assert/strict';
import {collectQuotes} from './refresh-quotes.mjs';
import {tickerSnapshot} from '../dark-r14/scanner/server/evidence-v85.mjs';
const asOf=1797603300000,now=asOf+300000,source={analysisAsOf:asOf,finishedAt:now-500,status:'PARTIAL',metrics:{fullCoverage:true},results:[{symbol:'KRW-BTC'},{symbol:'KRW-ETH'},{symbol:'KRW-SOL'}]};
let r=await collectQuotes(source,async()=>[{market:'KRW-BTC',trade_price:100,trade_timestamp:now-100,timestamp:now-50},{market:'KRW-ETH',trade_price:50,trade_timestamp:now-90000,timestamp:now-10}],tickerSnapshot,()=>now);
assert.equal(r.quoteFresh,1);assert.equal(r.rows['KRW-ETH'].quoteStatus,'STALE');assert.equal(r.rows['KRW-SOL'].quoteStatus,'UNVERIFIED');assert.equal(r.ordersEnabled,false);
for(const api of [async()=>{throw Error('HTTP 429')},async()=>({error:'bad schema'})]){
 r=await collectQuotes(source,api,tickerSnapshot,()=>now);assert.equal(r.errors.length,1);assert.equal(r.quoteFresh,0);
}
await assert.rejects(()=>collectQuotes({...source,metrics:{fullCoverage:false}},async()=>[],tickerSnapshot,()=>now));
console.log('PASS: quote sidecar fresh/stale/missing, 429, invalid response, coverage rejection');
