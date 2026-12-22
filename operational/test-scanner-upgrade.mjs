import assert from 'node:assert/strict';
import {modules,runScan,decisions,equal,fullWindowFingerprint} from './scanner-upgrade-replay.mjs';
import {createPrimaryProvider} from './incremental-primary-provider.mjs';
const m=await modules(process.argv[2],process.argv[3]),S=Date.parse('2026-12-22T08:00:00+09:00'),STEP=900000;
const {boundary,units}=m.deps,markets=Array.from({length:40},(_,i)=>({market:'KRW-T'+i,korean_name:'TEST'+i,market_warning:'NONE'})),source={};
for(const x of markets){source[x.market]={};for(const [tf,u] of Object.entries(units)){const end=boundary(S+STEP,u),step=u*60000;source[x.market][tf]=Array.from({length:240},(_,i)=>{const t=end-(240-i)*step,p=100+i/100+Number(x.market.slice(5))/1000;return {time:t,end:t+step,open:p,close:p+.1,high:p+.2,low:p-.1,volume:u,turnover:u*p}})}}
const ticker=a=>a.map(market=>({market,trade_price:103,trade_timestamp:S-STEP,timestamp:S-STEP,acc_trade_price_24h:4e8,signed_change_rate:.03}));
const args={market:markets,source,deps:m.deps,ticker};
const a=await runScan({...args,scan:m.orig,slot:S-STEP}),defaultCopy=await runScan({...args,scan:m.upgrade,slot:S-STEP});
const stripClock=r=>({...r,results:r.results.map(({checkedAt,...x})=>x)});assert.deepEqual(stripClock(a.result),stripClock(defaultCopy.result));assert.deepEqual(a.archive,defaultCopy.archive);
const b=await runScan({...args,scan:m.upgrade,slot:S-STEP,upgrade:true});
assert.deepEqual(decisions(a.result),decisions(b.result));assert.equal(b.provider.proofFrames,160);
const a1=await runScan({...args,scan:m.orig,slot:S,prior:a}),b1=await runScan({...args,scan:m.upgrade,slot:S,prior:b,upgrade:true});
assert.deepEqual(decisions(a1.result),decisions(b1.result));assert.equal(a1.hash,b1.hash);
assert.equal(b1.provider.modes.INCREMENTAL,160);assert.ok(b1.stat.rows<a1.stat.rows); // 4h old retention forced 200, candidate 16
const a2=await runScan({...args,scan:m.orig,slot:S+STEP,prior:a1}),b2=await runScan({...args,scan:m.upgrade,slot:S+STEP,prior:b1,upgrade:true});
assert.deepEqual(decisions(a2.result),decisions(b2.result));assert.equal(a2.hash,b2.hash);assert.equal(b2.provider.modes.REUSE,120);
// A missing/mismatched frame proof must trigger a full read instead of fabricated reuse.
const market=markets[0].market,tf='1h',bad=structuredClone(b1.proof);bad.frames[market+'|'+tf].archiveSha256='0'.repeat(64);
const provider=createPrimaryProvider(m.deps,{slot:S+STEP,priorAsOf:S,priorProof:bad});
const requests=[];const u=units[tf];
const api=async(p,a)=>{requests.push(a.count);const end=boundary(S+STEP,u);return source[market][tf].filter(x=>x.end<=end).slice(-a.count).reverse().map(x=>({market,unit:u,candle_date_time_utc:new Date(x.time).toISOString().slice(0,19),opening_price:x.open,high_price:x.high,low_price:x.low,trade_price:x.close,candle_acc_trade_volume:x.volume,candle_acc_trade_price:x.turnover}))};
const repaired=await provider.provider({api,market,tf,now:S+STEP+60000,cached:b1.archive[market][tf],verifiedEnd:b1.verified[market][tf]});
assert.deepEqual(requests,[200]);assert.ok(repaired.meta.sourceFresh);
// Same receipt with a corrected overlapping price: fail closed, old bytes unaffected.
const ctrl=createPrimaryProvider(m.deps,{slot:S+STEP,priorAsOf:S,priorProof:b1.proof,forceAudit:true});
const before=JSON.stringify(b1.archive[market][tf]);const broken=await ctrl.provider({api:async(p,a)=>{const rows=await api(p,a);rows[0].candle_acc_trade_volume+=1;return rows},market,tf,now:S+STEP+60000,cached:b1.archive[market][tf],verifiedEnd:b1.verified[market][tf]});
assert.equal(broken.meta.sourceFresh,false);assert.equal(broken.bars.length,0);assert.equal(JSON.stringify(b1.archive[market][tf]),before);
console.log('DARK_UPGRADE_SYNTHETIC '+JSON.stringify({markets:40,defaultUnchanged:true,threeSlots:3,decisionParity:true,windowParity:true,proofTamperForcesFull:true,conflictBlocked:true,originalBoundary:a1.stat,candidateBoundary:b1.stat,originalNext:a2.stat,candidateNext:b2.stat,candidateModes:b2.provider.modes}));
