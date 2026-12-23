// Design: KST 06:45 and 15:00 full cutoff; 15m active tracking otherwise.
// No production order/alerts, no scheduled trigger in this module.
import {createHash} from 'node:crypto';
export const Q=900000,MAX_MARKETS=600,MAX_TRACK=60,PAGE=20;
const valid=s=>typeof s==='string'&&/^KRW-[A-Z0-9]+$/.test(s);
const rank={A:3,B:2,BMINUS:1};
const researchActive=new Set(['DISCOVERED','PREPARING','WATCH_RISK','WATCH_RECLAIM','REVIEW_SHADOW']),RESEARCH_CAP=80,RECHECK_CAP=8;
export function slotPlan(t){if(!Number.isSafeInteger(t)||t%Q)throw Error('INVALID_SLOT');const d=new Date(t+9*3600000),m=d.getUTCHours()*60+d.getUTCMinutes(),day=d.toISOString().slice(0,10);return {day,mode:m===405||m===900?'FULL':m>=420&&m<=1380?'TRACK':'OFF',minute:m};}
export function marketUniverse(rows){if(!Array.isArray(rows))throw Error('INVALID_LIST');const all=rows.filter(x=>valid(x?.market));if(!all.length||all.length>MAX_MARKETS||new Set(all.map(x=>x.market)).size!==all.length||!all.some(x=>x.market==='KRW-BTC'))throw Error('INVALID_LIST');return [...all].sort((a,b)=>a.market==='KRW-BTC'?-1:b.market==='KRW-BTC'?1:a.market.localeCompare(b.market));}
export function trackPlan(all,previous,fresh,slot,cap=MAX_TRACK){
 if(!Number.isInteger(cap)||cap<1||cap>MAX_TRACK)throw Error('TRACK_CAP');
 if(!previous||previous.day!==slotPlan(slot).day||!Number.isSafeInteger(previous.baselineAsOf)||previous.baselineAsOf>=slot||!Number.isSafeInteger(previous.asOf)||previous.asOf>=slot)throw Error('NO_VERIFIED_DAILY_BASELINE');
 const known=new Map(all.map(x=>[x.market,x]));const by=new Map();const put=(symbol,kind,score)=>{if(symbol==='KRW-BTC'||!known.has(symbol)||known.get(symbol)?.market_warning!=='NONE')return;let old=by.get(symbol);if(!old||score>old.score)by.set(symbol,{symbol,reason:kind,score});};
 for(const c of previous.candidates??[]){if(rank[c.grade]&&Number.isSafeInteger(c.lastObservedAt)&&c.lastObservedAt<slot&&slot-c.lastObservedAt<=4*3600000)put(c.symbol,'PREVIOUS_WATCH_RECHECK',100+rank[c.grade]+(c.valid===true?10:0));}
 // Light discovery: re-screen fresh liquid markets, prioritizing large moves and rotating previously unscanned names. No grade is bestowed here.
 const seen=new Set((previous.candidates??[]).map(c=>c.symbol));
 const eligible=fresh.filter(x=>x.turnover>=3e8).sort((a,b)=>Number(seen.has(a.symbol))-Number(seen.has(b.symbol))||Math.abs(b.change)-Math.abs(a.change)||b.turnover-a.turnover||a.symbol.localeCompare(b.symbol));
 for(const c of eligible)put(c.symbol,'NEW_LIGHT_SCREEN',Math.min(99,Math.abs(c.change)*100));
 // Ungraded sensitive-only discoveries are eligible only when a new light quote
 // independently proves current liquidity. Reserve at most eight of the
 // existing slots, never displacing A/B/B- rechecks or increasing scan scope.
 const liquid=new Set(eligible.map(x=>x.symbol)),research=(previous.researchQueue??[]).filter(c=>Number.isSafeInteger(c.lastObservedAt)&&c.lastObservedAt<slot&&slot-c.lastObservedAt<=4*3600000&&liquid.has(c.symbol)&&!seen.has(c.symbol)&&known.get(c.symbol)?.market_warning==='NONE').slice(0,RECHECK_CAP);
 for(const [i,c] of research.entries())put(c.symbol,'SENSITIVE_RESEARCH_RECHECK',99.9-i*.01);
 const q=[...by.values()].sort((a,b)=>b.score-a.score||a.symbol.localeCompare(b.symbol));
 return {selection:[{symbol:'KRW-BTC',reason:'BTC_BENCHMARK'},...q.slice(0,cap-1).map(({symbol,reason})=>({symbol,reason}))],deferred:q.slice(cap-1).map(x=>x.symbol)};
}
export function buildCandidates(report,prior=null){
 const seen=new Set(report.rows.map(r=>r.symbol)),q=new Map();
 for(const r of report.rows){const valid=(r.approvedBranches??r.branches).filter(b=>rank[b.validGrade]&&b.grade===b.validGrade&&!['INVALIDATED','DATA_UNVERIFIED'].includes(b.status));const quality=r.context?.decisionQuality;
  const known=typeof r.turnover24h==='number'&&Number.isFinite(r.turnover24h),actual=known&&r.turnover24h>=3e8;
  const lower=!known&&r.marketWarning==='NONE'&&quality?.policy==='V108_RECENT_CORE_V1'&&quality.frames?.['15m']?.latestReal===true&&typeof quality.turnoverLowerBound==='number'&&Number.isFinite(quality.turnoverLowerBound)&&quality.turnoverLowerBound>=3e8;
  if(!valid.length||(!actual&&!lower))continue;valid.sort((a,b)=>rank[b.validGrade]-rank[a.validGrade]);
  q.set(r.symbol,{symbol:r.symbol,grade:valid[0].validGrade,valid:true,lastObservedAt:report.asOf,branches:valid.map(b=>b.kind),turnoverEvidence:actual?'VERIFIED_ROLLING':'CLOSED_24H_LOWER_BOUND',entryAllowed:false});}
 if(!report.fullMarketCoverage)for(const c of prior?.candidates??[])if(!seen.has(c.symbol)&&report.asOf-c.lastObservedAt<=4*3600000)q.set(c.symbol,{...c,valid:false,status:'NOT_RECHECKED'});
 return [...q.values()].sort((a,b)=>Number(b.valid)-Number(a.valid)||rank[b.grade]-rank[a.grade]||a.symbol.localeCompare(b.symbol));
}
export function buildResearchQueue(report,prior=null,candidates=[]){
 const seen=new Set(report.rows.map(r=>r.symbol)),graded=new Set(candidates.map(c=>c.symbol)),q=new Map();
 for(const r of report.rows){
  if(r.symbol==='KRW-BTC'||r.marketWarning!=='NONE'||!['OK','PARTIAL'].includes(r.dataStatus)||graded.has(r.symbol))continue;
  const bs=r.branches.filter(b=>!b.grade&&researchActive.has(b.profiles?.sensitive?.state)&&!researchActive.has(b.profiles?.balanced?.state));
  if(!bs.length)continue;
  const priority=(r.dataStatus==='OK'?40:0)+(r.quoteStatus==='FRESH'?20:0)+(r.turnover24h>=3e8?20:0)+Math.min(20,bs.reduce((n,b)=>n+(b.profiles?.sensitive?.signals?.length??0),0));
  q.set(r.symbol,{symbol:r.symbol,branches:bs.map(b=>b.kind),lastObservedAt:report.asOf,priority,grade:null,entryAllowed:false});
 }
 if(!report.fullMarketCoverage)for(const c of prior?.researchQueue??[])if(!seen.has(c.symbol)&&!graded.has(c.symbol)&&c.grade===null&&c.entryAllowed===false&&Number.isSafeInteger(c.lastObservedAt)&&report.asOf-c.lastObservedAt<=4*3600000)q.set(c.symbol,c);
 return [...q.values()].sort((a,b)=>b.priority-a.priority||b.lastObservedAt-a.lastObservedAt||a.symbol.localeCompare(b.symbol)).slice(0,RESEARCH_CAP);
}
const hash=x=>createHash('sha256').update(x).digest('hex');
export function pack(report,prior=null){
 if(report.entryAllowed!==false||report.ordersEnabled!==false||report.alertsEnabled!==false||report.legacyScannerUsed!==false||report.rows.length!==report.scope||new Set(report.rows.map(r=>r.symbol)).size!==report.scope||report.rows.some(r=>r.branches.length!==3||r.branches.some(b=>b.entryAllowed!==false)||r.approvedBranches&&(r.approvedBranches.length!==5||r.approvedBranches.some(b=>b.entryAllowed!==false))))throw Error('INVALID_REPORT');
 const {rows,...summary}=report,day=slotPlan(report.asOf).day,baselineAsOf=report.fullMarketCoverage?report.asOf:prior?.baselineAsOf;
 if(!Number.isSafeInteger(baselineAsOf))throw Error('NO_BASELINE');
 const candidates=buildCandidates(report,prior),researchQueue=buildResearchQueue(report,prior,candidates),pages={};const manifest=[];
 for(let i=0;i<rows.length;i+=PAGE){const n=String(i/PAGE+1).padStart(3,'0'),data=JSON.stringify({schema:'dark-v108-daily-page-v1',runId:report.runId,asOf:report.asOf,rows:rows.slice(i,i+PAGE)});if(Buffer.byteLength(data)>240000)throw Error('PAGE_SIZE_CAP');pages[n+'.json']=data;manifest.push({file:n+'.json',count:Math.min(PAGE,rows.length-i),sha256:hash(data),bytes:Buffer.byteLength(data)});}
 const index={...summary,watch:candidates.filter(c=>c.valid).slice(0,10).map(c=>({symbol:c.symbol,grade:c.grade,branches:c.branches,turnoverEvidence:c.turnoverEvidence,entryAllowed:false})),researchQueueCount:researchQueue.length,schema:'dark-v108-daily-index-v1',day,baselineAsOf,scope:report.scope,pages:manifest,candidates,rowsOmitted:true};
 if(Buffer.byteLength(JSON.stringify(index))>500000)throw Error('INDEX_SIZE_CAP');
 return {index,pages,session:{schema:'dark-v108-session-v1',day,asOf:report.asOf,baselineAsOf,candidates,researchQueue}};
}
