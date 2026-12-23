// Bounded same-candle, three-way live read-only stage. Never publishes a grade.
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';import {pathToFileURL} from 'node:url';import {readFile,rm,mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import {createHash} from 'node:crypto';
import {collectCurrent} from './current-v108-collect-daily.mjs';import {run} from './current-v108-snapshot.mjs';import {enrichEvidence,compareEvidence} from './candidate-evidence-v108.mjs';import {summarizeCore} from './core-quality-v108.mjs';import {compact} from './daily-v108-compact.mjs';import {buildResearchQueue,trackPlan,Q,slotPlan} from './daily-v108-session.mjs';
const root=resolve(process.argv[2]),feed=resolve(process.argv[3]),imp=p=>import(pathToFileURL(resolve(root,p)).href),{makeApiV83}=await imp('server/trade-api-v83.mjs'),{paceApi}=await imp('server/stability-v81.mjs');
const read=async p=>JSON.parse(await readFile(p,'utf8')),load=async dir=>{const index=await read(join(dir,'index.json')),rows=[];for(const p of index.pages)rows.push(...(await read(join(dir,'pages',p.file))).rows);return {index,rows}};
const full=await load(join(feed,'daily-v108')),focus=await load(join(feed,'daily-v108-track')),active=new Set(['DISCOVERED','PREPARING','WATCH_RISK','WATCH_RECLAIM','REVIEW_SHADOW']),rank={A:4,B:3,BMINUS:2,C:1},candidates=new Map();
for(const r of [...full.rows,...focus.rows]){if(r.marketWarning!=='NONE'||r.dataStatus==='INVALID')continue;const count=r.branches.filter(b=>active.has(b.profiles.balanced?.state)).length,grade=Math.max(0,...r.branches.map(b=>rank[b.validGrade]??rank[b.grade]??0)),score=grade*100+count*10+(r.turnover24h>=3e8?15:0)+(r.quoteStatus==='FRESH'?5:0);if(count||grade)candidates.set(r.symbol,{symbol:r.symbol,score,grade});}
const set=new Set(['KRW-BTC']);const ranked=[...candidates.values()].sort((a,b)=>b.score-a.score||a.symbol.localeCompare(b.symbol));for(const x of ranked.slice(0,13))set.add(x.symbol);
const research=buildResearchQueue({rows:full.rows,asOf:full.index.asOf,fullMarketCoverage:true},null,full.index.candidates);for(const r of research.slice(0,4))set.add(r.symbol);
for(const r of full.rows.filter(r=>r.marketWarning==='NONE'&&r.dataStatus==='OK'&&r.turnover24h>=3e8).slice(0,20)){if(set.size>=20)break;set.add(r.symbol);}
const raw=paceApi(makeApiV83(),undefined,200);let calls=0,errors=0,halt=false;const api=async(p,a)=>{if(halt||calls>=140)throw Error('STAGE_REQUEST_CAP');calls++;try{return await raw(p,a);}catch(e){errors++;if(/429|503/.test(String(e.message)))halt=true;throw e;}};
let now=Date.now(),phase=now%Q;if(phase<61000)await new Promise(r=>setTimeout(r,61000-phase));else if(phase>600000||slotPlan(Math.floor(now/Q)*Q).mode==='FULL')await new Promise(r=>setTimeout(r,Q-phase+61000));
const all=await api('v1/market/all',{isDetails:'true'}),valid=new Set(all.map(x=>x.market)),symbols=[...set].filter(s=>valid.has(s));assert(symbols.length>=8&&symbols.length<=20);
const c=await collectCurrent(root,symbols,{api:(p,a)=>p==='v1/market/all'?all:api(p,a),gapLimit:6,cap:140,gapPriority:focus.index.candidates?.map(x=>x.symbol)??[]});
const dir=await mkdtemp(join(tmpdir(),'v108-quality-stage-')),hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),h=hash(c.archive);
try{
 const base=await run(root,c.source,c.archive,join(dir,'preliminary.json')),qualified=await run(root,{...c.source,qualityPolicy:'V108_RECENT_CORE_V1'},c.archive,join(dir,'qualified.json')),priorSymbols=focus.index.candidates?.map(x=>x.symbol)??[];
 const enhanced=await enrichEvidence(root,{source:{...c.source,qualityPolicy:'V108_RECENT_CORE_V1'},archive:c.archive,preliminary:qualified.report,api,limit:8,priorSymbols,canProbe:()=>!halt&&calls<137});
 assert.equal(hash(c.archive),h);assert(!halt);
 // Control time and archive held identical in all three evaluations. Quote
 // refresh is tested as a separate change so it cannot masquerade as tape impact.
 const control={...c.source,qualityPolicy:'V108_RECENT_CORE_V1',finishedAt:enhanced.source.finishedAt},by=new Map(enhanced.source.results.map(r=>[r.symbol,r]));
 const tapeOnly={...control,results:control.results.map(r=>({...r,flow:by.get(r.symbol)?.flow??r.flow}))};
 const ref=await run(root,control,c.archive,join(dir,'control.json')),flow=await run(root,tapeOnly,c.archive,join(dir,'flow.json')),after=await run(root,enhanced.source,c.archive,join(dir,'after.json'));
 assert.equal(hash(c.archive),h);
 for(const x of [base,qualified,ref,flow,after])assert(x.report.rows.every(r=>Object.values(r.branches).every(b=>b.entryAllowed===false))&&x.report.legacyScannerUsed===false);
 const sourceQuality={};for(const r of c.source.results)sourceQuality[r.dataStatus]=(sourceQuality[r.dataStatus]??0)+1;
 const result={asOf:c.source.analysisAsOf,scope:symbols.length,symbols,calls,errors,archiveQuality:sourceQuality,coreQuality:summarizeCore(c.source.results),gapAudit:{probed:c.stats.gapAudit.probed,actualRecovered:c.stats.gapAudit.directRecovered+c.stats.gapAudit.aggregateRecovered,confirmedNoTrade:c.stats.gapAudit.confirmedNoTrade,unknown:c.stats.gapAudit.unknown},researchQueueCandidates:research.length,qualificationComparison:compareEvidence(base.report,qualified.report),qualificationStates:base.report.rows.flatMap(r=>Object.entries(r.branches).flatMap(([k,b])=>{const q=qualified.report.rows.find(x=>x.symbol===r.symbol).branches[k];return b.profiles.balanced.state===q.profiles.balanced.state?[]:[{symbol:r.symbol,kind:k,from:b.profiles.balanced.state,to:q.profiles.balanced.state}]})),evidence:enhanced.info,tapeOnlyComparison:compareEvidence(ref.report,flow.report),quoteOnlyAfterTape:compareEvidence(flow.report,after.report),actualProfitVerified:false,entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
 console.log('DARK_QUALITY_LIVE_STAGE '+JSON.stringify(result));
}finally{await rm(dir,{recursive:true,force:true});}
