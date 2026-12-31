// Isolated, fail-closed research. Never edits scanner root; no exchange APIs, scheduling or grades.
// Scope is one exact row + sets + closed cutoff, synchronous; no persistent/cross-pass cache.
import {readFile,writeFile,mkdtemp,cp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {spawnSync} from 'node:child_process';
const hashes={
 'pullback-v901.mjs':'0679ee3813c87f88e5acf9c839cd9bc4d5d06ace48e296bdf2123799caa399a1',
 'rebound-v911.mjs':'145674b2224cd8d9af1952d9974d2ec3c1ccd1b72bd5f934fcc0e20d5dbec11e',
 'momentum-v92.mjs':'894e63b7609ba5987036e7e1aeeb5f587d62cea9fd5c1f0df604f82a2124ab54'};
const hash=s=>createHash('sha256').update(s).digest('hex');
const memoSource=`
let active=null;
export function scoped(row,sets,t,enabled,fn){
 if(active)throw Error('NESTED_SCOPE');
 const scope={row,sets,t,enabled,cache:new Map(),calls:{},hits:{}};active=scope;
 try{const result=fn();if(result?.then)throw Error('ASYNC_SCOPE');return {result,calls:scope.calls,hits:scope.hits};}
 finally{scope.cache.clear();active=null;}
}
export function memo(row,sets,t,kind,params,compute){
 const s=active;
 if(!s||s.row!==row||s.sets!==sets||s.t!==t)return compute();
 s.calls[kind]=(s.calls[kind]??0)+1;
 if(!s.enabled)return compute();
 const key=JSON.stringify([kind,...params]);
 if(s.cache.has(key)){s.hits[kind]=(s.hits[kind]??0)+1;return s.cache.get(key);}
 const v=compute();s.cache.set(key,v);return v;
}
`;
function once(s,a,b){assert.equal(s.split(a).length,2,'PATCH_ANCHOR: '+a);return s.replace(a,b);}
export async function makeShadow(scanner){
 const orig=join(resolve(scanner),'js'),dir=await mkdtemp(join(tmpdir(),'dark-dedup-shadow-'));
 try{
  for(const [f,h] of Object.entries(hashes))assert.equal(hash(await readFile(join(orig,f))),h,'FROZEN_SOURCE_MISMATCH: '+f);
  await cp(orig,join(dir,'js'),{recursive:true});
  const prefix="import {memo} from './dedup-scope.mjs';\n";
  await writeFile(join(dir,'js','dedup-scope.mjs'),memoSource);
  for(const f of Object.keys(hashes)){
   const p=join(dir,'js',f);let s=await readFile(p,'utf8');
   if(f.startsWith('pullback')){
    s=once(s,'function frame(row,sets,tf,asOf,min){','function frameRaw(row,sets,tf,asOf,min){');
    s=prefix+"function frame(row,sets,tf,asOf,min){return memo(row,sets,asOf,'pullbackFrame',[tf,min],()=>frameRaw(row,sets,tf,asOf,min));}\n"+s;
   }else if(f.startsWith('rebound')){
    s=once(s,'export function inspectFrame(row,sets,tf,asOf,n,maxSupported=0){','function inspectFrameRaw(row,sets,tf,asOf,n,maxSupported=0){');
    s=prefix+"export function inspectFrame(row,sets,tf,asOf,n,maxSupported=0){const v=memo(row,sets,asOf,'sharedFrame',[tf,n,maxSupported],()=>inspectFrameRaw(row,sets,tf,asOf,n,maxSupported));const bars=v.bars?v.bars.slice():null;if(bars)bars.supportedGaps=v.bars.supportedGaps;return {bars,diag:{...v.diag}};}\n"+s;
   }else{
    s=once(s,'const bw=B.bars?Array.from({length:100},(_,i)=>bbw(B.bars.slice(i,i+20).map(b=>b.close))):[];', "const bw=B.bars?memo(row,sets,asOf,'bbw100',[120,0,20],()=>Array.from({length:100},(_,i)=>bbw(B.bars.slice(i,i+20).map(b=>b.close)))):[];");
    s=prefix+s;
   }
   await writeFile(p,s);
  }
  const load=(d,f)=>import(pathToFileURL(join(d,f)).href);
  const names=[['pullback-v901.mjs','inspectPullback'],['rebound-v911.mjs','inspectRebound'],['momentum-v92.mjs','inspectMomentum']];
  const base=[],shadow=[];for(const [f,n] of names){base.push((await load(orig,f))[n]);shadow.push((await load(join(dir,'js'),f))[n]);}
  const {scoped,memo}=await load(join(dir,'js'),'dedup-scope.mjs');
  return {base,shadow,scoped,memo,dir,cleanup:()=>rm(dir,{recursive:true,force:true})};
 }catch(e){await rm(dir,{recursive:true,force:true});throw e;}
}
const t=Date.parse('2026-12-31T15:00:00+09:00'),units={'15m':15,'30m':30,'1h':60,'4h':240},profiles=['sensitive','balanced','conservative'];
const fn=(a,row,sets)=>a.map(f=>profiles.map(p=>f(row,sets,t,p)));
const boundary=(u)=>Math.floor((t+32400000)/(u*60000))*u*60000-32400000;
function fixture(i){
 const sets={},kind=i%12;
 for(const [tf,u] of Object.entries(units)){
  const end=boundary(u),n=200,price=j=>100+i*.02+Math.sin(j*.73)*(.2+(i%7)*.05)+(kind===1?j*.06:kind===2?-j*.10:0);
  sets[tf]=Array.from({length:n},(_,j)=>{const close=price(j),open=j?price(j-1):close,time=end-(n-j)*u*60000;return {time,end:time+u*60000,open,close,high:Math.max(open,close)+.18,low:Math.min(open,close)-.18,volume:100+(j%5)*10,turnover:(100+(j%5)*10)*close};});
 }
 const row={symbol:i===10?'KRW-USDC':'KRW-X'+i,koreanName:'가상',dataStatus:'OK',marketWarning:kind===9?'CAUTION':'NONE',initialTicker:{status:kind===8?'STALE':'FRESH'},candleEnds:{},dataHealth:[]};
 for(const [tf,a] of Object.entries(sets)){
  const gap=kind===3&&tf==='15m'||kind===4&&tf==='1h'||kind===5&&tf==='4h';
  const gaps=[];if(gap){const b=a.splice(175,1)[0];gaps.push({time:b.time,end:b.end,kind:kind===4?'UNKNOWN':'NO_TRADE_SUPPORTED'});}
  if(kind===6&&tf==='15m')a.pop();if(kind===7&&tf==='30m')a.splice(0,180);
  if(kind===11&&tf==='15m')a[185].volume=0;
  row.candleEnds[tf]=a.at(-1).end;row.dataHealth.push({tf,count:a.length,latest:a.at(-1).end===boundary(units[tf]),sourceFresh:true,error:null,gaps});
 }
 return {row,sets};
}
function add(a,b){for(const [k,v] of Object.entries(b))a[k]=(a[k]??0)+v;}
const ms=x=>Math.round(x*100)/100;
async function main(){
 const root=process.argv[2];if(!root)throw Error('SCANNER_ROOT_REQUIRED');const x=await makeShadow(root);
 try{
  const results=[];
  for(const scope of [60,492]){
   const calls={},hits={},timing={baseline:0,shadow:0};let compared=0;
   for(let i=0;i<scope;i++){
    const {row,sets}=fixture(i),original=structuredClone({row,sets});
    // The snapshot adapter creates a separate profileInput row per strategy; reproduce that boundary.
    for(let j=0;j<x.base.length;j++){
     const input=structuredClone(row),before=performance.now(),b=fn([x.base[j]],input,sets);timing.baseline+=performance.now()-before;
     const start=performance.now(),opt=x.scoped(input,sets,t,true,()=>fn([x.shadow[j]],input,sets));timing.shadow+=performance.now()-start;
     assert.deepStrictEqual(opt.result,b);assert(opt.result.flat().every(r=>r.entryAllowed===false&&r.grade===null));add(calls,opt.calls);add(hits,opt.hits);compared+=3;
    }
    assert.deepStrictEqual({row,sets},original);
   }
   results.push({scope,comparedProfileObjects:compared,computationsWithoutMemo:calls,avoided:hits,computationsWithMemo:Object.fromEntries(Object.entries(calls).map(([k,v])=>[k,v-(hits[k]??0)])),timingMs:{baseline:ms(timing.baseline),shadow:ms(timing.shadow)}});
  }
  // Identity and lifetime isolation (including exceptions and different profile row).
  const a=fixture(0),other=structuredClone(a.row);let n=0;
  const q=x.scoped(a.row,a.sets,t,true,()=>[x.memo(a.row,a.sets,t,'test',[1],()=>++n),x.memo(a.row,a.sets,t,'test',[1],()=>++n),x.memo(other,a.sets,t,'test',[1],()=>++n),x.memo(a.row,a.sets,t+900000,'test',[1],()=>++n)]);
  assert.deepEqual(q.result,[1,1,2,3]);assert.throws(()=>x.scoped(a.row,a.sets,t,true,()=>{throw Error('intentional');}),/intentional/);assert.equal(x.scoped(a.row,a.sets,t,true,()=>x.memo(a.row,a.sets,t,'test',[1],()=>++n)).result,4);
  const regression=[];
  for(const d of ['tests','server'])await cp(join(resolve(root),d),join(x.dir,d),{recursive:true});
  for(const f of ['test-v901-sensitivity.mjs','test-v911-gaps.mjs','test-v92-momentum.mjs']){
   for(const [variant,base] of [['frozen',resolve(root)],['shadow',x.dir]]){
    const r=spawnSync(process.execPath,[join(base,'tests',f)],{encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
    assert.equal(r.status,0,(r.error?.message??r.stderr));regression.push({test:f,variant,status:'PASS',passMessages:(r.stdout.match(/PASS/g)||[]).length});
   }
  }
  console.log(JSON.stringify({mode:'FROZEN_ENGINE_SYNTHETIC_SHADOW_ONLY',node:process.version,results,scopeIsolation:'PASS',regression,productionChanged:false},null,2));
 }finally{await x.cleanup();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(e);process.exitCode=1;});
