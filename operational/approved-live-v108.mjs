// Bounded real-market acceptance test. Never publish feed or enable order/alert.
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';import {pathToFileURL} from 'node:url';
import {readFile,rm,mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';
import {collectCurrent} from './current-v108-collect-daily.mjs';
import {run} from './current-v108-snapshot.mjs';import {candidatePass} from './candidate-pass-v108.mjs';
import {compact} from './daily-v108-compact.mjs';import {pack,Q} from './daily-v108-session.mjs';
import {minuteEvidence} from './candidate-evidence-v108.mjs';
import {summarizeCore} from './core-quality-v108.mjs';
const root=resolve(process.argv[2]),feed=resolve(process.argv[3]),imp=p=>import(pathToFileURL(resolve(root,p)).href);
const {makeApiV83}=await imp('server/trade-api-v83.mjs'),{paceApi}=await imp('server/stability-v81.mjs');
const read=p=>readFile(p,'utf8').then(JSON.parse),index=await read(join(feed,'daily-v108','index.json')),focus=await read(join(feed,'daily-v108-track','index.json'));
const raw=paceApi(makeApiV83(),undefined,200);let calls=0,errors=0,halt=false;const api=async(p,a)=>{if(halt||calls>=150)throw Error('STAGE_REQUEST_CAP');calls++;try{return await raw(p,a);}catch(e){errors++;if(/429|503/.test(String(e.message)))halt=true;throw e;}};
let now=Date.now(),phase=now%Q;if(phase<61000)await new Promise(r=>setTimeout(r,61000-phase));else if(phase>600000)await new Promise(r=>setTimeout(r,Q-phase+61000));
const all=await api('v1/market/all',{isDetails:'true'}),valid=new Set(all.map(x=>x.market));const symbols=new Set(['KRW-BTC','KRW-ETH','KRW-XRP','KRW-SOL','KRW-DOGE','KRW-ADA','KRW-HOME']);
for(const c of [...(focus.candidates??[]),...(index.candidates??[])])if(symbols.size<15)symbols.add(c.symbol);
for(const u of ['KRW-SUI','KRW-LINK','KRW-AVAX','KRW-HBAR','KRW-XLM','KRW-TRX','KRW-ETC','KRW-ATOM','KRW-NEAR','KRW-AAVE','KRW-DOT','KRW-SEI','KRW-UNI'])if(symbols.size<20)symbols.add(u);
const scope=[...symbols].filter(x=>valid.has(x));assert(scope.length>=10&&scope.length<=20);
const c=await collectCurrent(root,scope,{api:(p,a)=>p==='v1/market/all'?all:api(p,a),gapLimit:5,cap:150,gapPriority:scope.slice(0,5),flowSymbols:scope.slice(0,2)});
assert(!halt);c.source.qualityPolicy='V108_RECENT_CORE_V1';c.source.metrics.fullCoverage=false;
const dir=await mkdtemp(join(tmpdir(),'approved-stage-'));
try{
 const base=await run(root,c.source,c.archive,join(dir,'base.json'));const ep=await candidatePass({root,source:c.source,archive:c.archive,base,api,analyze:s=>run(root,s,c.archive,join(dir,'after.json')),limit:6,canProbe:()=>!halt&&calls<140,priorSymbols:scope.slice(0,5),alreadyRequested:scope.slice(0,2)});
 const r=ep.result,source=ep.source,t=source.analysisAsOf,quality=summarizeCore(source.results);
 const minuteSamples=[];const {requestClosed}=await imp('server/repair-v86.mjs');
 for(const symbol of scope.slice(0,3))try{const bars=await requestClosed(api,symbol,1,t,15,t);minuteSamples.push({symbol,...minuteEvidence(bars,c.archive.markets[symbol]['15m'].at(-1),t)});}catch(e){minuteSamples.push({symbol,status:'UNVERIFIED',reason:String(e.message).slice(0,100)});}
 const reasons={};for(const row of r.report.rows)for(const b of Object.values(row.approvedBranches))reasons[b.reason]=(reasons[b.reason]??0)+1;
 const existingCandidates=r.report.rows.flatMap(row=>Object.entries(row.branches).filter(([k,b])=>['A','B','BMINUS'].includes(b.currentGrade)).map(([k,b])=>({symbol:row.symbol,kind:k,grade:b.currentGrade,watch:b.earlyWatch,approved:row.approvedBranches[k],other:Object.values(row.approvedBranches).filter(x=>x.kind==='BREAKOUT'||x.kind==='SURGE_PULLBACK').map(x=>({kind:x.kind,grade:x.grade,status:x.status,reason:x.reason,facts:x.facts,coreQuality:x.coreQuality})),hard:b.sourceHard})));
 console.log('DARK_APPROVED_DIAGNOSTICS '+JSON.stringify({reasons,existingCandidates,minuteSamples}));
 assert.equal(r.report.rows.length,scope.length);assert(r.report.rows.every(x=>Object.keys(x.approvedBranches).length===5&&Object.values(x.approvedBranches).every(b=>b.entryAllowed===false)));
 assert.equal(Object.values(r.report.approvedCounts).reduce((a,b)=>a+b,0),scope.length*5);
 const compacted=compact(r,source,scope.map(symbol=>({symbol,reason:'USER_SELECTED'})),{universe:all.length,fresh:scope.length,stage:'TRACK'}, {calls,errors},'STAGE','STAGE',source.finishedAt);
 const packed=pack(compacted,{baselineAsOf:t-Q,candidates:[]});
 assert(packed.index.approvedPolicy==='V108_APPROVED_FIVE_20261223');assert(packed.index.pages.every(p=>p.bytes<=240000));
 assert(!halt&&r.report.legacyScannerUsed===false&&r.report.ordersEnabled===false&&r.report.alertsEnabled===false);assert(quality.anyReady>0,'NO_REAL_CORE_READY');
 console.log('DARK_APPROVED_LIVE '+JSON.stringify({asOf:t,scope:scope.length,symbols:scope,calls,errors,coreReady:quality.anyReady,counts:r.report.approvedCounts,existingCounts:r.report.counts,evidence:ep.report,minuteSamples,stagedPageBytes:packed.index.pages.reduce((a,p)=>a+p.bytes,0),stateBytes:Buffer.byteLength(JSON.stringify(r.tracking)),candidates:packed.session.candidates.map(c=>({symbol:c.symbol,grade:c.grade,branches:c.branches})),fiveBranchesVerified:true,legacyScannerUsed:false,ordersEnabled:false,alertsEnabled:false,actualProfitVerified:false}));
}finally{await rm(dir,{recursive:true,force:true});}
