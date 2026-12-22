import assert from 'node:assert/strict';import {mkdtemp,rm,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {resolve,join} from 'node:path';import {pathToFileURL} from 'node:url';import {prepare,run} from './current-v108-snapshot.mjs';
const root=resolve(process.argv[2]),{units,boundary}=await import(pathToFileURL(resolve(root,'js/data-health.mjs')).href),{assessFrames}=await import(pathToFileURL(resolve(root,'server/stability-v81.mjs')).href);
const t=Date.parse('2026-12-21T00:15:00+09:00'),q=900000;
function fixture(at=t){const markets={},results=[];for(const [i,sym] of ['KRW-BTC','KRW-ETH','KRW-TEST','KRW-USDT'].entries()){
 const sets=Object.fromEntries(Object.entries(units).map(([tf,u])=>{const e=boundary(at,u),step=u*60000;return [tf,Array.from({length:200},(_,j)=>{const price=100+i*30+(tf==='15m'&&j===199?9:0);return{time:e-(200-j)*step,end:e-(199-j)*step,open:100+i*30,high:price+1,low:99+i*30,close:price,volume:1e6,turnover:1e8}})]}));
 const health=Object.values(assessFrames(sets,at));markets[sym]=sets;results.push({symbol:sym,koreanName:sym,marketWarning:'NONE',dataStatus:'OK',dataHealth:health,candleEnds:Object.fromEntries(Object.entries(sets).map(([tf,v])=>[tf,v.at(-1).end])),gapPolicy:{entryExcluded:false},tier:'A',score:99,strategy:'legacy must not influence',initialTicker:{status:'UNVERIFIED'},flow:{tape:{status:'UNVERIFIED'}},turnover24h:1e10});}
 return [{version:'8.9',dataRevision:'10.4',slot:at,analysisAsOf:at,total:results.length,status:'OK',startedAt:at+1000,finishedAt:at+3000,metrics:{fullCoverage:false},results},{schema:1,version:'8.9',dataRevision:'10.4',savedAt:at+3000,markets}];}
const dir=await mkdtemp(join(tmpdir(),'dark-snapshot-test-'));let passed=0;
try{
 const [s,a]=fixture();const before=JSON.stringify([s,a]);const p=await prepare(root,s,a);assert.equal(JSON.stringify([s,a]),before);assert.equal(p.rows.length,4);assert.equal(p.legacyScannerUsed,false);assert.ok(p.rows.every(r=>r.source.tier===undefined&&r.source.score===undefined));passed++;
 assert.equal(p.rows[0].source.specialResearch.currentDay7.qualified,true);assert.equal(p.rows[0].source.specialResearch.previousDay7.qualified,false);assert.equal(p.rows[0].source.specialResearch.checkpoint0015,'CURRENT_AND_PREVIOUS_DAY_SEPARATE_OBSERVATION');assert.equal(p.market.decision.regime,'UNVERIFIED');passed++;
 const out=await run(root,s,a,join(dir,'one.json'));assert.equal(out.report.positionContext.inputStatus,'NO_POSITION_INPUT');assert.equal(out.report.scope,4);assert.equal(out.report.fullMarketCoverage,false);assert.equal(out.report.ordersEnabled,false);assert.ok(out.report.rows.every(r=>Object.keys(r.branches).length===3));assert.equal(JSON.stringify(out).includes('BPLUS'),false);passed++;
 const [s2,a2]=fixture(t+q);const out2=await run(root,s2,a2,join(dir,'two.json'),out.tracking);assert.equal(out2.tracking.asOf,t+q);assert.equal(out2.report.asOf,t+q);assert.deepEqual(JSON.parse(await readFile(join(dir,'two.json'),'utf8')),out2);passed++;
 await assert.rejects(()=>run(root,s,a,join(dir,'old.json'),out2.tracking));passed++;
 const [s3,a3]=fixture();a3.markets['KRW-BTC']['15m'].push({...a3.markets['KRW-BTC']['15m'].at(-1),time:t,end:t+q,high:9999,close:9999});const future=await prepare(root,s3,a3);assert.deepEqual(future.rows[0].sets,p.rows[0].sets);passed++;
 const [s4,a4]=fixture();a4.markets['KRW-BTC']['15m'].splice(-2,1);const missing=await prepare(root,s4,a4);assert.equal(missing.rows[0].source.specialResearch.volatility.verified,false);passed++;
 await assert.rejects(()=>prepare(root,{...s,total:s.total+1},a));passed++;
 console.log('DARK_CURRENT_SNAPSHOT_TESTS '+passed+' PASS');
}finally{await rm(dir,{recursive:true,force:true});}
