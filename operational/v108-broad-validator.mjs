// ISOLATED broad validation prototype; NOT a copy of active production wrapper. DARK V108 user-facing routing: existing archive remains unchanged.
const DARK_V108_PIN='bfe326281149d527c171cb50f4343f38dcc8a8ea';
const DARK_V108_ASSETS='https://raw.githubusercontent.com/dydrl4997-crypto/---/'+DARK_V108_PIN+'/operational/';
const DARK_V108_FEED='https://raw.githubusercontent.com/dydrl4997-crypto/---/dark-v108-user-feed/current-v108/latest.json';
const DARK_V108_HEADERS={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const darkV108Response=(body,status,type)=>new Response(body,{status,headers:{...DARK_V108_HEADERS,'content-type':type+'; charset=utf-8'}});
function darkV108Validate(d,now=Date.now()){
 return d?.schema==='dark-v108-mobile-feed-v1'&&d.engine==='V108-CURRENT-20261222'&&d.mode==='SCOPED_MANUAL_READ_ONLY'&&d.legacyScannerUsed===false&&d.fullMarketCoverage===false&&d.ordersEnabled===false&&d.alertsEnabled===false&&d.entryAllowed===false&&Number.isSafeInteger(d.asOf)&&d.asOf%900000===0&&Number.isSafeInteger(d.finishedAt)&&d.finishedAt>=d.asOf&&d.finishedAt<d.asOf+900000&&d.finishedAt<=now+60000&&Number.isInteger(d.scope)&&d.scope>=1&&d.scope<=60&&Array.isArray(d.rows)&&d.rows.length===d.scope&&new Set(d.rows.map(r=>r.symbol)).size===d.scope&&d.rows.every(r=>/^KRW-[A-Z0-9]+$/.test(r.symbol)&&r.branches?.length===3&&r.branches.every(b=>['PULLBACK','REBOUND','MOMENTUM'].includes(b.kind)&&[null,'A','B','BMINUS','C'].includes(b.grade)&&[null,'A','B','BMINUS','C'].includes(b.validGrade)&&b.entryAllowed===false));
}
function createV108Dashboard(archive,fetcher=fetch,clock=Date.now){
 return {async fetch(request){
  const u=new URL(request.url),p=u.pathname;
  if(request.method!=='GET')return darkV108Response(JSON.stringify({error:'METHOD_NOT_ALLOWED'}),405,'application/json');
  if(p==='/health')return darkV108Response(JSON.stringify({status:'OK',engine:'V108-CURRENT-20261222',mode:'SCOPED_MANUAL_READ_ONLY',fullMarketCoverage:false,ordersEnabled:false,alertsEnabled:false,autoScheduleChanged:false,sourceCommit:DARK_V108_PIN}),200,'application/json');
  if(p==='/archive')return archive.fetch(new Request(new URL('/?'+u.searchParams,u).href,request));
  if(!['/','/dashboard','/v108','/v108.js','/api/v108-result'].includes(p))return archive.fetch(request);
  try{
   const isData=p==='/api/v108-result',isJS=p==='/v108.js';
   const url=isData?DARK_V108_FEED+'?minute='+Math.floor(clock()/60000):DARK_V108_ASSETS+(isJS?'v108-mobile.js':'v108-mobile.html');
   const res=await fetcher(url,{headers:{accept:isData?'application/json':'text/plain','cache-control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(6000)});
   if(!res.ok)throw Error('UPSTREAM_'+res.status);
   const body=await res.text();if(body.length>(isData?750000:50000))throw Error('RESPONSE_CAP');
   if(isData&&!darkV108Validate(JSON.parse(body),clock()))throw Error('UNVERIFIED_FEED');
   return darkV108Response(body,200,isData?'application/json':isJS?'application/javascript':'text/html');
  }catch(e){return darkV108Response(p==='/api/v108-result'?JSON.stringify({error:'CURRENT_V108_FEED_UNAVAILABLE',entryAllowed:false}):'V108 연결 대기 · 잠시 후 다시 시도해 주세요.',503,p==='/api/v108-result'?'application/json':'text/plain');}
 }};
}

export {createV108Dashboard,darkV108Validate};
