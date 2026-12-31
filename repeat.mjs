import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifiedRuns,verify} from './web2.mjs';
const here=dirname(fileURLToPath(import.meta.url)),engine='/root/engine',Q=900000;
const slot=Math.floor(Date.now()/Q)*Q;
const allowed=['2026-12-31T14:30:00+09:00','2026-12-31T14:45:00+09:00','2026-12-31T15:00:00+09:00'].map(Date.parse);
async function main(){
 if(!allowed.includes(slot)||Date.now()-slot>180000)throw Error('OUTSIDE_TRIAL_SLOT');
 for(const u of ['dark-test','dark-test2','dark-test3','dark-live-check','dark-live-check-speed'])if(spawnSync('systemctl',['is-active','--quiet',u+'.service']).status===0)throw Error('OTHER_SCAN_ACTIVE');
 const runs=await verifiedRuns();if(runs.some(r=>r.d.asOf>=slot))throw Error('DUPLICATE_SLOT');
 const prior=runs[0];if(!prior)throw Error('NO_VERIFIED_PRIOR');
 const run=await mkdtemp('/root/dark-live-check.');
 console.log('DARK_REPEAT_START '+JSON.stringify({slot,prior:prior.d.asOf,mode:slot===allowed[2]?'FULL':'TRACK'}));
 const status=await new Promise((resolve,reject)=>{const p=spawn(process.execPath,[join(here,'speed.mjs'),join(engine,'dark-r14/scanner'),join(run,'out'),prior.out,'SCHEDULED'],{cwd:engine,stdio:'inherit'});p.once('error',reject);p.once('exit',(code)=>resolve(code));});
 if(status!==0)throw Error('SCAN_EXIT_'+status);
 const result=await verify(join(run,'out'));if(result.d.asOf!==slot||result.d.fullMarketCoverage!==(slot===allowed[2]))throw Error('WRONG_SLOT_OR_SCOPE');
 console.log('DARK_REPEAT_VERIFIED '+JSON.stringify({asOf:result.d.asOf,scope:result.d.scope,full:result.d.fullMarketCoverage}));
}
main().catch(e=>{console.error('DARK_REPEAT_FAILED '+e.message);process.exitCode=1;});
