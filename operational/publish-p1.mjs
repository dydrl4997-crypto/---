// Augment compact live report, never alter baseline strategy grades/entries.
import {readFile,writeFile,rename} from 'node:fs/promises';import {resolve} from 'node:path';
const [reports,web]=process.argv.slice(2);const read=f=>readFile(f,'utf8').then(JSON.parse);
const path=resolve(web,'latest.json'),r=await read(path),p=await read(resolve(reports,'p1-strategy-research.json'));
if(p.schema!=='dark-p1-research-v1'||p.mode!=='RESEARCH_ONLY'||p.asOf!==r.asOf||p.scope!==r.detailScope||['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'].some(k=>p[k]!==false)||Object.keys(p.rows).length!==r.rows.length)throw Error('P1_PUBLICATION_SCOPE');
const f=p.fiveMinute;if(!f||f.primaryAsOf!==r.asOf||f.results.length!==f.selected||f.selected>10||['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'].some(k=>f[k]!==false)||f.results.some(x=>['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'].some(k=>x[k]!==false)))throw Error('P1_OBSERVATION_SCOPE');
const watchBy=new Map(p.watchCandidates.map(x=>[x.symbol,x]));const observed=new Map(f.results.map(x=>[x.symbol,x]));const initial=r.rows.map(x=>x.branches.map(b=>[b.grade,b.score,b.entryAllowed]));
for(const x of r.rows){
 const a=p.rows[x.symbol];if(!a)throw Error('P1_MISSING_ROW');
 for(const b of x.branches){const q=a.branches[b.kind];if(!q||q.entryAllowed!==false||q.currentGrade!==null&&q.currentGrade!==b.grade)throw Error('P1_GRADE_OVERRIDE');
  b.research={phase:q.phase,sensitive:q.sensitive,balanced:q.balanced,firstGrade:q.firstGrade,currentGrade:q.currentGrade,lastConfirmedGrade:q.lastConfirmedGrade,transition:q.transition};
  if(q.phase==='BALANCED_OBSERVED'||q.phase==='SENSITIVE_ONLY')Object.assign(b.research,{signals:q.balancedSignals.length?q.balancedSignals:q.sensitiveSignals,riskVeto:q.riskVeto,families:q.families,plan:q.plan});
 }
 if(x.dataStatus!=='INVALID'){x.special=a.special;const c=a.context; if(c.structureStatus==='RESEARCH_GEOMETRY')x.structure={support:c.support?.level??null,resistance:c.resistance?.level??null,retest:c.retest,reclaim:c.reclaim,supportLoss:c.supportLoss,breakout:c.breakout,wave1h:c.wave1h,wave4h:c.wave4h};}
 if(watchBy.has(x.symbol)){x.watch={grade:watchBy.get(x.symbol).grade,strategies:watchBy.get(x.symbol).strategies,selected:observed.has(x.symbol),fiveMinute:observed.get(x.symbol)??null};}
 if(a.primary.candidates.length)x.primary=a.primary;
}
if(JSON.stringify(initial)!==JSON.stringify(r.rows.map(x=>x.branches.map(b=>[b.grade,b.score,b.entryAllowed]))))throw Error('ORIGINAL_STRATEGY_CHANGED');
r.p1={schema:p.schema,asOf:p.asOf,scope:p.scope,mode:p.mode,counts:p.counts,watchCandidates:p.watchCandidates.length,watchSelected:p.watchSelected.length,promotions:p.promotions,statusChanges:p.statusChanges,checkpoint0015:p.checkpoint0015,externalSkills:p.externalSkills,fullStrategySwitchVerified:false,fiveMinuteEnd:f.end,fiveMinuteStatuses:f.results.reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{}),fiveMinuteScope:f.scope,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
const bytes=Buffer.from(JSON.stringify(r));if(bytes.length>1450000)throw Error('P1_REPORT_SIZE');
await writeFile(path+'.p1.tmp',bytes);await rename(path+'.p1.tmp',path);console.log('DARK_P1_PUBLICATION '+JSON.stringify({bytes:bytes.length,scope:p.scope,watch:p.watchCandidates.length,selected:p.watchSelected.length}));
