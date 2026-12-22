import assert from 'node:assert/strict';
import {modules,runScan,decisions,equal} from './scanner-upgrade-replay.mjs';
const m=await modules(process.argv[2],process.argv[3]),S=Date.parse('2026-12-22T08:00:00+09:00'),STEP=900000;
const {boundary,units}=m.deps,markets=Array.from({length:12},(_,i)=>({market:'KRW-G'+i,korean_name:'TEST'+i,market_warning:'UNKNOWN'})),source={};
for(const x of markets){source[x.market]={};for(const [tf,u] of Object.entries(units)){const end=boundary(S+STEP,u),step=u*60000;source[x.market][tf]=Array.from({length:240},(_,i)=>{const t=end-(240-i)*step,p=100+i/100;return {time:t,end:t+step,open:p,close:p+.1,high:p+.2,low:p-.1,volume:u,turnover:u*p}}).filter((_,i)=>i!==100&&(!(tf==='15m'&&Number(x.market.slice(5))%2===0)||i!==239));}}
const args={market:markets,source,deps:m.deps};
const a=await runScan({...args,scan:m.orig,slot:S}),b=await runScan({...args,scan:m.upgrade,slot:S,upgrade:true,upgradePolicy:'v2'});
assert.deepEqual(decisions(a.result),decisions(b.result));
const aa=await runScan({...args,scan:m.orig,slot:S+STEP,prior:a}),bb=await runScan({...args,scan:m.upgrade,slot:S+STEP,prior:b,upgrade:true,upgradePolicy:'v2'});
assert.deepEqual(decisions(aa.result),decisions(bb.result));assert.equal(aa.hash,bb.hash);
assert.equal(bb.provider.modes.REUSE,36);assert.equal(bb.provider.modes.INCREMENTAL,12);
assert.equal(bb.result.results.filter(x=>x.dataHealth.find(z=>z.tf==='15m').latest===false).length,6);
assert.ok(bb.result.results.filter(x=>x.dataHealth.find(z=>z.tf==='15m').latest===false).every(r=>r.entryReady===false&&r.tier==='U'));
assert.equal(Object.keys(bb.proof.frames).length,48); // response proof includes missing latest, not a valid candle mark
assert.equal(Object.values(bb.proof.frames).filter(x=>x.verifiedEnd===null).length,6);
console.log('DARK_V2_GAP_SYNTHETIC '+JSON.stringify({scope:12,decisionParity:true,oldGapPreserved:true,latestMissingBlocked:6,candidateModes:bb.provider.modes,original:aa.stat,candidate:bb.stat}));
