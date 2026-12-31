import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {verify,verifiedRuns} from './web2.mjs';
const K=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'];
const grades=new Set(['A','B','BMINUS']);
const active=new Set(['DISCOVERED','PREPARING','WATCH_RISK','WATCH_RECLAIM','REVIEW_SHADOW']);
const add=(m,k)=>{m[k]=(m[k]??0)+1;};
const key=x=>typeof x==='string'&&x.length?x:'UNKNOWN';
export function auditRows(rows,index,priorRows=[]){
 if(!Array.isArray(rows)||rows.length!==index.scope||new Set(rows.map(r=>r.symbol)).size!==rows.length||index.entryAllowed!==false||index.ordersEnabled!==false||index.alertsEnabled!==false)throw Error('AUDIT_SCOPE_OR_SAFETY');
 const prior=new Map(priorRows.map(r=>[r.symbol,r]));
 const out={asOf:index.asOf,baselineAsOf:index.baselineAsOf,scope:rows.length,fullMarketCoverage:index.fullMarketCoverage,ordersEnabled:false,entryAllowed:false,quality:{},quote:{},selection:{},coinGrades:{},branchStatus:{},branchReasons:{},sensitiveOnlyByLegacyStrategy:{},sensitiveEvidenceUnavailableFor:['SURGE_PULLBACK','BREAKOUT'],rows:[]};
 for(const r of rows){
  const bs=r.approvedBranches,valid=Array.isArray(bs)&&bs.length===5&&new Set(bs.map(b=>b.kind)).size===5&&bs.every(b=>K.includes(b.kind)&&b.entryAllowed===false&&[null,'A','B','BMINUS'].includes(b.grade)&&b.grade===b.validGrade);
  const graded=valid?bs.filter(b=>grades.has(b.validGrade)):[];
  const g=valid?(['A','B','BMINUS'].find(x=>graded.some(b=>b.validGrade===x))??'UNGRADED'):'APPROVED_BRANCH_UNVERIFIED';
  add(out.coinGrades,g);add(out.quality,key(r.dataStatus));add(out.quote,key(r.quoteStatus));add(out.selection,key(r.reason));
  const sensitive=(r.branches??[]).filter(b=>!b.grade&&active.has(b.profiles?.sensitive?.state)&&!active.has(b.profiles?.balanced?.state)).map(b=>b.kind);
  for(const k of sensitive)add(out.sensitiveOnlyByLegacyStrategy,k);
  const reasons=valid?bs.filter(b=>!b.grade).map(b=>({kind:b.kind,status:key(b.status),reason:key(b.reason),coreQuality:key(b.coreQuality)})):[];
  for(const b of reasons){add(out.branchStatus,b.kind+'|'+b.status);add(out.branchReasons,b.kind+'|'+b.status+'|'+b.reason);}
  const p=prior.get(r.symbol);
  out.rows.push({symbol:r.symbol,selection:key(r.reason),quality:key(r.dataStatus),quote:key(r.quoteStatus),grade:g,priorGrades:p?.approvedBranches?.map(b=>({kind:b.kind,grade:b.validGrade}))??null,turnover24h:r.turnover24h??null,marketWarning:r.marketWarning??null,sensitiveOnlyLegacy:sensitive,strategies:reasons,frameEvidence:r.context?.decisionQuality?.frames??null});
 }
 out.ungroupedPriorSymbols=priorRows.filter(r=>!out.rows.some(s=>s.symbol===r.symbol)).map(r=>r.symbol);
 return out;
}
async function rowsOf(run){
 const {d,out}=await verify(run.out),rows=[];
 for(const p of d.pages){
  const b=await readFile(join(out,'pages',p.file));
  if(b.length!==p.bytes||createHash('sha256').update(b).digest('hex')!==p.sha256)throw Error('AUDIT_HASH');
  const x=JSON.parse(b);if(x.asOf!==d.asOf||x.runId!==d.runId||x.rows.length!==p.count)throw Error('AUDIT_PAGE');
  rows.push(...x.rows);
 }
 if(rows.length!==d.scope||new Set(rows.map(r=>r.symbol)).size!==d.scope)throw Error('AUDIT_SCOPE');
 return rows;
}
async function main(){
 const runs=await verifiedRuns('/root'),track=runs.find(r=>!r.d.fullMarketCoverage);
 if(!track)throw Error('NO_VERIFIED_TRACK');
 const full=runs.find(r=>r.d.fullMarketCoverage&&r.d.asOf===track.d.baselineAsOf&&r.d.day===track.d.day);
 if(!full)throw Error('NO_MATCHING_BASELINE');
 const data=auditRows(await rowsOf(track),track.d,await rowsOf(full));
 console.log(JSON.stringify(data,null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('DARK_TRACK_AUDIT_STOP '+e.message);process.exitCode=1;});
