// Read-only webpage bridge. GitHub report is a snapshot, not a live trade signal.
// No database writes, scanner invocation, orders, or recurring jobs.
const URL_REPORT='https://raw.githubusercontent.com/dydrl4997-crypto/---/dark-live-integration-once/live-integration/latest.json';
const plain={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const validStates=new Set(['PULLBACK','REBOUND','MOMENTUM']),grades=new Set(['A','BPLUS','B','C',null]);
const labels={PULLBACK:'눌림목',REBOUND:'기술적 반등',MOMENTUM:'급등 초입'};
const esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=t=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'}).format(t);
function validated(d,now){
 if(d?.schema!=='dark-live-integration-v1'||d.mode!=='LIVE_SAMPLE_RESEARCH'||d.source!=='BITHUMB_PUBLIC_REST'||d.scanner_ready!==false||d.ordersEnabled!==false||d.alertsEnabled!==false||d.entryAllowed!==false||d.fullMarketAnalysis!==false||!Number.isSafeInteger(d.asOf)||d.asOf%900000||!Number.isSafeInteger(d.finishedAt)||d.finishedAt<d.asOf||d.finishedAt>=d.asOf+900000||d.finishedAt>now+60000||!/^\d+$/.test(String(d.runId))||!Number.isSafeInteger(d.tickerUniverse)||d.tickerCoverage!==d.tickerUniverse||!Number.isSafeInteger(d.detailScope)||d.detailScope<1||d.detailScope>10||d.detailScope>d.tickerUniverse||!['OK','PARTIAL'].includes(d.sourceStatus)||!Array.isArray(d.rows)||d.rows.length!==d.detailScope||new Set(d.rows.map(x=>x.symbol)).size!==d.rows.length)return false;
 return d.rows.every(r=>/^KRW-[A-Z0-9]+$/.test(r.symbol)&&typeof r.name==='string'&&r.name.length<=80&&typeof r.dataStatus==='string'&&Array.isArray(r.branches)&&r.branches.length===3&&new Set(r.branches.map(x=>x.kind)).size===3&&r.branches.every(b=>validStates.has(b.kind)&&grades.has(b.grade)&&b.entryAllowed===false&&b.mode==='RESEARCH_ONLY'&&(b.score===null||Number.isFinite(b.score)&&b.score>=0&&b.score<=100)&&typeof b.state==='string'));
}
export function createDashboard(fetcher=fetch,clock=Date.now){
 async function load(){
  try{
   const r=await fetcher(URL_REPORT,{headers:{accept:'application/json','cache-control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(5000)});
   if(!r.ok)return {status:'UNAVAILABLE',reason:'HTTP_'+r.status};
   const raw=await r.text();if(raw.length>125000)return {status:'UNAVAILABLE',reason:'REPORT_TOO_LARGE'};
   const d=JSON.parse(raw),now=clock();if(!validated(d,now))return {status:'UNAVAILABLE',reason:'REPORT_UNVERIFIED'};
   return {status:now>=d.asOf+900000?'HISTORICAL_SAMPLE':'RECENT_SAMPLE',report:d};
  }catch{return {status:'UNAVAILABLE',reason:'FETCH_OR_FORMAT_ERROR'};}
 }
 const body=(d,status=200,type='application/json; charset=utf-8')=>new Response(type.includes('json')?JSON.stringify(d):d,{status,headers:{...plain,'content-type':type}});
 return {async fetch(request){
  const p=new URL(request.url).pathname;if(request.method!=='GET')return body({error:'METHOD_NOT_ALLOWED'},405);
  if(!['/','/dashboard','/api/integration-result','/health'].includes(p))return body({error:'NOT_FOUND'},404);
  if(p==='/health')return body({status:'OK',mode:'READ_ONLY_INTEGRATION_PILOT',ordersEnabled:false,alertsEnabled:false,schedulerEnabled:false});
  const result=await load();
  if(p==='/api/integration-result')return body({...result,ordersEnabled:false,alertsEnabled:false},result.report?200:503);
  const d=result.report;
  const inner=d?'<p class="note">연구용 단회 표본 · '+(result.status==='HISTORICAL_SAMPLE'?'이전 실행 결과 (현재 신호 아님)':'최근 실행 결과 (진입 금지)')+'</p><div class="grid"><section><small>전체 원화시장 시세</small><strong>'+esc(d.tickerCoverage)+' / '+esc(d.tickerUniverse)+'</strong></section><section><small>상세 분석 대상</small><strong>'+esc(d.detailScope)+' 종목</strong></section><section><small>데이터 시각 (KST)</small><strong>'+esc(date(d.asOf))+'</strong></section></div><h2>연구용 전략 결과</h2><p>기존 r14 분석 기준 · 기술 등급은 미보정 연구 결과이며 매매 신호가 아닙니다.</p>'+d.rows.map(r=>'<section><h3>'+esc(r.name)+' · '+esc(r.symbol)+'</h3><p>데이터 상태: '+esc(r.dataStatus)+'</p><div class="grid">'+r.branches.map(b=>'<div class="result"><b>'+labels[b.kind]+'</b><p>'+esc(b.state)+'</p><strong>'+esc(b.grade==='BPLUS'?'B+':b.grade)+'</strong><small> 진입 차단</small></div>').join('')+'</div></section>').join('')+'<p>실행 ID: '+esc(d.runId)+'</p>':'<section><h2>결과 연결 대기</h2><p>확인되지 않은 데이터를 정상 결과 또는 0건으로 표시하지 않습니다.</p><p>상태: '+esc(result.reason)+'</p></section>';
  return body('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DARK LAB 통합 연결 시험</title><style>:root{color-scheme:dark}body{background:#0b101a;color:#e9eef8;font:15px/1.6 system-ui,sans-serif;margin:0}main{max-width:920px;padding:24px 15px;margin:auto}header{color:#76e3ca;font-weight:800;letter-spacing:.12em}h1{font-size:clamp(25px,6vw,36px);margin:10px 0}h2{font-size:19px}p,small{color:#a4b1c6}strong{display:block;font-size:20px;color:#76e3ca}section{background:#141d2c;border:1px solid #283449;border-radius:12px;padding:14px;margin:8px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:8px}.result{background:#0b101a;border-radius:8px;padding:10px}.note{color:#f4cf86}a{color:#76e3ca}</style></head><body><main><header>DARK LAB · READ-ONLY</header><h1>다크 트레이딩 연구소</h1><p>빗썸 → GitHub 검색기 → Cloudflare 결과 표시 연결 시험</p>'+inner+'<p>자동검색 · 주문 · 알림 비활성</p><p><a href="/api/integration-result">연결 결과 JSON</a> · <a href="/dashboard">새로고침</a></p></main></body></html>',d?200:503,'text/html; charset=utf-8');
 }};
}
export default createDashboard();
