// Read-only paged V108 feed. Existing /dashboard, /health, /api/v108-result and archive remain unchanged.
const DARK_DAILY_BASE='https://raw.githubusercontent.com/dydrl4997-crypto/---/dark-v108-daily-feed/daily-v108/';
const DARK_DAILY_K=['PULLBACK','REBOUND','MOMENTUM'],DARK_DAILY_G=[null,'A','B','BMINUS','C'];
function darkDailyIndex(d,now=Date.now(),focused=false){
 return d?.schema==='dark-v108-daily-index-v1'&&d.engine==='V108-CURRENT-20261222'&&d.legacyScannerUsed===false&&d.fullMarketCoverage===!focused&&d.entryAllowed===false&&d.ordersEnabled===false&&d.alertsEnabled===false&&d.rowsOmitted===true&&/^\d{5,20}$/.test(d.runId)&&Number.isSafeInteger(d.asOf)&&d.asOf%900000===0&&Number.isSafeInteger(d.finishedAt)&&d.finishedAt>=d.asOf&&d.finishedAt<d.asOf+900000&&d.finishedAt<=now+60000&&(focused?Number.isSafeInteger(d.baselineAsOf)&&d.baselineAsOf<d.asOf:d.baselineAsOf===d.asOf)&&Number.isInteger(d.scope)&&d.scope>=1&&d.scope<=600&&(focused?d.scope<=60&&d.discovery?.universe>=d.scope:d.discovery?.universe===d.scope)&&Array.isArray(d.pages)&&d.pages.length===Math.ceil(d.scope/20)&&d.pages.every((p,i)=>p.file===String(i+1).padStart(3,'0')+'.json'&&p.count===Math.min(20,d.scope-i*20)&&Number.isInteger(p.bytes)&&p.bytes>0&&p.bytes<=240000&&/^[a-f0-9]{64}$/.test(p.sha256));
}
function darkDailyPage(d,m,p){
 return d?.schema==='dark-v108-daily-page-v1'&&d.runId===m.runId&&d.asOf===m.asOf&&Array.isArray(d.rows)&&d.rows.length===p.count&&new Set(d.rows.map(r=>r.symbol)).size===p.count&&d.rows.every(r=>/^KRW-[A-Z0-9]+$/.test(r.symbol)&&Array.isArray(r.branches)&&r.branches.length===3&&new Set(r.branches.map(b=>b.kind)).size===3&&r.branches.every(b=>DARK_DAILY_K.includes(b.kind)&&DARK_DAILY_G.includes(b.grade)&&DARK_DAILY_G.includes(b.validGrade)&&b.entryAllowed===false));
}
const darkDailyResponse=(body,status,type)=>new Response(body,{status,headers:{'content-type':type+'; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
function createDailyDashboard(previous,pin,activateRoot=false,fetcher=fetch,clock=Date.now){
 const assets='https://raw.githubusercontent.com/dydrl4997-crypto/---/'+pin+'/operational/';
 const get=async(url,cap)=>{
 const u=new URL(url),parts=u.pathname.split('/'),ref=parts[3],path=parts.slice(4).join('/');
 const fallback='https://api.github.com/repos/dydrl4997-crypto/---/contents/'+path+'?ref='+ref+(u.search?'&dark_refresh='+Math.floor(clock()/60000):'');
 let errors=[];
 for(const [address,accept] of [[url,'text/plain'],[fallback,'application/vnd.github.raw+json']]){
  try{const res=await fetcher(address,{headers:{accept,'user-agent':'DARK-LAB-integration','cache-control':'no-cache'},redirect:'follow',cache:'no-store',signal:AbortSignal.timeout(8000)});if(!res.ok)throw Error('HTTP_'+res.status);
  let body=await res.text();if(body.length>Math.ceil(cap*1.5)+20000)throw Error('TRANSPORT_CAP');let bytes;
  if(body.trim().startsWith('{')){const doc=JSON.parse(body);if(doc.encoding==='base64'&&typeof doc.content==='string'){bytes=Uint8Array.from(atob(doc.content.replace(/\s/g,'')),c=>c.charCodeAt(0));body=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(bytes);}}
  bytes=bytes??new TextEncoder().encode(body);if(bytes.length>cap)throw Error('CAP');return {bytes,body};
  }catch(e){errors.push(String(e?.message??e).slice(0,80));}
 }throw Error('DAILY_TRANSPORT '+errors.join(' / '));
 };
 const index=async(focused=false)=>{const base=focused?DARK_DAILY_BASE.replace('daily-v108/','daily-v108-track/'):DARK_DAILY_BASE;const data=await get(base+'index.json?minute='+Math.floor(clock()/60000),500000);const m=JSON.parse(data.body);if(!darkDailyIndex(m,clock(),focused))throw Error('INDEX');if(focused){const b=await index(false);if(b.m.asOf!==m.baselineAsOf||b.m.day!==m.day)throw Error('TRACK_BASELINE_MISMATCH');}return {data,m,base};};
 return {async fetch(request){
 const p=new URL(request.url).pathname,route=p==='/daily'||p==='/daily-track'||p==='/daily.js'||p==='/api/daily/index'||p==='/api/daily/track/index'||p.startsWith('/api/daily/page/')||p.startsWith('/api/daily/track/page/'),root=p==='/'&&activateRoot&&request.method==='GET';
 if(!route&&!root)return previous.fetch(request);
 if(request.method!=='GET')return darkDailyResponse('{"error":"METHOD_NOT_ALLOWED"}',405,'application/json');
 try{
  if(p==='/daily'||p==='/daily-track'||p==='/daily.js'||root){if(root)await index();const js=p==='/daily.js',res=await get(assets+(js?'v108-mobile-daily.js':'v108-mobile-daily.html'),50000);if(js?!res.body.includes('function render()'):!res.body.includes('다크 검색기'))throw Error('ASSET_FORMAT');return darkDailyResponse(res.body,200,js?'application/javascript':'text/html');}
  const focused=p.startsWith('/api/daily/track/'),{data,m,base}=await index(focused);
  if(p==='/api/daily/index'||p==='/api/daily/track/index')return darkDailyResponse(data.body,200,'application/json');
  const match=p.match(/^\/api\/daily\/(?:track\/)?page\/(\d{5,20})\/(\d{3}\.json)$/);if(!match)return darkDailyResponse('{"error":"INVALID_PAGE"}',404,'application/json');
  if(match[1]!==m.runId)return darkDailyResponse('{"error":"RUN_CHANGED_RELOAD"}',409,'application/json');
  const item=m.pages.find(x=>x.file===match[2]);if(!item)return darkDailyResponse('{"error":"PAGE_NOT_FOUND"}',404,'application/json');
  const page=await get(base+'pages/'+item.file+'?run='+m.runId,240000);const sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',page.bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  if(page.bytes.length!==item.bytes||sum!==item.sha256||!darkDailyPage(JSON.parse(page.body),m,item))throw Error('PAGE_INTEGRITY');
  return darkDailyResponse(page.body,200,'application/json');
 }catch(e){if(root)return previous.fetch(request);return darkDailyResponse(JSON.stringify({error:'DAILY_FEED_NOT_VERIFIED',reason:/^DAILY_TRANSPORT/.test(String(e?.message))?'UPSTREAM_UNAVAILABLE':['INDEX','PAGE_INTEGRITY','ASSET_FORMAT','TRACK_BASELINE_MISMATCH'].includes(String(e?.message))?String(e.message):'UNVERIFIED',entryAllowed:false}),503,'application/json');}
 }};
}
export {createDailyDashboard,darkDailyIndex,darkDailyPage};
