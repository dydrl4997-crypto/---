import {mkdtemp,writeFile,readFile,rm,mkdir} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'dark-adaptive-test-'));const reports=join(dir,'reports'),web=join(dir,'web'),source=join(dir,'source');
try{
 for(const p of [reports,web,source])await mkdir(p);
 const t=900000,flags={ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false},sym='KRW-X';
 const base={asOf:t,detailScope:1,p1:{asOf:t},rows:[{symbol:sym,branches:[{kind:'REBOUND',grade:'BPLUS',score:79,entryAllowed:false,research:{phase:'BALANCED_OBSERVED'}}]}]};
 const a={schema:'dark-adaptive-research-v1',asOf:t,scope:1,mode:'RESEARCH_ONLY',counts:{FIRST:1},cohorts:{},switches:[],positionInputStatus:'NO_POSITION_INPUT',performanceVerified:false,...flags,rows:{[sym]:{route:{asOf:t,status:'FIRST',current:'REBOUND',candidates:['REBOUND']},positionAction:'NO_POSITION_INPUT',qualified:{REBOUND:{branch:'REBOUND',grade:'BPLUS',score:79,planRecheckRequired:true}},exitStyle:'FIRST_RESISTANCE_TIME_REVIEW'}}};
 const state={p1:{asOf:t,adaptive:{asOf:t}}};
 const f=join(web,'latest.json'),ap=join(reports,'adaptive-research.json'),st=join(reports,'tracking-state.json');const w=(p,x)=>writeFile(p,JSON.stringify(x));
 await w(f,base);await w(ap,a);await w(st,state);
 const pub=()=>spawnSync(process.execPath,[fileURLToPath(new URL('./publish-adaptive.mjs',import.meta.url)),reports,web],{encoding:'utf8'});
 let x=pub();assert.equal(x.status,0,x.stderr);const latest=JSON.parse(await readFile(f,'utf8'));assert.deepEqual(latest.rows[0].branches,base.rows[0].branches);assert.deepEqual(latest.p1,base.p1);assert.equal(latest.adaptive.scope,1);
 await w(f,base);a.rows[sym].qualified.REBOUND.grade='A';await w(ap,a);x=pub();assert.notEqual(x.status,0);assert.deepEqual(JSON.parse(await readFile(f,'utf8')),base);
 const old={p1:{asOf:0,adaptive:{asOf:0,symbols:{x:{current:'PULLBACK'}}}}};await w(join(source,'previous-tracking.json'),old);
 const y=spawnSync('python3',[fileURLToPath(new URL('./restore-adaptive-on-failure.py',import.meta.url)),source,reports],{encoding:'utf8'});assert.equal(y.status,0,y.stderr);assert.deepEqual(JSON.parse(await readFile(st,'utf8')),{p1:{asOf:t,adaptive:old.p1.adaptive}});console.log('PASS: adaptive publication scope, original-grade tamper rejection, and independent prior-state fallback');
}finally{await rm(dir,{recursive:true,force:true})}
