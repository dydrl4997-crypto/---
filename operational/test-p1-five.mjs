import assert from 'node:assert/strict';import {test} from 'node:test';import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import {observe,decodeFive} from './p1-five-minute.mjs';
const root=process.argv[2],fixture=process.argv[3];
const {normalizeTick,reconcileTape}=await import(pathToFileURL(resolve(root,'server/flow-v84.mjs')).href);
const {parseTradeRows}=await import(pathToFileURL(resolve(root,'server/trade-api-v83.mjs')).href);
const end=1796924700000;
const read=(s,n)=>readFile(resolve(fixture,String(end),s,n),'utf8');
test('real V120.1 saved 5m candle and original exact tape',async()=>{
 let count=0; const api=async(path)=>path.includes('candles')?JSON.parse(await read('KRW-ADA','candle-5.json')):parseTradeRows(await read('KRW-ADA','ticks-'+count+++'.json'));
 const r=await observe(api,normalizeTick,reconcileTape,'KRW-ADA',end,{clock:()=>end+120000,deadline:end+180000,maxPages:1});
 assert.equal(r.status,'RAW_RECONCILED');assert.equal(r.flow.trades>0,true);assert.equal(r.gradeOverride,false);
});
test('actual gap without proof is not neutral or synthesized',async()=>{
 const api=async(path)=>path.includes('candles')?JSON.parse(await read('KRW-AAVE','candle-5.json')):[];
 const r=await observe(api,normalizeTick,reconcileTape,'KRW-AAVE',end,{clock:()=>end+120000,deadline:end+180000,maxPages:1});
 assert.equal(r.status,'UNKNOWN');assert.equal(r.bar,null);assert.equal(r.flow,null);
});
test('future slot fails closed',async()=>{
 const r=await observe(()=>{throw Error('must not fetch')},normalizeTick,reconcileTape,'KRW-ADA',end,{clock:()=>end-1});assert.equal(r.status,'UNKNOWN');assert.equal(r.flow,null);
});
