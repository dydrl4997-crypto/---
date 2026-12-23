import assert from 'node:assert/strict';
import {candidatePass} from './candidate-pass-v108.mjs';import {seedResearch} from './research-seed-v108.mjs';import {pack} from './daily-v108-session.mjs';import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
const t=Date.parse('2026-12-23T20:00:00+09:00'),source={analysisAsOf:t,finishedAt:t+61000},report=(grade=null)=>({asOf:t,scope:1,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,legacyScannerUsed:false,counts:{[grade??'UNRATED']:1},rows:[{symbol:'KRW-A',branches:{PULLBACK:{currentGrade:grade,currentValidGrade:grade,entryAllowed:false,corePass:false}}}]}),base={report:report()};let ran=0;
const opts={source,archive:{},base,root:'.',limit:6,api:async()=>{throw Error('test no API')},analyze:async()=>{ran++;return {report:report('BMINUS')}},now:()=>t+61000,enrich:async()=>({source:{...source,finishedAt:t+65000},info:{verified:1,quoteFresh:0}})};
const yes=await candidatePass(opts);assert(yes.report.applied);assert.equal(yes.report.comparison.changeCount,1);assert.equal(ran,1);
const no=await candidatePass({...opts,canProbe:()=>false});assert.equal(no.result,base);assert(!no.report.applied);
const fail=await candidatePass({...opts,analyze:async()=>{throw Error('optional');}});assert.equal(fail.result,base);assert.equal(fail.report.status,'OPTIONAL_ERROR_BASE_PRESERVED');
const unsafe=await candidatePass({...opts,analyze:async()=>({report:{...report(),entryAllowed:true}})});assert.equal(unsafe.result,base);
const unknown=await candidatePass({...opts,enrich:async()=>({source,info:{verified:0,quoteFresh:0}})});assert.equal(unknown.result,base);assert.equal(unknown.report.status,'NO_NEW_VERIFIED_EVIDENCE');
const root=await mkdtemp(join(tmpdir(),'seed-test-'));try{
 const dir=join(root,'daily-v108'),track=join(root,'daily-v108-track');await mkdir(join(dir,'pages'),{recursive:true});await mkdir(track);
 const b=pack({asOf:t,runId:'12345',scope:1,fullMarketCoverage:true,entryAllowed:false,alertsEnabled:false,ordersEnabled:false,legacyScannerUsed:false,rows:[{symbol:'KRW-A',dataStatus:'PARTIAL',marketWarning:'NONE',branches:['PULLBACK','REBOUND','MOMENTUM'].map(kind=>({kind,grade:null,validGrade:null,entryAllowed:false,profiles:{sensitive:{state:'DISCOVERED',signals:['signal']},balanced:{state:'NO_SETUP'}}}))}]});
 await writeFile(join(dir,'index.json'),JSON.stringify(b.index));for(const [n,s] of Object.entries(b.pages))await writeFile(join(dir,'pages',n),s);
 const prior={...b.session};delete prior.researchQueue;
 const q=await seedResearch(prior,track,t+900000);assert.equal(q.researchQueue.length,1);assert.equal(q.researchQueue[0].grade,null);assert(!q.researchQueue[0].entryAllowed);
 await writeFile(join(dir,'pages','001.json'),'bad');await assert.rejects(seedResearch(prior,track,t+900000));assert.equal((await seedResearch(prior,track,t+5*3600000)).researchQueue.length,0);
}finally{await rm(root,{recursive:true,force:true});}
console.log('DARK_CANDIDATE_PASS_TEST PASS (same snapshot, fail closed, budget, verified seed, tamper refusal)');
