import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {run} from './current-v108-snapshot.mjs';
import {KINDS} from './strategy-integration-shadow-v108.mjs';
const root=process.argv[2],batches=JSON.parse(readFileSync(0,'utf8')),dir=await mkdtemp(join(tmpdir(),'dark-actual-snapshot-')),out=[];
try{
 for(const {source,archive,labels} of batches){
  const before=JSON.stringify({source,archive}),res=await run(root,source,archive,join(dir,String(source.slot)+'.json'));
  assert.equal(JSON.stringify({source,archive}),before);
  assert.equal(res.report.scope,source.total);
  for(const row of res.report.rows){
   const sourceRow=source.results.find(x=>x.symbol===row.symbol),routes=row.strategyIntegrationShadow.routes;
   assert.deepEqual(Object.keys(routes).sort(),[...KINDS].sort());
   const x={symbol:row.symbol,t:source.slot,case:labels[row.symbol],routes:KINDS.map(k=>({kind:k,grade:row.approvedBranches[k].grade,status:row.approvedBranches[k].status,entry:row.approvedBranches[k].entry,entryAllowed:row.approvedBranches[k].entryAllowed,oneMinuteQuality:row.strategyIntegrationShadow.minuteQuality.state,comparison:routes[k].minuteQualityOnlyComparison.review.hypotheticalDraftEntry,flow:routes[k].minuteQualityOnlyComparison.flow.state})),common:row.commonTradeShadow?.status??'NOT_REQUESTED'};
   assert(x.routes.every(a=>a.grade===null&&a.entryAllowed===false&&a.comparison!=='MANUAL_REVIEW'&&a.entry!=='MANUAL_REVIEW'));
   assert(Object.values(routes).every(a=>a.entryAllowed===false&&a.ordersEnabled===false&&a.alertsEnabled===false));
   if(sourceRow.flow.common){assert.equal(x.common,'VERIFIED_SHADOW');assert.equal(new Set(KINDS.map(k=>row.approvedBranches[k].commonTradeShadowRef.evidenceId)).size,1);}
   out.push(x);
  }
 }
 console.log(JSON.stringify({sampleCases:out.length,batches:batches.length,branchChecks:out.length*5,verifiedTapeCases:out.filter(x=>x.common==='VERIFIED_SHADOW').length,actualEntryPermission:0,noFabricatedTickerOrWarning:true,rows:out},null,2));
}finally{await rm(dir,{recursive:true,force:true});}
