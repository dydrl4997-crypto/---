import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createIncrementalCollector,exactWindow} from './incremental-candles.mjs';
const root=resolve(process.argv[2]),imp=p=>import(pathToFileURL(resolve(root,p)).href);
const {units,boundary,inspectBars}=await imp('js/data-health.mjs'),{requestClosed,mergeChecked}=await imp('server/repair-v86.mjs');
const collect=createIncrementalCollector({requestClosed,mergeChecked,units,boundary,inspectBars});
const symbol='KRW-TEST',slot=Date.parse('2026-12-22T08:00:00+09:00'),step=900000,m=60000;
const b=(time,u)=>{const p=100+(time/(u*m)%97)/10;return {time,end:time+u*m,open:p,high:p+2,low:p-1,close:p+1,volume:3,turnover:3*p}};
const raw=(x,u,market=symbol)=>({market,unit:u,candle_date_time_utc:new Date(x.time).toISOString().slice(0,-1),opening_price:x.open,high_price:x.high,low_price:x.low,trade_price:x.close,candle_acc_trade_volume:x.volume,candle_acc_trade_price:x.turnover});
const api=async(path,a)=>{const u=Number(path.split('/').at(-1)),end=Date.parse(a.to+'+09:00');return Array.from({length:a.count},(_,i)=>raw(b(end-(i+1)*u*m,u),u));};
const get=(tf,at,previous,extra={})=>collect({api,market:symbol,tf,slot:at,previous,...extra});
let checks=0;function ok(c){assert.ok(c);checks++}
for(const tf of Object.keys(units)){
 const a=await get(tf,slot-step),x=await get(tf,slot,a.record),ref=await get(tf,slot);
 ok(x.mode==='INCREMENTAL'&&x.requests[0]===16&&exactWindow(x.bars,ref.bars));
 const y=await get(tf,slot+step,x.record),ref2=await get(tf,slot+step);
 ok(exactWindow(y.bars,ref2.bars)&&y.mode===(tf==='15m'?'INCREMENTAL':'REUSE'));
}
const old=await get('15m',slot);const before=JSON.stringify(old.record);
const older=await get('15m',slot+13*step,old.record);ok(older.mode==='FULL'&&older.reason==='BACKFILL_REQUIRED');
const audit=await get('15m',slot+step,old.record,{forceAudit:true});ok(audit.mode==='FULL'&&audit.reason==='EXPLICIT_AUDIT');
const stale=await get('15m',slot+step,{...old.record,lastFullAt:slot-86400000});ok(stale.mode==='FULL'&&stale.reason==='PERIODIC_AUDIT_DUE');
const gappy={...old.record,archive:old.archive.filter((_,i)=>i!==100)};
const fallback=await get('15m',slot+step,gappy);ok(fallback.mode==='FULL'&&fallback.reason==='CACHE_NOT_FULLY_VERIFIED'&&fallback.bars.length===200);
const sparseApi=async(p,a)=>{const rows=await api(p,a);return a.count===16?rows.filter((_,i)=>i!==1):rows};
const gap=await get('15m',slot+step,old.record,{api:sparseApi});ok(gap.mode==='FULL'&&gap.requests.join(',')==='16,200');
const malformed=async(p,a)=>a.count===16?[{market:'KRW-WRONG'}]:api(p,a);
ok((await get('15m',slot+step,old.record,{api:malformed})).mode==='FULL');
const corrected=async(p,a)=>{const rows=await api(p,a);rows[1].candle_acc_trade_volume++;return rows};
await assert.rejects(get('15m',slot+step,old.record,{api:corrected}),/CLOSED_BAR_CONFLICT/);checks++;
const disappeared=async(p,a)=>(await api(p,a)).filter((_,i)=>i!==3);
await assert.rejects(get('15m',slot+step,old.record,{api:disappeared,forceAudit:true}),/CLOSED_BAR_DISAPPEARED/);checks++;
await assert.rejects(get('15m',slot+step,old.record,{api:async()=>[]}),/EMPTY_CANDLE_RESPONSE/);checks++;
await assert.rejects(get('15m',slot+step,{...old.record,archive:[...old.archive,old.archive.at(-1)]}),/CACHE_INTEGRITY_FAILURE/);checks++;
await assert.rejects(get('15m',slot+step,{...old.record,market:'KRW-OTHER'}),/BASELINE_IDENTITY/);checks++;
ok(JSON.stringify(old.record)===before);
// Historical correction outside recent overlap: intentionally not detected by incremental
// until forced full audit. Verify full audit blocks it rather than hide it.
const historicChange=async(p,a)=>{const rows=await api(p,a);if(a.count===200)rows[100].candle_acc_trade_volume++;return rows};
ok((await get('15m',slot+step,old.record,{api:historicChange})).mode==='INCREMENTAL');
await assert.rejects(get('15m',slot+step,old.record,{api:historicChange,forceAudit:true}),/CLOSED_BAR_CONFLICT/);checks++;
console.log('PASS incremental candidate '+checks+' cases: all four frames, exact window, safe fallback, older correction audit, cache preservation');
