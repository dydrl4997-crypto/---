import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hash,SAFE} from './trade-flow-research.mjs';
import {auditPublished} from './flow-v108-baseline-audit.mjs';
const root=await mkdtemp(join(tmpdir(),'dark-flow-audit-')),asOf=Math.floor(Date.now()/900000)*900000-1800000,runId='local',day='test';
try{
 await mkdir(join(root,'pages'));
 const kinds=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'],rows=[{symbol:'KRW-AMP',branches:['PULLBACK','REBOUND','MOMENTUM'].map(kind=>({kind,entryAllowed:false})),approvedBranches:kinds.map((kind,i)=>({kind,grade:i===0?'BMINUS':null,validGrade:i===0?'BMINUS':null,entryAllowed:false}))}];
 const page=JSON.stringify({schema:'dark-v108-daily-page-v1',asOf,runId,rows});
 const index={schema:'dark-v108-daily-index-v1',engine:'V108-CURRENT-20261222',approvedPolicy:'V108_APPROVED_FIVE_20261223',legacyScannerUsed:false,...SAFE,scope:1,fullMarketCoverage:true,baselineAsOf:asOf,asOf,finishedAt:asOf,day,runId,discovery:{universe:1},pages:[{file:'001.json',count:1,bytes:Buffer.byteLength(page),sha256:hash(page)}]};
 await writeFile(join(root,'index.json'),JSON.stringify(index));await writeFile(join(root,'state.json'),JSON.stringify({asOf}));await writeFile(join(root,'session.json'),JSON.stringify({schema:'dark-v108-session-v1',asOf,baselineAsOf:asOf,day}));await writeFile(join(root,'pages/001.json'),page);
 const a=await auditPublished(root,'KRW-AMP');assert.equal(a.status,'FOUND');assert.equal(a.row.approvedBranches[0].grade,'BMINUS');assert.equal(a.fullSourceArchiveVerified,false);assert.equal(a.overlayStatus,'UNVERIFIED_FULL_SOURCE_REQUIRED');
 assert.equal((await auditPublished(root,'KRW-ZRX')).status,'NOT_IN_THIS_SCOPE');
 await writeFile(join(root,'pages/001.json'),page+' ');await assert.rejects(()=>auditPublished(root,'KRW-AMP'));
 console.log('DARK_PUBLISHED_BASELINE_AUDIT_MOCK_PASS; original grade, absent market, tamper, no invented raw proof');
}finally{await rm(root,{recursive:true,force:true});}
