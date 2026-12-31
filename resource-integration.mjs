// V108 resource integration. Frozen engine files are never modified.
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {makeShadow} from './dedup-shadow.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const frozen={
 'current-v108-snapshot.mjs':'fe87713af13701ab81d4376b6df49b01e1ad1fc8481fd38f02723454b28c5587',
 'current-v108-collect-daily.mjs':'9447845485b8ad5ebdc7c030e5c73c23bb4947f20cd4139c5591234be9fe4630',
 'incremental-candles-v2.mjs':'114a866a109d6ca457e43c8e62e5516ec013516807e8b91bc7e69bb9018d6b07',
 'gap-audit-v108.mjs':'da07a086e54bfd1b8e6939003577094cd91f67e9be65ad08978ddadeba1961de',
 'core-quality-v108.mjs':'4d2a06179130494293a724f5546d944aaa8f0b79d55a2d4f3663c1cfea1dbede',
};
function once(s,a,b){if(s.split(a).length!==2)throw Error('FROZEN_PATCH_ANCHOR '+a);return s.replace(a,b);}
const url=p=>pathToFileURL(p).href;
const load=p=>import(url(p));
export async function resourceAdapter(root,op,{dedup=true,partition=true,incremental=false}={}){
 op=resolve(op);root=resolve(root);
 const work=await mkdtemp(join(tmpdir(),'dark-resource-adapter-'));let shadow=null;
 const cleanup=async()=>{if(shadow)await shadow.cleanup();await rm(work,{recursive:true,force:true});};
 try{
  for(const [f,h] of Object.entries(frozen))if(hash(await readFile(join(op,f)))!==h)throw Error('FROZEN_SOURCE_MISMATCH '+f);
  const baseline=await load(join(op,'current-v108-snapshot.mjs'));
  const baselineCollector=await load(join(op,'current-v108-collect-daily.mjs'));
  let s=await readFile(join(op,'current-v108-snapshot.mjs'),'utf8');
  // Keep original prepare/global reducer/five approved grades/position review. Only input representation changes.
  for(const f of ['approved-grades-v108.mjs','core-quality-v108.mjs'])s=once(s,"'./"+f+"'",JSON.stringify(url(join(op,f))));
  s=once(s,"const here=dirname(fileURLToPath(import.meta.url)), Q", "const here="+JSON.stringify(op)+", Q");
  s=once(s,'export async function prepare(root,source,archive,prior=null,extra=null){','export async function prepare(root,source,archive,prior=null,extra=null,profileAdapter=null){');
  s=once(s,"branches[k]=Object.fromEntries(['sensitive','balanced','conservative'].map(p=>[p,fn(input,sets,t,p)]));","branches[k]=profileAdapter?profileAdapter(k,input,sets,t):Object.fromEntries(['sensitive','balanced','conservative'].map(p=>[p,fn(input,sets,t,p)]));");
  s=once(s,'positions=null){\n const batch=await prepare(root,source,archive,prior,extra)','positions=null,profileAdapter=null,usePartition=true){\n const batch=await prepare(root,source,archive,prior,extra,profileAdapter)');
  s="import {spool} from "+JSON.stringify(url(join(here,'partition-spool.mjs')))+";\n"+s;
  s=once(s,"await writeFile(inPath,JSON.stringify(batch));if(prior)","if(usePartition)await spool(batch,inPath);else await writeFile(inPath,JSON.stringify(batch));if(prior)");
  s=once(s,"[join(here,'current-v108-research.py'),root,inPath,outPath,...(prior?['--previous',priorPath]:[])]","(usePartition?["+JSON.stringify(join(here,'partition-shadow.py'))+",join(here,'current-v108-research.py'),root,inPath,outPath,'--mode','stream',...(prior?['--previous',priorPath]:[])]:[join(here,'current-v108-research.py'),root,inPath,outPath,...(prior?['--previous',priorPath]:[])])");
  const tail=s.indexOf('if(process.argv[1]&&import.meta.url===');if(tail<0)throw Error('SNAPSHOT_CLI_ANCHOR');s=s.slice(0,tail);
  await writeFile(join(work,'snapshot.mjs'),s);const opt=await load(join(work,'snapshot.mjs'));
  // Cold-window parity: an earlier test with a short response exposed 199/200
  // divergence in original incremental merge. Keep conflict checks but never
  // silently extend an incomplete fresh window with older cached bars.
  let inc=await readFile(join(op,'incremental-candles-v2.mjs'),'utf8');
  inc=once(inc,"const archive=mergeChecked(old,fresh,u,slot);\n   return state(archive,'FULL'","const archive=mergeChecked([],fresh,u,slot);\n   return state(archive,'FULL'");
  inc=once(inc,"const valid=previous.sourceVerified===true&&","const valid=contiguous(old,u,observedEnd,WINDOW)&&previous.sourceVerified===true&&");
  inc=once(inc,"return state(archive,'INCREMENTAL',true,previous.lastFullAt,complete?'VERIFIED_OVERLAP_GAPS_PRESERVED':'LATEST_OR_NEW_GAP_REPAIR_REQUIRED');","if(complete&&contiguous(tail,u,end,WINDOW))return state(archive,'INCREMENTAL',true,previous.lastFullAt,'VERIFIED_OVERLAP_GAPS_PRESERVED');\n       return full('STRICT_COLD_PARITY_REQUIRED');");
  await writeFile(join(work,'incremental.mjs'),inc);
  let c=await readFile(join(op,'current-v108-collect-daily.mjs'),'utf8');
  c=once(c,"import {run} from './current-v108-snapshot.mjs';",'');
  c=once(c,"'./gap-audit-v108.mjs'",JSON.stringify(url(join(op,'gap-audit-v108.mjs'))));
  c=once(c,"'./incremental-candles-v2.mjs'",JSON.stringify(url(join(work,'incremental.mjs'))));
  const ct=c.indexOf('if(process.argv[1]&&import.meta.url===');if(ct<0)throw Error('COLLECTOR_CLI_ANCHOR');c=c.slice(0,ct);
  c=once(c,'previous=null,flowSymbols=[]','previous=null,previousForMarket=null,flowSymbols=[]');
  c=once(c,'if(previous&&(previous.schema!==SCHEMA','if(previous&&previousForMarket)throw Error("AMBIGUOUS_PRIOR");\n if(previousForMarket&&typeof previousForMarket!=="function")throw Error("INVALID_PRIOR_LOADER");\n if(previous&&(previous.schema!==SCHEMA');
  c=once(c,"const sets={},meta={};for(const tf of Object.keys(units)){","const prior=previousForMarket?await previousForMarket(sym,slot):previous;if(prior&&(prior.schema!==SCHEMA||!Number.isSafeInteger(prior.asOf)||prior.asOf>=slot))throw Error('PREVIOUS_PROOF_CUTOFF');const sets={},meta={};for(const tf of Object.keys(units)){");
  c=once(c,'prev=previous?.frames?.[key]','prev=prior?.frames?.[key]');
  c=once(c,'prev.asOf!==previous.asOf','prev.asOf!==prior.asOf');
  c=once(c,'const archive=r.archive.slice(-200);frames[key]','const tail=r.archive.slice(-200);const archive=tail.length===r.bars.length&&tail.every((b,i)=>b===r.bars[i])?r.bars:tail;frames[key]');
  c=once(c,'const archive=b.slice(-200);frames[key]','const archive=b.length<=200?b:b.slice(-200);frames[key]');
  await writeFile(join(work,'collector.mjs'),c);const optCollector=await load(join(work,'collector.mjs'));
  const isFull=source=>source.metrics?.fullCoverage===true&&source.total>60;
  let hits=0;const profileAdapter=(k,row,sets,t)=>{
   const i=['PULLBACK','REBOUND','MOMENTUM'].indexOf(k);if(i<0||!shadow)throw Error('PROFILE_ADAPTER');
   const x=shadow.scoped(row,sets,t,true,()=>Object.fromEntries(['sensitive','balanced','conservative'].map(p=>[p,shadow.shadow[i](row,sets,t,p)])));
   hits+=Object.values(x.hits).reduce((a,b)=>a+b,0);return x.result;
  };
  return {cleanup,baseline,baselineCollector,stats:()=>({duplicateComputationsAvoided:hits}),
   async collect(root0,symbols,opts){if(resolve(root0)!==root)throw Error('COLLECTOR_ROOT');if(opts.previousForMarket&&!incremental)throw Error('INCREMENTAL_NOT_ENABLED');return optCollector.collectCurrent(root,symbols,opts);},
   async run(root0,source,archive,output,prior=null,extra=null,positions=null){
    if(resolve(root0)!==root)throw Error('ANALYSIS_ROOT');
    if(!isFull(source))return baseline.run(root,source,archive,output,prior,extra,positions);
    if(dedup&&!shadow)shadow=await makeShadow(root);
    return opt.run(root,source,archive,output,prior,extra,positions,dedup?profileAdapter:null,partition);
   }
  };
 }catch(e){await cleanup();throw e;}
}
