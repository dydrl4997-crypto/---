import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,rename,lstat,statfs,readFile} from 'node:fs/promises';
import {dirname,join,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {verifiedRuns,verify} from './web2.mjs';
const here=dirname(fileURLToPath(import.meta.url)),Q=900000,MIN=60000,engine='/root/engine';
export function decision(now,prior){
 const slot=Math.floor(now/Q)*Q,d=new Date(slot+9*3600000),m=d.getUTCHours()*60+d.getUTCMinutes(),day=d.toISOString().slice(0,10);
 if(m<405)return {kind:'OFF',slot,day};
 if(now-slot>180000)return {kind:'SKIP_LATE',slot,day};
 if(prior&&prior.asOf>=slot)return {kind:'SKIP_DUPLICATE',slot,day};
 const due=slot-(m-(m>=900?900:m>=720?720:405))*MIN;
 const kind=prior?.day===day&&prior.baselineAsOf>=due?'TRACK':'FULL';
 return {kind,slot,day,due,recovery:kind==='FULL'&&slot!==due};
}
const log=(s,x={})=>console.log('DARK_LIVE_'+s+' '+JSON.stringify(x));
const active=u=>spawnSync('systemctl',['is-active','--quiet',u+'.service']).status===0;
export function archiveCandidates(runs){
 // Keep two latest full baselines and two latest tracks per retained baseline.
 // Older verified files move intact; failed/unverified artifacts are untouched.
 const full=runs.filter(r=>r.d.fullMarketCoverage),keep=new Set(full.slice(0,2).map(r=>r.out));
 for(const f of full.slice(0,2))for(const t of runs.filter(r=>!r.d.fullMarketCoverage&&r.d.baselineAsOf===f.d.asOf&&r.d.day===f.d.day).slice(0,2))keep.add(t.out);
 return runs.filter(r=>!keep.has(r.out));
}
async function archive(root,runs){
 const dest=join(root,'dark-run-archive');await mkdir(dest,{recursive:true,mode:0o700});const ds=await lstat(dest);if(!ds.isDirectory()||ds.isSymbolicLink())throw Error('ARCHIVE_PATH');
 for(const r of archiveCandidates(runs)){
  const src=dirname(r.out),name=basename(src);if(dirname(src)!==root||!/^dark-live-check\.[a-zA-Z0-9]{6}$/.test(name))throw Error('ARCHIVE_SOURCE');
  const to=join(dest,name);try{await lstat(to);throw Error('ARCHIVE_COLLISION');}catch(e){if(e.code!=='ENOENT')throw e;}
  await verify(r.out);await rename(src,to);log('ARCHIVED',{name,asOf:r.d.asOf});
 }
}
async function main(){
 const root='/root',now=Date.now(),fs=await statfs(root),free=Number(fs.bavail)*Number(fs.bsize),mi=await readFile('/proc/meminfo','utf8'),mem=Number(mi.match(/^MemAvailable:\s+(\d+)/m)?.[1]??0),swap=Number(mi.match(/^SwapTotal:\s+(\d+)/m)?.[1]??0);
 log('RESOURCES',{freeMiB:Math.floor(free/1048576),memAvailableMiB:Math.floor(mem/1024),swapTotalMiB:Math.floor(swap/1024)});
 if(free<768*1048576||swap<1536*1024||mem<100*1024)throw Error('RESOURCE_GUARD');
 for(const u of ['dark-test','dark-test2','dark-test3','dark-live-check','dark-live-check-speed','dark-repeat-check'])if(active(u))throw Error('OTHER_SCAN_ACTIVE');
 const runs=await verifiedRuns(root),prior=runs[0],p=decision(Date.now(),prior?.d);
 if(!['FULL','TRACK'].includes(p.kind)){log('SKIP',p);return;}
 if(!prior)throw Error('NO_VERIFIED_PRIOR');
 const out=await mkdtemp(join(root,'dark-live-check.'));log('START',{...p,prior:prior.d.asOf});
 const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[join(here,'speed-live.mjs'),join(engine,'dark-r14/scanner'),join(out,'out'),prior.out,p.kind==='FULL'?'SCHEDULED_FULL':'SCHEDULED_TRACK'],{cwd:engine,stdio:'inherit'});child.once('error',reject);child.once('exit',resolve);});
 if(code!==0)throw Error('SCAN_EXIT_'+code);
 const result=await verify(join(out,'out'));if(result.d.asOf!==p.slot||result.d.fullMarketCoverage!==(p.kind==='FULL'))throw Error('WRONG_SLOT_OR_SCOPE');
 log('VERIFIED',{asOf:result.d.asOf,scope:result.d.scope,full:result.d.fullMarketCoverage,quality:result.d.quality?.counts??null,discovery:result.d.discovery?.qualityCounts??null});
 try{await archive(root,await verifiedRuns(root));}catch(e){log('ARCHIVE_WARNING',{error:e.message});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{log('FAILED',{error:e.message});process.exitCode=1;});
