// All source records are synthetic; never touches /root or live services.
import {mkdtemp,mkdir,writeFile,readFile,readdir,lstat,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {compressOne} from './compress.mjs';
import {verify} from './web2.mjs';
const base=await mkdtemp(join(tmpdir(),'dark-compress-fixture-'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const at=Math.floor(Date.now()/900000)*900000-1800000;
async function fixture(id,n,full=true){
 const name='dark-live-check.'+id,root=join(base,name),out=join(root,'out'),asOf=at+(full?0:900000),runId=id,day='synthetic',baselineAsOf=at,pages=[];
 await mkdir(join(out,'pages'),{recursive:true});
 const rows=Array.from({length:n},(_,i)=>({symbol:'KRW-TEST'+i,branches:[1,2,3].map(()=>({entryAllowed:false,reason:'synthetic repeated fixture'})),approvedBranches:[1,2,3,4,5].map(()=>({entryAllowed:false,grade:null,reason:'synthetic repeated fixture'}))}));
 for(let i=0;i<n;i+=20){const file=String(i/20+1).padStart(3,'0')+'.json',part=rows.slice(i,i+20),b=Buffer.from(JSON.stringify({schema:'dark-v108-daily-page-v1',asOf,runId,rows:part}));pages.push({file,count:part.length,bytes:b.length,sha256:hash(b)});await writeFile(join(out,'pages',file),b);}
 const index={schema:'dark-v108-daily-index-v1',engine:'V108-CURRENT-20261222',legacyScannerUsed:false,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,fullMarketCoverage:full,baselineAsOf,day,scope:n,discovery:{universe:full?n:492},asOf,finishedAt:asOf,runId,pages};
 await writeFile(join(out,'index.json'),JSON.stringify(index));await writeFile(join(out,'session.json'),JSON.stringify({schema:'dark-v108-session-v1',asOf,baselineAsOf,day}));await writeFile(join(out,'state.json'),JSON.stringify({asOf}));await writeFile(join(root,'extra.txt'),'original evidence\n'.repeat(1000));return {name,root,out};
}
const report=[];
const absent=async p=>assert.rejects(lstat(p),{code:'ENOENT'});
try{
 for(const [id,n,full] of [['full01',492,true],['trak01',60,false]]){
  const f=await fixture(id,n,full),original=await readFile(join(f.root,'extra.txt')),result=await compressOne(base,f.name);
  const archive=join(base,f.name+'.tar.gz');assert.equal(hash(await readFile(archive)),result.sha256);assert.equal(result.actualReclaimedBytes,0);assert(result.originalRetained&&result.potentialSavedBytes>0);assert.deepEqual(await readFile(join(f.root,'extra.txt')),original);
  const restored=await mkdtemp(join(base,'restore-independent-'));const r=spawnSync('tar',['-xzf',archive,'-C',restored]);assert.equal(r.status,0);assert.equal((await verify(join(restored,'out'))).d.scope,n);assert.deepEqual(await readFile(join(restored,'extra.txt')),original);await rm(restored,{recursive:true});
  await assert.rejects(compressOne(base,f.name),/ARCHIVE_ALREADY_EXISTS/);assert.equal(hash(await readFile(archive)),result.sha256);
  report.push({scope:n,originalBytes:result.originalBytes,archiveBytes:result.compressedBytes,potentialSavedBytes:result.potentialSavedBytes,actualReclaimedBytes:result.actualReclaimedBytes,elapsedMs:result.elapsedMs});
 }
 const bad=await fixture('bad001',60,false);await writeFile(join(bad.out,'pages/001.json'),'corrupt');await assert.rejects(compressOne(base,bad.name),/HASH/);await absent(join(base,bad.name+'.tar.gz'));
 const sy=await fixture('sym001',60,false);await symlink('extra.txt',join(sy.root,'link'));await assert.rejects(compressOne(base,sy.name),/UNSAFE_ENTRY/);await absent(join(base,sy.name+'.tar.gz'));
 const stop=await fixture('stp001',60,false);let calls=0;await assert.rejects(compressOne(base,stop.name,async()=>{if(++calls===3)throw Error('SIMULATED_SCAN_ACTIVE');}),/SIMULATED_SCAN_ACTIVE/);await absent(join(base,stop.name+'.tar.gz'));await verify(stop.out);
 const mut=await fixture('mut001',60,false);calls=0;await assert.rejects(compressOne(base,mut.name,async()=>{if(++calls===4)await writeFile(join(mut.root,'extra.txt'),'changed');}),/SOURCE_CHANGED/);await absent(join(base,mut.name+'.tar.gz'));await verify(mut.out);
 await assert.rejects(compressOne(base,'../escape'),/BAD_NAME/);
 assert(!(await readdir(base)).some(x=>x.startsWith('.compression-test-')));
 console.log(JSON.stringify({mode:'SYNTHETIC_ONLY',node:process.version,cases:['full-492','track-60','independent-restore','collision','corruption','symlink','guard-stop','source-change','bad-path','cleanup'],report},null,2));
 console.log('DARK_COMPRESS_FIXTURE_PASS');
}finally{await rm(base,{recursive:true,force:true});}
