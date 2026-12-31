// Bounded derived cache only; not an archive, never touches original reports.
import {mkdir,lstat,readdir,readFile,writeFile,mkdtemp,rename,rm,statfs} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {createHash} from 'node:crypto';
const MiB=1048576,Q=900000,SCHEMA='dark-current-candle-proof-v1',TFS=['15m','30m','1h','4h'];
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const name=s=>{if(!/^KRW-[A-Z0-9]{1,32}$/.test(s))throw Error('CACHE_SYMBOL');return s+'.json';};
const dirOK=async p=>{const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink()||s.mode&0o077)throw Error('CACHE_DIRECTORY');};
function payload(p,sym,slot){
 if(p?.schema!==SCHEMA||p.market!==sym||!Number.isSafeInteger(p.asOf)||p.asOf%Q||p.asOf>=slot||!p.frames||typeof p.frames!=='object'||Array.isArray(p.frames))throw Error('CACHE_IDENTITY');
 for(const [key,f] of Object.entries(p.frames))if(!TFS.includes(f?.tf)||key!==sym+'|'+f.tf||f.market!==sym||f.asOf!==p.asOf||!Array.isArray(f.archive)||f.archive.length>200||hash(f.archive)!==f.hash||typeof f.sourceVerified!=='boolean')throw Error('CACHE_PROOF');
 return p;
}
async function read(dir,sym,slot){
 let st;const file=join(dir,name(sym));try{st=await lstat(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>512*1024)throw Error('CACHE_FILE');
 const o=JSON.parse(await readFile(file,'utf8'));if(o.sha256!==hash(o.payload))throw Error('CACHE_HASH');return payload(o.payload,sym,slot);
}
export async function openCache(base){
 await mkdir(base,{recursive:true,mode:0o700});await dirOK(base);const current=join(base,'current');await mkdir(current,{mode:0o700,recursive:true});await dirOK(current);
 async function stage(proof,symbols,guard=()=>true){
  if(proof?.schema!==SCHEMA||!Number.isSafeInteger(proof.asOf)||proof.asOf%Q||symbols.length>600||new Set(symbols).size!==symbols.length)throw Error('CACHE_SCOPE');
  const fs=await statfs(base);if(Number(fs.bavail)*Number(fs.bsize)<1024*MiB)throw Error('CACHE_FREE_SPACE');
  const d=await mkdtemp(join(base,'.stage-'));let bytes=0;
  try{
   for(const sym of symbols){if(!guard())throw Error('CACHE_TIME');const frames={};for(const tf of TFS){const k=sym+'|'+tf;if(proof.frames[k])frames[k]=proof.frames[k];}
    // Do not replace an earlier valid proof using failed/partial proof.
    if(Object.keys(frames).length!==4||Object.values(frames).some(f=>!f.sourceVerified))continue;
    const p=payload({schema:SCHEMA,market:sym,asOf:proof.asOf,frames},sym,proof.asOf+Q),s=JSON.stringify({payload:p,sha256:hash(p)});bytes+=Buffer.byteLength(s);
    if(bytes>128*MiB||Buffer.byteLength(s)>512*1024)throw Error('CACHE_STAGE_CAP');
    await writeFile(join(d,name(sym)),s,{flag:'wx',mode:0o600});
   }
   return {dir:d,asOf:proof.asOf,bytes};
  }catch(e){await rm(d,{recursive:true,force:true});throw e;}
 }
 async function commit(staged,verifiedAsOf){
  if(!staged||dirname(staged.dir)!==base||!/^\.stage-[A-Za-z0-9]+$/.test(basename(staged.dir))||verifiedAsOf!==staged.asOf)throw Error('CACHE_NOT_VERIFIED');
  await dirOK(staged.dir);const files=await readdir(staged.dir),existing=await readdir(current);
  if(new Set([...files,...existing]).size>600)throw Error('CACHE_MARKET_CAP');
  let total=0;
  for(const file of new Set([...files,...existing])){
   if(!/^KRW-[A-Z0-9]{1,32}\.json$/.test(file))throw Error('CACHE_ENTRY');
   const st=await lstat(join(files.includes(file)?staged.dir:current,file));if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>512*1024)throw Error('CACHE_FILE');total+=st.size;
  }
  if(total>128*MiB)throw Error('CACHE_TOTAL_CAP');
  for(const file of files){
   const sym=file.slice(0,-5),p=await read(staged.dir,sym,verifiedAsOf+Q),old=await read(current,sym,verifiedAsOf+Q);
   if(!p||p.asOf!==verifiedAsOf||old&&old.asOf>=p.asOf)throw Error('CACHE_COMMIT_CUTOFF');
  }
  // Each derived per-symbol shard is atomically replaced; mixed prior cutoffs
  // remain valid. No original reports or user files are deleted or changed.
  for(const file of files)await rename(join(staged.dir,file),join(current,file));
  await rm(staged.dir,{recursive:true,force:true});return {markets:files.length,bytes:total};
 }
 return {read:(sym,slot)=>read(current,sym,slot),stage,commit,discard:async s=>{if(s&&dirname(s.dir)===base&&/^\.stage-[A-Za-z0-9]+$/.test(basename(s.dir)))await rm(s.dir,{recursive:true,force:true});}};
}
