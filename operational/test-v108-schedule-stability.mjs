import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

// Run against the exact frozen engine checked out by the production workflow.
// No exchange calls, publication, credentials, or state modification.
const [workflow,engine]=process.argv.slice(2);
assert(workflow&&engine,'usage: node test-v108-schedule-stability.mjs WORKFLOW ENGINE_OPERATIONAL_DIR');
const y=readFileSync(workflow,'utf8');
const {recoveryPlan}=await import(pathToFileURL(resolve(engine,'daily-v108-recovery.mjs')).href);
const {Q,slotPlan}=await import(pathToFileURL(resolve(engine,'daily-v108-session.mjs')).href);
const expand=s=>s.split(',').flatMap(x=>{const a=x.split('-').map(Number);return a.length===1?a:Array.from({length:a[1]-a[0]+1},(_,i)=>a[0]+i);});
const cron=[...y.matchAll(/^    - cron: '([^']+)'/gm)].map(x=>x[1]);
const times=cron.flatMap(c=>{const [m,h,...rest]=c.split(' ');assert.deepEqual(rest,['*','*','*']);return expand(h).flatMap(hh=>expand(m).map(mm=>((hh+9)%24)*60+mm));});
assert.equal(times.length,132);assert.equal(new Set(times).size,132);
const expected=[405,...Array.from({length:65},(_,i)=>420+15*i)].flatMap(m=>[m+1,m+6]).sort((a,b)=>a-b);
assert.deepEqual(times.sort((a,b)=>a-b),expected);
assert(y.includes('group: dark-v108-daily-feed\n  cancel-in-progress: false'));
assert(y.includes('ref: 0ac20f766b22d0f8b6ead31859aa9445c39a99e3'));
assert(y.includes('set -euo pipefail'));
assert(y.includes('default: full_manual')&&y.includes('scheduled_recovery'));
const day='2026-12-24',t=m=>Date.parse(day+'T00:00:00+09:00')+m*60000;
let prior={day:'2026-12-23',asOf:t(0)-3600000,baselineAsOf:t(0)-9*3600000},cases=0;
for(let m=405;m<=1380;m+=15){
 const slot=t(m),kind=slotPlan(slot).mode,primary=recoveryPlan(slot+61000,prior);
 assert.equal(primary.action,'RUN');assert.equal(primary.kind,kind);cases++;
 const missed=recoveryPlan(slot+360000,prior);
 if(kind==='TRACK'){assert.equal(missed.action,'RUN');assert.equal(missed.kind,'TRACK');assert.equal(missed.slot,slot);}
 else {assert.equal(missed.action,'WAIT');const next=recoveryPlan(missed.waitUntil,prior);assert.equal(next.action,'RUN');assert.equal(next.kind,'FULL');assert.equal(next.slot,slot+Q);assert.equal(next.due,slot);assert.equal(next.catchUp,true);}
 cases++;
 prior={day,asOf:slot,baselineAsOf:kind==='FULL'?slot:prior.baselineAsOf};
 const duplicate=recoveryPlan(slot+360000,prior);assert.equal(duplicate.action,'SKIP');assert.equal(duplicate.reason,'ALREADY_PUBLISHED_SLOT');cases++;
}
assert.equal(cases,198);assert.equal(recoveryPlan(t(1395)+61000,prior).reason,'OUTSIDE_OPERATING_WINDOW');
const section=y.split('      - name: Summarize actual publication outcome\n')[1]?.split('      - name: Remove ephemeral data\n')[0];
assert(section);
const shell=section.split('        run: |\n')[1].split('\n').map(x=>x.startsWith('          ')?x.slice(10):x).join('\n');
for(const [label,scan,pub,snapshot,reason] of [
 ['PUBLISHED','success','success',true,'LATEST_FOCUS'],
 ['NO_NEW_RESULT','success','success',false,'ALREADY_PUBLISHED_SLOT'],
 ['FAILED_OR_NOT_RUN','success','failure',true,'LATEST_FOCUS'],
 ['FAILED_OR_NOT_RUN','failure','skipped',false,'RECOVER_MISSED_FULL'],
 ['FAILED_OR_NOT_RUN','skipped','skipped',false,'OUTSIDE_OPERATING_WINDOW']
]){
 const dir=mkdtempSync(join(tmpdir(),'dark-v108-summary-'));
 try{
  mkdirSync(join(dir,'out'));
  writeFileSync(join(dir,'dark-v108-scan.log'),'DARK_SCHEDULE_RECOVERY '+JSON.stringify({reason})+'\n');
  if(snapshot)writeFileSync(join(dir,'out','index.json'),JSON.stringify({asOf:1798071300000,finishedAt:1798071409969,scope:49,fullMarketCoverage:false}));
  const result=spawnSync('bash',['-e'],{input:shell,encoding:'utf8',cwd:dir,env:{...process.env,SCAN_OUTCOME:scan,PUBLISH_OUTCOME:pub,RUNNER_TEMP:dir,GITHUB_STEP_SUMMARY:join(dir,'summary.md'),GITHUB_RUN_ID:'synthetic-test'}});
  assert.equal(result.status,0,result.stderr);assert.equal(result.stdout.trim(),'DARK_PUBLICATION_OUTCOME '+label);
  const summary=readFileSync(join(dir,'summary.md'),'utf8');assert(summary.includes(label));assert.equal(summary.includes('Actual cutoff'),label==='PUBLISHED');
 }finally{rmSync(dir,{recursive:true,force:true});}
}
console.log('DARK_V108_SCHEDULE_STABILITY PASS: 66 primary + 66 backup triggers; 198 simulated timing cases; 5 publication outcome cases. No live API or publish.');