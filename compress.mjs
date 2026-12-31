import {mkdtemp,mkdir,lstat,readdir,readFile,writeFile,rm,link,statfs} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {verify} from './web2.mjs';
const MiB=1048576,pattern=/^dark-live-check\.[a-zA-Z0-9]{6}$/;
const digest=async file=>{const h=createHash('sha256');for await(const c of createReadStream(file))h.update(c);return h.digest('hex');};
async function manifest(root){
 const files=[];let bytes=0;
 async function walk(dir,rel=''){
  for(const n of (await readdir(dir)).sort()){
   const p=join(dir,n),name=rel?rel+'/'+n:n,s=await lstat(p);
   if(s.isDirectory()){files.push([name,'dir',s.mode&0o777]);await walk(p,name);}
   else if(s.isFile()&&s.nlink===1){bytes+=s.size;if(bytes>128*MiB)throw Error('SAMPLE_TOO_LARGE');files.push([name,'file',s.mode&0o777,s.size,await digest(p)]);}
   else throw Error('UNSAFE_ENTRY');
   if(files.length>2000)throw Error('SAMPLE_TOO_MANY_ENTRIES');
  }
 }
 await walk(root);return {files,bytes};
}
const tar=args=>{const r=spawnSync('tar',args,{timeout:45000,encoding:'utf8',maxBuffer:MiB});if(r.status!==0)throw Error('TAR_FAILED '+(r.error?.message??r.stderr));};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function compressOne(base, name, guard=async()=>{}){
 if(!pattern.test(name))throw Error('BAD_NAME');
 const bs=await lstat(base),src=join(base,name),ss=await lstat(src);
 if(!bs.isDirectory()||bs.isSymbolicLink()||!ss.isDirectory()||ss.isSymbolicLink())throw Error('BAD_ARCHIVE_PATH');
 const final=join(base,name+'.tar.gz');
 try{await lstat(final);throw Error('ARCHIVE_ALREADY_EXISTS');}catch(e){if(e.code!=='ENOENT')throw e;}
 await guard();const start=Date.now();
 const before=await manifest(src);await verify(join(src,'out'));
 const fs=await statfs(base);
 if(Number(fs.bavail)*Number(fs.bsize)<768*MiB+3*before.bytes+16*MiB)throw Error('FREE_SPACE_GUARD');
 const stage=await mkdtemp(join(base,'.compression-test-'));
 try{
  const packed=join(stage,'test.tar.gz'),restore=join(stage,'restore');await mkdir(restore,{mode:0o700});
  await guard();tar(['-czf',packed,'-C',src,'.']);
  await guard();tar(['-xzf',packed,'-C',restore,'--no-same-owner','--same-permissions']);
  const after=await manifest(restore);
  if(!same(before,after))throw Error('RESTORE_MISMATCH');
  const verified=await verify(join(restore,'out'));
  const compressed=(await lstat(packed)).size;
  if(compressed>=before.bytes)throw Error('NO_COMPRESSION_GAIN');
  await guard();
  const hash=await digest(packed);
  if(!same(before,await manifest(src)))throw Error('SOURCE_CHANGED');
  // No replacement, deletion, or mutation of the original.
  await link(packed,final);
  return {name,asOf:verified.d.asOf,originalBytes:before.bytes,compressedBytes:compressed,potentialSavedBytes:before.bytes-compressed,actualReclaimedBytes:0,additionalArchiveBytes:compressed,sha256:hash,elapsedMs:Date.now()-start,originalRetained:true};
 }finally{await rm(stage,{recursive:true,force:true});}
}
async function productionGuard(){
 const now=Date.now(),rem=900000-now%900000;
 if(rem<300000)throw Error('NEXT_SCAN_TOO_CLOSE');
 for(const u of ['dark-live-scan','dark-repeat-check','dark-live-check','dark-live-check-speed','dark-test','dark-test2','dark-test3']){
  const r=spawnSync('systemctl',['is-active','--quiet',u+'.service']);
  if(r.error||![0,3,4].includes(r.status))throw Error('SERVICE_STATUS_UNKNOWN');
  if(r.status===0)throw Error('SCAN_ACTIVE');
 }
 const m=await readFile('/proc/meminfo','utf8');
 if(Number(m.match(/^MemAvailable:\s+(\d+)/m)?.[1]??0)<100*1024)throw Error('MEMORY_GUARD');
}
async function main(){
 const base='/root/dark-run-archive';await productionGuard();
 let entries;try{entries=await readdir(base,{withFileTypes:true});}catch(e){if(e.code==='ENOENT'){console.log('DARK_COMPRESS_NO_ARCHIVE');return;}throw e;}
 const names=entries.filter(x=>x.isDirectory()&&pattern.test(x.name)).map(x=>x.name).sort();
 for(const name of names){
  if(entries.some(x=>x.name===name+'.tar.gz'))continue;
  try{await verify(join(base,name,'out'));}catch{continue;}
  const r=await compressOne(base,name,productionGuard);console.log('DARK_COMPRESS_RESTORE_PASS '+JSON.stringify(r));return;
 }
 console.log('DARK_COMPRESS_NO_ELIGIBLE_ARCHIVE');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.log('DARK_COMPRESS_STOP '+e.message);process.exitCode=1;});
