import assert from 'node:assert/strict';import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';import {createHash} from 'node:crypto';import {openCache} from './resource-cache.mjs';
const root=await mkdtemp(join(tmpdir(),'dark-derived-proof-test-')),Q=900000,t=1798670700000,market='KRW-BTC',schema='dark-current-candle-proof-v1';
const h=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function proof(asOf,ok=true){let frames={};for(const tf of ['15m','30m','1h','4h']){let archive=[{end:asOf,close:1}];frames[market+'|'+tf]={market,tf,asOf,sourceVerified:ok,archive,hash:h(archive)};}return {schema,asOf,frames};}
try{
 const c=await openCache(join(root,'cache')),a=await c.stage(proof(t),[market]);
 assert.equal(await c.read(market,t+Q),null);await assert.rejects(c.commit(a,t+Q),/NOT_VERIFIED/);assert.equal(await c.read(market,t+Q),null);
 assert.equal((await c.commit(a,t)).markets,1);assert.equal((await c.read(market,t+Q)).asOf,t);await assert.rejects(c.read(market,t),/IDENTITY/);
 const b=await c.stage(proof(t+Q,false),[market]);assert.equal((await c.commit(b,t+Q)).markets,0);assert.equal((await c.read(market,t+2*Q)).asOf,t);
 const next=await c.stage(proof(t+Q),[market]);await c.discard(next);assert.equal((await c.read(market,t+2*Q)).asOf,t);
 const file=join(root,'cache/current/KRW-BTC.json'),obj=JSON.parse(await readFile(file,'utf8'));obj.payload.frames[market+'|15m'].archive[0].close=2;await writeFile(file,JSON.stringify(obj));await assert.rejects(c.read(market,t+Q),/CACHE_HASH/);
 console.log('DARK_RESOURCE_CACHE_PASS'); 
}finally{await rm(root,{recursive:true,force:true});}
