import {makeDashboard,verifiedRuns} from './web2.mjs';
import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const K=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'];
const grades=[null,'A','B','BMINUS'];
const hash=b=>createHash('sha256').update(b).digest('hex');
const meta=d=>({asOf:d.asOf,finishedAt:d.finishedAt,baselineAsOf:d.baselineAsOf,scope:d.scope,fullMarketCoverage:d.fullMarketCoverage,universe:d.discovery?.universe??null,fresh:d.discovery?.fresh??null,quality:d.quality?.counts??null,counts:d.approvedPolicy==='V108_APPROVED_FIVE_20261223'?d.approvedCounts??null:null});
function summarize(r,d){
 const bs=r.approvedBranches;
 const approved=d.approvedPolicy==='V108_APPROVED_FIVE_20261223'&&Array.isArray(bs)&&bs.length===5&&new Set(bs.map(b=>b.kind)).size===5&&bs.every(b=>K.includes(b.kind)&&grades.includes(b.grade)&&grades.includes(b.validGrade)&&b.grade===b.validGrade&&b.entryAllowed===false);
 return {symbol:r.symbol,name:typeof r.name==='string'?r.name:r.symbol,dataStatus:r.dataStatus??null,quoteStatus:r.quoteStatus??null,turnover24h:r.turnover24h??null,observedTurnover24h:r.observedTurnover24h??null,approved,branches:approved?K.map(k=>bs.find(b=>b.kind===k)).map(b=>({kind:b.kind,grade:b.grade,validGrade:b.validGrade,firstGrade:grades.includes(b.firstGrade)?b.firstGrade:null,status:b.status??null,reason:b.reason??null,scoreConflict:b.scoreConflict===true,confirmationFrame:b.confirmationFrame??null,ageMinutes:b.ageMinutes??null,entry:b.entry??null,minute:b.minute??null,coreQuality:b.coreQuality??null,plan:b.plan??null,patterns:b.patterns??[]})):[],detail:{relative:r.context?.relative??null,flowStatus:r.context?.flow?.status??null,frames:r.context?.decisionQuality?.frames??null,geometry:r.context?.geometry??null,indicators:r.context?.actualIndicators??null,divergences:r.context?.divergences??[],gapPolicy:r.context?.gapPolicy?.counts??null}};
}
async function readSource(run){
 const d=run.d,rows=[];
 for(const p of d.pages){
  const f=join(run.out,'pages',p.file),s=await stat(f);if(!s.isFile()||s.size!==p.bytes||s.size>240000)throw Error('SIZE');
  const b=await readFile(f);if(b.length!==p.bytes||hash(b)!==p.sha256)throw Error('HASH');
  const x=JSON.parse(b);if(x.schema!=='dark-v108-daily-page-v1'||x.asOf!==d.asOf||x.runId!==d.runId||x.rows.length!==p.count)throw Error('PAGE');
  rows.push(...x.rows.map(r=>summarize(r,d)));
 }
 if(rows.length!==d.scope||new Set(rows.map(r=>r.symbol)).size!==d.scope)throw Error('SCOPE');
 return {meta:meta(d),rows};
}
export function mergeSources(full,track){
 if(!full)return {full:null,track:null,rows:[]};
 if(track&&(track.meta.baselineAsOf!==full.meta.asOf||track.meta.asOf<=full.meta.asOf||track.meta.fullMarketCoverage!==false))track=null;
 const out=new Map(full.rows.map(r=>[r.symbol,{symbol:r.symbol,full:r,track:null}]));
 if(track)for(const r of track.rows){const a=out.get(r.symbol)??{symbol:r.symbol,full:null,track:null};a.track=r;out.set(r.symbol,a);}
 return {full:full.meta,track:track?.meta??null,rows:[...out.values()]};
}
export async function snapshot(root){
 const all=await verifiedRuns(root),full=all.find(x=>x.d.fullMarketCoverage);
 if(!full)return mergeSources(null,null);
 const track=all.find(x=>!x.d.fullMarketCoverage&&x.d.baselineAsOf===full.d.asOf&&x.d.day===full.d.day);
 return mergeSources(await readSource(full),track?await readSource(track):null);
}
export async function makeUnified({root='/root',engine='/root/engine',port=8787}={}){
 const old=await makeDashboard({root,engine,port}),{server}=old,handler=server.listeners('request')[0];
 const html=await readFile(new URL('./unified.html',import.meta.url),'utf8'),js=await readFile(new URL('./unified.js',import.meta.url),'utf8');
 let pending=null;
 server.removeListener('request',handler);
 server.on('request',async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(!['/','/unified.js','/api/unified'].includes(path))return handler(req,res);
  const send=(status,body,type='application/json; charset=utf-8')=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(body);};
  if(req.method!=='GET')return send(405,JSON.stringify({error:'READ_ONLY'}));
  if(path==='/')return send(200,html,'text/html; charset=utf-8');
  if(path==='/unified.js')return send(200,js,'application/javascript; charset=utf-8');
  try{
   if(!pending)pending=snapshot(root).finally(()=>{pending=null;});
   const d=await pending;if(!d.full)return send(503,JSON.stringify({error:'WAITING_FOR_VERIFIED_RESULT'}));
   return send(200,JSON.stringify({schema:'dark-unified-read-v1',ordersEnabled:false,alertsEnabled:false,entryAllowed:false,...d}));
  }catch{return send(503,JSON.stringify({error:'DATA_NOT_VERIFIED'}));}
 });
 return old;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const x=await makeUnified({port:Number(process.env.DARK_WEB_PORT??8787)});await x.listen();console.log('DARK_UNIFIED_STARTED');}
