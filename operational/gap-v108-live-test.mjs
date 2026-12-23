import {resolve,join} from 'node:path';import {pathToFileURL} from 'node:url';import {readFile,mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import assert from 'node:assert/strict';
import {collectCurrent} from './current-v108-collect-daily.mjs';import {auditGaps} from './gap-audit-v108.mjs';import {run} from './current-v108-snapshot.mjs';import {compact} from './daily-v108-compact.mjs';import {pack,slotPlan,Q} from './daily-v108-session.mjs';
const root=resolve(process.argv[2]),feed=resolve(process.argv[3]),imp=p=>import(pathToFileURL(resolve(root,p)).href),{makeApiV83}=await imp('server/trade-api-v83.mjs'),{paceApi}=await imp('server/stability-v81.mjs');
const index=JSON.parse(await readFile(join(feed,'index.json'),'utf8')),rows=[];for(const p of index.pages)rows.push(...JSON.parse(await readFile(join(feed,'pages',p.file),'utf8')).rows);
const chosen=new Set(['KRW-BTC']);for(const quality of ['OK','PARTIAL','INVALID'])for(const x of rows.filter(r=>r.dataStatus===quality&&r.marketWarning==='NONE'&&r.symbol!=='KRW-BTC').slice(0,4))chosen.add(x.symbol);
const caller=paceApi(makeApiV83(),undefined,250);let calls=0,errors=0,halt=false;const api=async(p,a)=>{if(halt||calls>=130)throw Error('STAGE_REQUEST_CAP');calls++;try{return await caller(p,a)}catch(e){errors++;if(/429|503/.test(String(e.message)))halt=true;throw e;}};
let now=Date.now(),phase=now%Q;if(phase<61000)await new Promise(r=>setTimeout(r,61000-phase));else if(phase>600000||slotPlan(Math.floor(now/Q)*Q).mode==='FULL')await new Promise(r=>setTimeout(r,Q-phase+61000));
const all=await api('v1/market/all',{isDetails:'true'}),known=new Set(all.map(x=>x.market)),symbols=[...chosen].filter(x=>known.has(x));assert(symbols.length>=9&&symbols.length<=13);const c=await collectCurrent(root,symbols,{api:(p,a)=>p==='v1/market/all'?all:api(p,a),gapLimit:0,cap:130});
const baseline=structuredClone(c),sets=c.archive.markets,slot=c.source.analysisAsOf;
// Recompute evidence from the unchanged raw bars. Clear cached label projection before new proof.
for(const r of c.source.results){delete r.sharedGapEvidenceV110;}
const a=await auditGaps(root,{rows:c.source.results,sets,slot,api,limit:12,canProbe:()=>!halt&&calls<120&&Date.now()<slot+Q-90000});
assert(!halt&&a.syntheticBars===0&&a.entryAllowed===false);let added=0,removed=0,changed=0;for(const sym of symbols)for(const [tf,b] of Object.entries(baseline.archive.markets[sym])){const after=sets[sym][tf],map=new Map(after.map(x=>[x.time,x]));for(const x of b){if(!map.has(x.time))removed++;else if(JSON.stringify(x)!==JSON.stringify(map.get(x.time)))changed++;}added+=after.filter(x=>!b.some(y=>y.time===x.time)).length;}
assert.equal(changed,0);assert(added<=a.directRecovered+a.aggregateRecovered);assert(removed<=a.directRecovered+a.aggregateRecovered);
c.source.finishedAt=Date.now();c.archive.savedAt=c.source.finishedAt;const dir=await mkdtemp(join(tmpdir(),'gap-stage-'));try{
const prior=null,before=await run(root,baseline.source,baseline.archive,join(dir,'before.json'),prior),after=await run(root,c.source,c.archive,join(dir,'after.json'),prior),selection=symbols.map(symbol=>({symbol,reason:'USER_SELECTED'})),stats={calls,errors},disc={universe:all.length};
const old=compact(before,baseline.source,selection,disc,stats,'stage-old','local'),next=compact(after,c.source,selection,disc,stats,'stage-new','local');next.gapAudit=a;
const b=pack(next,{baselineAsOf:slot-Q,candidates:[]});assert(next.rows.every(r=>r.branches.every(x=>!x.entryAllowed)));assert(b.index.pages.every(p=>p.bytes<240000));
const delta=next.rows.flatMap(r=>r.branches.map(z=>({symbol:r.symbol,kind:z.kind,from:old.rows.find(x=>x.symbol===r.symbol).branches.find(x=>x.kind===z.kind).validGrade,to:z.validGrade}))).filter(z=>z.from!==z.to);
console.log('DARK_GAP_LIVE_STAGE '+JSON.stringify({asOf:slot,symbols,scope:symbols.length,calls,errors,gapAudit:a,baselineCounts:old.counts,newCounts:next.counts,gradeChanges:delta,added,removed,changed,derivedBytes:b.index.pages.reduce((n,p)=>n+p.bytes,0),actualProfitVerified:false,entryAllowed:false,ordersEnabled:false,alertsEnabled:false}));
}finally{await rm(dir,{recursive:true,force:true});}
