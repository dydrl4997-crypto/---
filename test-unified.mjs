import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';import {makeUnified,mergeSources} from './unified.mjs';
const root=await mkdtemp(join(tmpdir(),'dark-unified-')),engine=process.env.DARK_ENGINE_DIR??'/root/engine';
const u=await makeUnified({root,engine,port:0});const addr=await u.listen(),base='http://127.0.0.1:'+addr.port;
const get=p=>fetch(base+p),api=async()=>{const r=await get('/api/unified');assert.equal(r.status,200);return r.json();};
const t=Math.floor(Date.now()/900000)*900000-1800000;
const kinds=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'],row=(i,g=null)=>({name:'테스트'+i,symbol:'KRW-X'+i,dataStatus:'OK',quoteStatus:'FRESH',turnover24h:3e8,branches:kinds.slice(0,3).map(kind=>({kind,entryAllowed:false})),approvedBranches:kinds.map((kind,j)=>({kind,grade:j===0?g:null,validGrade:j===0?g:null,firstGrade:j===0?g:null,entryAllowed:false}))});
async function fixture(id,asOf,baseline,rows,full){
 const out=join(root,'dark-live-check.'+id,'out');await mkdir(join(out,'pages'),{recursive:true});const day='test',runId='local',pages=[];
 for(let i=0;i<rows.length;i+=20){const subset=rows.slice(i,i+20),file=String(i/20+1).padStart(3,'0')+'.json',p=JSON.stringify({schema:'dark-v108-daily-page-v1',asOf,runId,rows:subset});pages.push({file,count:subset.length,bytes:Buffer.byteLength(p),sha256:createHash('sha256').update(p).digest('hex')});await writeFile(join(out,'pages',file),p);}
 const d={schema:'dark-v108-daily-index-v1',engine:'V108-CURRENT-20261222',legacyScannerUsed:false,entryAllowed:false,ordersEnabled:false,alertsEnabled:false,fullMarketCoverage:full,baselineAsOf:baseline,day,scope:rows.length,discovery:{universe:full?rows.length:492},asOf,finishedAt:asOf,runId,pages,approvedPolicy:'V108_APPROVED_FIVE_20261223'};
 await writeFile(join(out,'index.json'),JSON.stringify(d));await writeFile(join(out,'session.json'),JSON.stringify({schema:'dark-v108-session-v1',asOf,baselineAsOf:baseline,day}));await writeFile(join(out,'state.json'),JSON.stringify({asOf}));return out;
}
try{
 assert.match(await (await get('/')).text(),/통합 검색기/);assert.equal((await get('/unified.js')).status,200);assert.equal((await get('/daily')).status,200);assert.equal((await get('/daily-track')).status,200);assert.equal((await get('/daily.js')).status,200);assert.equal((await fetch(base+'/api/unified',{method:'POST'})).status,405);assert.equal((await get('/api/unified')).status,503);
 const f=await fixture('abcdef',t,t,Array.from({length:492},(_,i)=>row(i,i===0?'A':null)),true);let d=await api();assert.equal(d.rows.length,492);assert.equal(d.track,null);assert.equal(d.full.scope,492);assert.equal(d.rows[0].full.branches[0].grade,'A');
 const tr=await fixture('ghijkl',t+900000,t,Array.from({length:60},(_,i)=>row(i,i===1?'BMINUS':null)),false);d=await api();assert.equal(d.rows.length,492);assert.equal(d.track.scope,60);assert.equal(d.rows[0].track.branches[0].grade,null);assert.equal(d.rows[0].full.branches[0].grade,'A');assert.equal(d.rows[1].track.branches[0].grade,'BMINUS');assert.equal(d.rows[60].track,null);assert.equal(d.ordersEnabled,false);assert.equal(d.alertsEnabled,false);assert.equal(d.entryAllowed,false);
 const invalid=mergeSources({meta:{asOf:t},rows:[row(0)]},{meta:{asOf:t+900000,baselineAsOf:t-900000,fullMarketCoverage:false},rows:[row(1)]});assert.equal(invalid.track,null);
 await writeFile(join(tr,'pages/001.json'),'tamper');d=await api();assert.equal(d.track,null);assert.equal(d.rows.length,492);
 const f2=await fixture('mnopqr',t+1800000,t+1800000,[row(55)],true);d=await api();assert.equal(d.full.asOf,t+1800000);assert.equal(d.track,null);assert.equal(d.rows.length,1);
 await writeFile(join(f2,'pages/001.json'),'tamper');await writeFile(join(f,'pages/001.json'),'tamper');assert.equal((await get('/api/unified')).status,503);assert.equal((await get('/root')).status,404);
 console.log('DARK_UNIFIED_TEST PASS (synthetic fixture only)');
}finally{await new Promise(r=>u.server.close(r));await rm(root,{recursive:true,force:true});}
