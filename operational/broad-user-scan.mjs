// ISOLATED 60-SYMBOL BROAD CANDIDATE — not deployed; read-only manual V108 scanner. Public market data only, bounded call count.
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {collectCurrent} from './current-v108-collect-broad.mjs';
import {run} from './current-v108-snapshot.mjs';
import {auditBatch,summarizeDiscovery,summarizeFrameQuality} from './v108-data-quality.mjs';
const Q=900000,valid=s=>typeof s==='string'&&/^KRW-[A-Z0-9]+$/.test(s),num=x=>typeof x==='number'&&Number.isFinite(x);
export function select(markets,tickers,prior,manual=[],cap=60){
 if(!Number.isSafeInteger(cap)||cap<1||cap>60)throw Error('SCOPE_CAP');
 const map=new Map(markets.map(x=>[x.market,x]));if(map.size!==markets.length||!map.has('KRW-BTC'))throw Error('MARKET_LIST_INVALID');
 if(manual.length){if(manual.some(s=>!valid(s)||!map.has(s))||new Set(manual).size!==manual.length||new Set(['KRW-BTC',...manual]).size>cap)throw Error('MANUAL_SCOPE_INVALID');return [{symbol:'KRW-BTC',reason:'BTC_BENCHMARK'},...manual.filter(s=>s!=='KRW-BTC').map(symbol=>({symbol,reason:'USER_SELECTED'}))];}
 const eligible=tickers.filter(x=>valid(x.symbol)&&x.turnover>=3e8&&map.get(x.symbol)?.market_warning==='NONE');
 const found=new Set(['KRW-BTC']),r=[{symbol:'KRW-BTC',reason:'BTC_BENCHMARK'}];
 function add(xs,reason,limit){let n=0;for(const x of xs){if(r.length>=cap||n>=limit)break;const s=x.symbol;if(!map.has(s)||found.has(s)||map.get(s).market_warning!=='NONE')continue;found.add(s);r.push({symbol:s,reason});n++;}}
 add(prior?.watch??[],'PREVIOUS_WATCH_RECHECK',10);
 add([...eligible].sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)||b.turnover-a.turnover),'ABS_DAILY_CHANGE_PRESELECT',Math.min(15,cap));
 add([...eligible].sort((a,b)=>b.turnover-a.turnover),'LIQUIDITY_PRESELECT',cap);
 return r;
}
export function compact(result,source,selection,discovery,stats,runId,commit,finishedAt=source.finishedAt){
 const r=result.report; if(r.legacyScannerUsed!==false||r.fullMarketCoverage!==false||r.ordersEnabled!==false||r.alertsEnabled!==false||r.rows.length!==selection.length||r.asOf!==source.analysisAsOf||!r.dipReclaimSummary)throw Error('ENGINE_SCOPE_MISMATCH');
 const K=['PULLBACK','REBOUND','MOMENTUM'],grades=['A','B','BMINUS','C',null];let rows=[];
 for(const x of r.rows){const orig=source.results.find(y=>y.symbol===x.symbol);if(!orig||!selection.some(y=>y.symbol===x.symbol)||K.some(k=>!x.branches[k]||!grades.includes(x.branches[k].currentGrade)||!grades.includes(x.branches[k].currentValidGrade)||x.branches[k].entryAllowed!==false))throw Error('INVALID_BRANCH');
 const safeB=(z,k)=>({kind:k,grade:z.currentGrade,validGrade:z.currentValidGrade,firstGrade:z.firstGrade,score:z.score,status:z.status,internalBStage:z.internalBStage,phase:z.phase,event:z.event,review:z.review,entryAllowed:false,hard:z.sourceHard,executionGates:z.executionGates,reasons:z.reasons,plan:z.plan?{referenceEntry:z.plan.referenceEntry??null,stopTrigger:z.plan.stopTrigger??null,target1:z.plan.target1??null,netRR:z.plan.netRR??null}:null,earlyResearch:z.earlyResearch,profiles:Object.fromEntries(Object.entries(z.profiles).map(([p,v])=>[p,{state:v.state,signals:v.signals?.map(q=>q.name||q.id).slice(0,8)}]))});
 rows.push({symbol:x.symbol,name:x.name,dataStatus:orig.dataStatus,quoteStatus:orig.initialTicker?.status??'UNVERIFIED',marketWarning:orig.marketWarning,turnover24h:x.turnover24h,reason:selection.find(y=>y.symbol===x.symbol).reason,branches:K.map(k=>safeB(x.branches[k],k)),context:{relative:x.context.earlyStrengthResearch.relativeStrength,indicators:x.context.earlyStrengthResearch.indicators,geometry:x.context.geometry?{support:x.context.geometry.support?.level??null,resistance:x.context.geometry.resistance?.level??null,reclaim:x.context.geometry.reclaim,supportLoss:x.context.geometry.supportLoss}:null,flow:x.context.flow,divergences:x.context.divergences.map(d=>({tf:d.tf,side:d.side})),special:x.context.special,dip:x.context.dipReclaimResearch.observations.slice(-4).map(a=>({anchorAt:a.anchorAt,pathStatus:a.pathStatus,reference:a.reference??null,closePct:a.closePct??null,maxFallPct:a.maxFallPct??null,shortSupport:a.shortSupport??null,hourCloseHeld:a.hourCloseHeld??null,relative1hPP:a.relative1hPP??null,candidatePrice:a.candidatePrice,candidateActivity:a.candidateActivity,entryAllowed:false})),dataHealth:x.context.dataHealth}});
 }
 return {schema:'dark-v108-mobile-feed-v1',engine:'V108-CURRENT-20261222',asOf:r.asOf,finishedAt,runId,commit,mode:'SCOPED_MANUAL_READ_ONLY',fullMarketCoverage:false,legacyScannerUsed:false,ordersEnabled:false,alertsEnabled:false,entryAllowed:false,actualProfitVerified:false,discovery,scope:r.scope,api:stats,counts:r.counts,watch:r.watchSelected.map(x=>({symbol:x.symbol,grade:x.grade,branches:x.branches})),priority:r.earlyResearchPriority,events:r.events,dipSummary:r.dipReclaimSummary,market:{decision:r.market?.decision??null,scope:'LIMITED_NOT_WHOLE_MARKET'},positionContext:{status:r.positionContext?.inputStatus??'NO_POSITION_INPUT'},rows};
}
async function main(){
 const root=resolve(process.argv[2]),out=resolve(process.argv[3]),prevPath=process.argv[4],imp=p=>import(pathToFileURL(resolve(root,p)).href);const {makeApiV83}=await imp('server/trade-api-v83.mjs'),{paceApi}=await imp('server/stability-v81.mjs');const api=paceApi(makeApiV83(),undefined,200);
 const read=async p=>{try{return JSON.parse(await readFile(p,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}};
 const prior=await read(join(prevPath,'latest.json')),priorState=await read(join(prevPath,'state.json'));const now=Date.now(),phase=now%Q;
 if(phase<61000)await new Promise(r=>setTimeout(r,61000-phase));else if(phase>660000)await new Promise(r=>setTimeout(r,Q-phase+61000));
 const slot=Math.floor(Date.now()/Q)*Q;if(prior?.asOf>=slot){console.log('DARK_USER_SCAN_ALREADY_CURRENT '+prior.runId);return;}
 if(priorState&&(priorState.asOf!==prior?.asOf||priorState.schema!=='dark-current-v108-unified-v1'))throw Error('PREVIOUS_STATE_MISMATCH');
 let calls=0,errors=0,halt=false;const bounded=async(p,args)=>{if(halt||calls>=280||Date.now()>=slot+Q-10000)throw Error('PUBLIC_SCAN_CAP_OR_TIME');if(!/^v1\/(market\/all|ticker|candles\/minutes\/(15|30|60|240)|trades\/ticks)$/.test(p))throw Error('ENDPOINT_DENIED');calls++;try{return await api(p,args);}catch(e){errors++;if(/HTTP\s*[_ ]?(429|503)/i.test(String(e.message)))halt=true;throw e;}};
 const all=(await bounded('v1/market/all',{isDetails:'true'})).filter(x=>valid(x.market)),qualityRecords=[];
 if(all.length===0||all.length>600||new Set(all.map(x=>x.market)).size!==all.length)throw Error('MARKETS_INVALID');
 for(let i=0;i<all.length;i+=45){const syms=all.slice(i,i+45).map(x=>x.market);let data,failed=null;try{data=await bounded('v1/ticker',{markets:syms.join(',')});}catch(e){if(halt)throw e;failed=String(e.message);}
 qualityRecords.push(...auditBatch(syms,data,Date.now(),failed));}
 const quality=summarizeDiscovery(qualityRecords,Date.now()),fresh=quality.fresh;const manual=(process.env.DARK_MANUAL_MARKETS||'').trim().toUpperCase().split(',').map(s=>s.trim()).filter(Boolean);if(!fresh.length&&!manual.length)throw Error('NO_FRESH_MARKET_TICKER');const selection=select(all,fresh,prior&&slot-prior.asOf<=4*3600000?prior:null,manual);
 const eligibleFresh=fresh.filter(x=>x.turnover>=3e8&&all.find(m=>m.market===x.symbol)?.market_warning==='NONE');
 const selectedSet=new Set(selection.map(x=>x.symbol));const symbols=selection.map(x=>x.symbol),flowSymbols=selection.filter(x=>x.symbol!=='KRW-BTC').slice(0,3).map(x=>x.symbol);const c=await collectCurrent(root,symbols,{api:bounded,flowSymbols,cap:266});if(c.source.analysisAsOf!==slot||halt)throw Error('SLOT_CHANGED_OR_LIMIT');
 await mkdir(out,{recursive:true});const tmp=join(out,'transient.json');const result=await run(root,c.source,c.archive,tmp,priorState&&slot-priorState.asOf<=4*3600000?priorState:null);
 const report=compact(result,c.source,selection,{universe:all.length,fresh:fresh.length,unverified:all.length-fresh.length,eligible:fresh.filter(x=>x.turnover>=3e8).length,selectionMode:manual.length?'USER_SELECTED':'BOUNDED_TICKER_PRESELECT',tickerOnly:true,allDetail:false,stage:'BROAD_60_ISOLATED',eligibleFreshNoWarning:eligibleFresh.length,eligibleFreshCovered:eligibleFresh.filter(x=>selectedSet.has(x.symbol)).length,eligibleFreshDeferred:eligibleFresh.filter(x=>!selectedSet.has(x.symbol)).length,qualityCounts:quality.counts,qualityPolicy:quality.policy},{calls,errors,detail:c.stats,flowRequested:flowSymbols},process.env.GITHUB_RUN_ID??'local',process.env.DARK_ENGINE_COMMIT??'local');
 report.quality=summarizeFrameQuality(report.rows);
 // Store only capped derived lifecycle/audit state; never raw candles, trades, quotes, positions or cache files.
 const t=result.tracking;t.branches=Object.fromEntries(Object.entries(t.branches).filter(([k,v])=>symbols.includes(k.split('|')[0])||slot-(v.lastGradeAt??0)<=4*3600000).slice(-360));
 delete t.marketState; t.marketState=null;
 const a=JSON.stringify(report),b=JSON.stringify(t);if(Buffer.byteLength(a)>750000||Buffer.byteLength(b)>240000)throw Error('COMPACT_FEED_CAP');await writeFile(join(out,'latest.json'),a);await writeFile(join(out,'state.json'),b);await rm(tmp,{force:true});
 console.log('DARK_USER_SCAN '+JSON.stringify({runId:report.runId,asOf:report.asOf,scope:report.scope,discovery:report.discovery,api:report.api,counts:report.counts,watch:report.watch,priorityCount:report.priority.length,dipSummary:report.dipSummary,bytes:[Buffer.byteLength(a),Buffer.byteLength(b)],rows:report.rows.map(x=>({symbol:x.symbol,name:x.name,dataStatus:x.dataStatus,quoteStatus:x.quoteStatus,flow:x.context.flow.status}))}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('DARK_USER_SCAN_FAILED '+String(e.message).slice(0,200));process.exitCode=1;});
