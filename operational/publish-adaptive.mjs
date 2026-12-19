import {readFile,writeFile,rename} from 'node:fs/promises';import {resolve} from 'node:path';
const [reports,web]=process.argv.slice(2),read=f=>readFile(f,'utf8').then(JSON.parse);
const path=resolve(web,'latest.json'),r=await read(path),a=await read(resolve(reports,'adaptive-research.json')),s=await read(resolve(reports,'tracking-state.json'));
const safe=x=>['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'].every(k=>x?.[k]===false);
if(!r.p1||r.p1.asOf!==r.asOf||a.schema!=='dark-adaptive-research-v1'||a.mode!=='RESEARCH_ONLY'||!safe(a)||a.asOf!==r.asOf||a.scope!==r.detailScope||a.scope!==r.rows.length||Object.keys(a.rows).length!==a.scope||s.p1?.adaptive?.asOf!==a.asOf||a.positionInputStatus!=='NO_POSITION_INPUT'||a.performanceVerified!==false)throw Error('ADAPTIVE_SCOPE');
const original=JSON.stringify(r.rows.map(x=>[x.symbol,x.branches.map(b=>[b.grade,b.score,b.entryAllowed,b.research])])),p1=JSON.stringify(r.p1);
for(const x of r.rows){
 const y=a.rows[x.symbol];if(!y||y.route.asOf!==r.asOf||y.positionAction!=='NO_POSITION_INPUT')throw Error('ADAPTIVE_ROW');
 for(const v of Object.values(y.qualified)) {
  const b=x.branches.find(b=>b.kind===v.branch);
  if(!b||b.grade!==v.grade||b.score!==v.score||b.entryAllowed!==false||v.planRecheckRequired!==true)throw Error('ADAPTIVE_BASELINE_MISMATCH');
 }
 const d=y.route;
 x.adaptive={status:d.status,first:d.first,current:d.current,activeRoute:d.activeRoute,lastConfirmed:d.lastConfirmed,previous:d.previous,transitionConfirmed:d.transitionConfirmed,exitStyle:y.exitStyle,positionAction:y.positionAction};
 if(d.candidates.length||y.observed.length)Object.assign(x.adaptive,{candidates:d.candidates,observed:y.observed,qualified:y.qualified,opposition:y.opposition,context:y.context,comparison:y.comparison});
 if(y.checkpoint0015)x.adaptive.checkpoint0015=y.checkpoint0015;
}
if(original!==JSON.stringify(r.rows.map(x=>[x.symbol,x.branches.map(b=>[b.grade,b.score,b.entryAllowed,b.research])]))||p1!==JSON.stringify(r.p1))throw Error('BASELINE_ALTERED');
r.adaptive={schema:a.schema,asOf:a.asOf,scope:a.scope,mode:a.mode,counts:a.counts,cohorts:a.cohorts,switches:a.switches,positionInputStatus:a.positionInputStatus,performanceVerified:false,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
const bytes=Buffer.from(JSON.stringify(r));if(bytes.length>1450000)throw Error('ADAPTIVE_PUBLICATION_SIZE');
await writeFile(path+'.adaptive.tmp',bytes);await rename(path+'.adaptive.tmp',path);
console.log('DARK_ADAPTIVE_PUBLICATION '+JSON.stringify({bytes:bytes.length,scope:a.scope,counts:a.counts}));
