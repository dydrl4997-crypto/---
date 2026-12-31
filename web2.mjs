import {createServer} from 'node:http';
import {readFile,readdir,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const hash=b=>createHash('sha256').update(b).digest('hex');
const fileOk=p=>/^\d{3}\.json$/.test(p);
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(s);
const safe=d=>d&&d.ordersEnabled===false&&d.alertsEnabled===false&&d.entryAllowed===false&&d.legacyScannerUsed===false;
const bounded=async(p,max)=>{const st=await stat(p);if(!st.isFile()||st.size>max)throw Error('FILE_SIZE');const b=await readFile(p);if(b.length>max)throw Error('FILE_SIZE');return b;};
async function page(out,index,p){
 const b=await bounded(join(out,'pages',p.file),240000);
 if(b.length!==p.bytes||hash(b)!==p.sha256)throw Error('HASH');
 const d=JSON.parse(b);
 if(d.schema!=='dark-v108-daily-page-v1'||d.asOf!==index.asOf||d.runId!==index.runId||!Array.isArray(d.rows)||d.rows.length!==p.count||d.rows.some(r=>!Array.isArray(r.branches)||r.branches.length!==3||r.branches.some(x=>x.entryAllowed!==false)||r.approvedBranches&&(!Array.isArray(r.approvedBranches)||r.approvedBranches.length!==5||r.approvedBranches.some(x=>x.entryAllowed!==false))))throw Error('PAGE');
 return {b,rows:d.rows};
}
export async function verify(out){
 const b=await bounded(join(out,'index.json'),500000),d=JSON.parse(b);
 if(!safe(d)||d.schema!=='dark-v108-daily-index-v1'||d.engine!=='V108-CURRENT-20261222'||!idOk(d.runId)||!Number.isSafeInteger(d.asOf)||d.asOf%900000!==0||!Number.isSafeInteger(d.finishedAt)||d.finishedAt<d.asOf||d.finishedAt>=d.asOf+900000||d.finishedAt>Date.now()+60000||typeof d.fullMarketCoverage!=='boolean'||!Number.isInteger(d.scope)||d.scope<1||d.scope>600||(d.fullMarketCoverage?(d.scope!==d.discovery?.universe||d.baselineAsOf!==d.asOf):(d.scope>60||!Number.isSafeInteger(d.baselineAsOf)||d.baselineAsOf>=d.asOf))||!Array.isArray(d.pages)||d.pages.length!==Math.ceil(d.scope/20)||d.pages.some((p,i)=>!fileOk(p.file)||p.file!==String(i+1).padStart(3,'0')+'.json'||!Number.isInteger(p.count)||p.count!==Math.min(20,d.scope-i*20)||!Number.isInteger(p.bytes)||p.bytes<1||p.bytes>240000||!/^[a-f0-9]{64}$/.test(p.sha256)))throw Error('INDEX');
 const session=JSON.parse(await bounded(join(out,'session.json'),1000000));
 const state=JSON.parse(await bounded(join(out,'state.json'),4000000));
 if(session.asOf!==d.asOf||session.schema!=='dark-v108-session-v1'||session.baselineAsOf!==d.baselineAsOf||session.day!==d.day||state.asOf!==d.asOf)throw Error('STATE');
 const symbols=new Set();for(const p of d.pages){const x=await page(out,d,p);for(const r of x.rows){if(typeof r.symbol!=='string'||symbols.has(r.symbol))throw Error('SYMBOL');symbols.add(r.symbol);}}
 if(symbols.size!==d.scope)throw Error('SCOPE');
 return {out,d,b};
}
export async function verifiedRuns(root='/root'){
 const found=[];for(const ent of await readdir(root,{withFileTypes:true})){
  if(!ent.isDirectory()||!/^dark-live-check\.[a-zA-Z0-9]{6}$/.test(ent.name))continue;
  try{found.push(await verify(join(root,ent.name,'out')));}catch{}
 }
 const full=found.filter(x=>x.d.fullMarketCoverage);
 return found.filter(x=>x.d.fullMarketCoverage||full.some(f=>f.d.asOf===x.d.baselineAsOf&&f.d.day===x.d.day)).sort((a,b)=>b.d.asOf-a.d.asOf||b.d.finishedAt-a.d.finishedAt);
}
export async function makeDashboard({root='/root',engine='/root/engine',port=8787}={}){
 const html0=await readFile(join(engine,'operational/v108-mobile-daily.html'),'utf8');
 const js0=await readFile(join(engine,'operational/v108-mobile-daily.js'),'utf8');
 const html=html0.replace('06:45 · 15:00 전수검색 · 07:00–23:00 15분 집중 추적 (한국시간). 검증된 결과만 표시하며 실시간 진입 신호가 아닙니다.','네이버 클라우드 독립 반복 시험 · 전수검색과 집중 추적 결과 분리 · 자동 주문 및 알림 없음.').replace('<a class="secondary" href="/dashboard">기존 운영 화면</a>','<a class="secondary" href="/health">연결 상태</a>').replace('href="https://github.com/dydrl4997-crypto/---/actions">실행 기록','href="/health">독립 연결 상태');
 const js=js0.replace("key=m.runId+'/'+p.file","key=m.runId+'/'+m.asOf+'/'+p.file").replace("+p.file,{cache:'no-store'}","+p.file+'?asOf='+m.asOf,{cache:'no-store'}").replace('const changed=manifest?.runId!==d.runId;','const changed=manifest?.runId!==d.runId||manifest?.asOf!==d.asOf;').replace("if(!key.startsWith(d.runId+'/'))","if(!key.startsWith(d.runId+'/'+d.asOf+'/'))");
 if(js===js0||!js.includes("'?asOf='+m.asOf"))throw Error('UI_ADAPTER_MISMATCH');
 let pending=null;
 async function latest(){
  if(pending)return pending;
  pending=verifiedRuns(root).finally(()=>{pending=null;});return pending;
 }
 const server=createServer(async(req,res)=>{
 const send=(status,data,type='application/json; charset=utf-8')=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(data);};
 const json=(status,x)=>send(status,JSON.stringify(x));
 try{
 if(req.method!=='GET')return json(405,{error:'READ_ONLY'});
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/'||url.pathname==='/daily'||url.pathname==='/daily-track')return send(200,html,'text/html; charset=utf-8');
 if(url.pathname==='/daily.js')return send(200,js,'application/javascript; charset=utf-8');
 const focused=url.pathname.startsWith('/api/daily/track/');
 const match=url.pathname.match(/^\/api\/daily\/(?:track\/)?page\/([a-zA-Z0-9_-]{1,100})\/(\d{3}\.json)$/);
 if(url.pathname!=='/health'&&url.pathname!=='/api/daily/index'&&url.pathname!=='/api/daily/track/index'&&!match)return json(404,{error:'NOT_FOUND'});
 const all=await latest(),full=all.find(r=>r.d.fullMarketCoverage),track=all.find(r=>!r.d.fullMarketCoverage&&full&&r.d.baselineAsOf===full.d.asOf),current=focused?track:full;
 if(url.pathname==='/health')return json(200,{dashboard:'RUNNING',source:'NCP_TEST_ONLY',data:current?'VERIFIED_RESULT':'WAITING',asOf:current?.d.asOf??null,finishedAt:current?.d.finishedAt??null,scope:current?.d.scope??null,stale:current?Date.now()>=current.d.asOf+900000:null,track:track?{asOf:track.d.asOf,scope:track.d.scope,stale:Date.now()>=track.d.asOf+900000}:null,ordersEnabled:false,alertsEnabled:false});
 if(!current)return json(503,{error:'WAITING_FOR_VERIFIED_RESULT'});
 if(!match)return send(200,current.b);
 const t=url.searchParams.get('asOf'),selected=all.find(r=>r.d.fullMarketCoverage===!focused&&r.d.runId===match[1]&&(t===null||String(r.d.asOf)===t));
 const p=selected?.d.pages.find(x=>x.file===match[2]);if(!p)return json(404,{error:'PAGE_NOT_FOUND'});
 return send(200,(await page(selected.out,selected.d,p)).b);
 }catch{return json(503,{error:'DATA_NOT_VERIFIED'});}
 });
 return {server,listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server.address()));})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const d=await makeDashboard();await d.listen();console.log('DARK_WEB_STARTED localhost:8787');}
