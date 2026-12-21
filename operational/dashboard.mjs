// Operational scanner reader; no secrets, writes, trading or scan invocation.
const ROOT='https://raw.githubusercontent.com/dydrl4997-crypto/---/dark-live-integration-once/';
const API='https://api.github.com/repos/dydrl4997-crypto/---/contents/';
const BRANCH='?ref=dark-live-integration-once';
const PATH='operational/latest.json';
const ATTEMPT_PATH='operational/attempt-status.json';
const SAMPLE='live-integration/latest.json';
const KINDS={PULLBACK:'눌림목',REBOUND:'기술적 반등',MOMENTUM:'급등 초입'};
const GRADES=['A','BPLUS','B','C',null];
const STATE={UNVERIFIED:'미검증',REVIEW_SHADOW:'연구 검토',PREPARING:'준비 중',WATCH:'관찰',DISCOVERED:'초기 발견',WATCH_RISK:'위험 관찰',WATCH_RECLAIM:'지지 재탈환 관찰',READY:'진입 연구 준비',BLOCKED:'보류',EXCLUDED:'제외',INVALID:'미검증',NO_SETUP:'조건 미충족',WATCH_SHADOW:'관찰',EXIT_SHADOW:'종료 검토'};
const DATA={OK:'정상',QUALIFIED:'조건부 검증',RECOVERED:'복구 확인',PARTIAL:'부분 검증',INVALID:'미검증'};
const esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=x=>Number.isSafeInteger(x)&&x>=0;
const at=x=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'medium'}).format(x);
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"};
const response=(s,status=200,json=false)=>new Response(json?JSON.stringify(s):s,{status,headers:{...headers,'content-type':json?'application/json; charset=utf-8':'text/html; charset=utf-8'}});
export function validate(d,now,sample=false){
 const validSchema=sample?d?.schema==='dark-live-integration-v1'&&d.mode==='LIVE_SAMPLE_RESEARCH'&&d.fullMarketAnalysis===false:d?.schema==='dark-live-operational-v1'&&d.mode==='LIVE_FULL_RESEARCH'&&d.fullMarketAnalysis===true&&d.primaryCompleted===d.detailScope&&d.detailScope===d.tickerUniverse;
 if(!validSchema||d.source!=='BITHUMB_PUBLIC_REST'||d.scanner_ready!==false||d.entryAllowed!==false||d.ordersEnabled!==false||d.alertsEnabled!==false||!/^\d+$/.test(String(d.runId))||!n(d.asOf)||d.asOf%900000||!n(d.finishedAt)||d.finishedAt<d.asOf||d.finishedAt>=d.asOf+900000||d.finishedAt>now+60000||!n(d.tickerUniverse)||d.tickerCoverage!==d.tickerUniverse||!n(d.detailScope)||d.detailScope<1||d.detailScope>d.tickerUniverse||d.detailScope>2000||!n(d.valid)||!n(d.partial)||!n(d.invalid)||d.valid+d.partial+d.invalid!==d.detailScope||!['OK','PARTIAL'].includes(d.sourceStatus)||!Array.isArray(d.rows)||d.rows.length!==d.detailScope||new Set(d.rows.map(x=>x?.symbol)).size!==d.rows.length)return false;
 return d.rows.every(r=>r&&/^KRW-[A-Z0-9]+$/.test(r.symbol)&&typeof r.name==='string'&&r.name.length<=80&&typeof r.dataStatus==='string'&&Array.isArray(r.branches)&&r.branches.length===3&&new Set(r.branches.map(x=>x?.kind)).size===3&&r.branches.every(b=>b&&Object.hasOwn(KINDS,b.kind)&&GRADES.includes(b.grade)&&b.entryAllowed===false&&b.mode==='RESEARCH_ONLY'&&(b.score===null||Number.isFinite(b.score)&&b.score>=0&&b.score<=100)&&typeof b.state==='string'));
}
const style=':root{color-scheme:dark;--bg:#0b1220;--panel:#131f30;--line:#26374b;--fg:#eaf0f9;--mute:#99a9be;--accent:#68decb}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,sans-serif}main{max-width:1000px;padding:26px 16px 50px;margin:auto}header{display:flex;align-items:center;justify-content:space-between;color:var(--accent);font-weight:750;letter-spacing:.1em}header span{font-size:12px;color:var(--mute);letter-spacing:0}h1{font-size:clamp(26px,6vw,38px);margin:18px 0 0;letter-spacing:-.05em}h2{font-size:19px;margin:26px 0 10px}p,small{color:var(--mute)}.status{border:1px solid var(--line);background:var(--panel);padding:12px 15px;border-radius:10px;margin:18px 0;color:#f5cf83}.fresh{color:var(--accent)}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:9px}.stat,.coin{border:1px solid var(--line);background:var(--panel);border-radius:12px;padding:13px}.stat strong{display:block;font-size:23px;color:var(--accent);letter-spacing:-.04em}.stat small{font-size:12px}form{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:8px;margin:14px 0}input,select,button{font:inherit;color:var(--fg);background:#101b2c;border:1px solid var(--line);padding:10px;border-radius:8px;min-width:0}button{background:var(--accent);color:#092b27;font-weight:bold;cursor:pointer}.coin{margin:8px 0}.coinhead{display:flex;justify-content:space-between;align-items:center;gap:8px}.coin h3{margin:0;font-size:17px}.coinhead small{display:block}.branches{display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:8px;margin-top:8px}.branch{background:#0b1423;border-radius:8px;padding:10px}.branch b{font-size:13px}.branch strong{display:block;font-size:21px;color:var(--accent)}.branch p{margin:3px 0;font-size:12px}.branch .no{color:var(--mute)}a{color:#75dfd1;text-decoration:none}a:hover{text-decoration:underline}.pager{display:flex;gap:20px;align-items:center;justify-content:center;margin:20px 0}.note{font-size:12px}.links{display:flex;flex-wrap:wrap;gap:16px}footer{border-top:1px solid var(--line);margin-top:25px;padding-top:12px;font-size:12px;color:var(--mute)}@media(max-width:560px){form{grid-template-columns:1fr 1fr}form input{grid-column:1/-1}form button{grid-column:1/-1}.stats{grid-template-columns:1fr 1fr}.branches{grid-template-columns:repeat(3,minmax(0,1fr))}.branch{padding:8px}}';
const layout=(body)=>'<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>다크 트레이딩 연구소 · 검색기</title><style>'+style+'</style></head><body><main><header>DARK LAB <span>읽기 전용 연구 검색기</span></header><h1>다크 트레이딩 연구소</h1>'+body+'<footer><div class="links"><a href="/dashboard">검색기</a><a href="/sample">초기 연결 시험</a><a href="/api/integration-result">검색 데이터 JSON</a><a href="https://github.com/dydrl4997-crypto/---/actions">실행 내역</a></div><p>연구용 후보 · 주문/알림 미활성 · 15분 예약 검색 설정(지연 가능) · 실제 진입 신호 아님</p></footer></main><script src="/dashboard.js" defer></script></body></html>';
function card(label,value){return '<div class="stat"><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>';}
const gradeName=g=>g==='BPLUS'?'B+':g||'미확인';
const phaseName=x=>({BALANCED_OBSERVED:'균형형 확인',SENSITIVE_ONLY:'민감형 관찰',NO_OBSERVATION:'조건 미충족',DATA_UNVERIFIED:'데이터 미확인'}[x]||'미확인');
const obsStatus=x=>({RAW_RECONCILED:'실제 체결 일치',BAR_ONLY:'캔들 확보·체결 미확인',NO_TRADE_BRACKETED:'미체결 교차 확인',UNKNOWN:'미확인'}[x]||'미확인');
function branchDetails(b){
 const z=b.research;if(!z)return '';
 const p=z.plan,plan=p&&[p.referenceEntry,p.stopTrigger,p.target1,p.netRR].every(Number.isFinite)?'<p>연구 기준가 '+esc(p.referenceEntry)+' · 손절 '+esc(p.stopTrigger)+' · 목표 '+esc(p.target1)+' · 손익비 '+esc(p.netRR)+'</p>':'';
 const transition=z.transition==='UPGRADE'?'<p class="fresh">등급 상승</p>':z.transition==='DOWNGRADE'?'<p>등급 하락 · 보호 우선</p>':z.transition==='INVALIDATED'?'<p>조건 무효화</p>':'';
 return '<p>'+esc(phaseName(z.phase))+'</p><p>최초 '+esc(gradeName(z.firstGrade))+' · 현재 '+esc(gradeName(z.currentGrade))+'</p>'+transition+plan+(z.riskVeto?.length?'<p>위험 검토 보류 ('+esc(z.riskVeto.length)+')</p>':'');
}
function specialDetails(r){
 const x=r.special;if(!x&&!r.watch)return '';
 let a=[];
 if(x?.day7==='OBSERVED')a.push('당일 +7% 강세 이력: '+(x.surgeStage||x.day7State||'관찰'));
 if(x?.volatility==='UP'||x?.volatility==='DOWN')a.push('전일 변동성 확대 '+(x.volatility==='UP'?'상방':'하방')+' (장중 비교)');
 if(x?.divergences?.length)a.push('확정 다이버전스: '+x.divergences.map(t=>t.tf+' '+(t.side==='bull'?'상승':'하락')).join(' / '));
 if(r.watch)a.push(gradeName(r.watch.grade)+' 추적 · '+(r.watch.fiveMinute?obsStatus(r.watch.fiveMinute.status):'5분 관찰 대기'));
 if(r.primary?.status==='AMBIGUOUS')a.push('전략 복수 후보 · 보류');
 return a.length?'<p class="note">'+a.map(esc).join(' · ')+'</p>':'';
}
const ROUTE={...KINDS,BREAKOUT:'고점 돌파'};
const ASTATE={FIRST:'독립 전략 성립(연구)',SWITCH_RESEARCH:'전략 전환(연구)',REOBSERVED:'재관찰',UNCHANGED:'동일 전략',CONTINUITY_OBSERVE:'기존 구조 추적 · 재확정 대기',AMBIGUOUS_HOLD:'복수 후보 · 보류',TRANSITION_UNPROVEN:'전환 근거 부족',INVALIDATED:'기존 구조 무효화',RISK_BLOCKED:'위험 보류',SELL_PRESSURE_HOLD_REVIEW:'검증 체결 매도 우세 · 보류',OBSERVE_ONLY:'초기 관찰',UNVERIFIED:'데이터 미확인',NO_SETUP:'독립 조건 미충족'};
const ESTYLE={PROTECT_STRUCTURE_FAILURE:'구조 무효화·방어 검토',PROTECT_MULTIFRAME_WEAKNESS:'상위봉·체결 약화 방어 검토',SHORT_PROFIT_REVIEW_CONTEXT:'저항·수급 약화 · 단기 익절 연구',FIRST_RESISTANCE_TIME_REVIEW:'첫 저항·시간 조건 검토',STRUCTURE_TRAIL_REVIEW:'지지 유지·추적 익절 연구',BREAKOUT_TRAIL_REVIEW:'돌파 유지·추적 익절 연구',UNVERIFIED:'미확인',NO_POSITION_ACTION:'보유 입력 없음'};
function adaptiveValid(d){const a=d.adaptive;return a?.schema==='dark-adaptive-research-v1'&&a.asOf===d.asOf&&a.scope===d.detailScope&&a.mode==='RESEARCH_ONLY'&&a.positionInputStatus==='NO_POSITION_INPUT'&&['ordersEnabled','alertsEnabled','entryOverride','gradeOverride','performanceVerified'].every(k=>a[k]===false)&&d.rows.every(r=>r.adaptive?.positionAction==='NO_POSITION_INPUT');}
function adaptiveDetails(r){
 const a=r.adaptive;if(!a)return '';
 const ck=a.checkpoint0015,cohort=ck?.status==='TODAY_7PCT_COHORT'?' · 00:15 금일 +7% 강세 이력(연구)':ck?.status==='UNVERIFIED_TODAY_FIRST_BAR'?' · 00:15 금일 첫 확정봉 미확인':'';
 if(!a.current&&!a.activeRoute&&!a.observed?.length&&!['INVALIDATED','RISK_BLOCKED','SELL_PRESSURE_HOLD_REVIEW'].includes(a.status)&&!cohort)return '';
 const route=a.current?'현재 '+(ROUTE[a.current]||'미확인'):a.activeRoute?'이전 구조 추적 '+(ROUTE[a.activeRoute]||'미확인'):'현재 전략 보류';
 const from=a.transitionConfirmed?(' · '+(ROUTE[a.previous]||'이전 전략')+' → '+(ROUTE[a.current]||'미확인')):'';
 const veto=a.current?a.qualified?.[a.current]?.riskVeto?.length:0;
 return '<p class="note">'+esc(route+' · '+(ASTATE[a.status]||'미확인')+from+cohort)+'</p><p class="note">'+esc('매도 방식 연구: '+(ESTYLE[a.exitStyle]||'미확인')+(veto?' · 위험 검토 '+veto+'건':'')+' · 실제 보유/매도 신호 아님')+'</p>';
}
// Independent minimal diagnostic feed: no market results or permission flags.
const ATTEMPT_CODES={STATE_SIZE_LIMIT:'저장 상태 용량 초과',STATE_RAW_LIMIT:'원본 상태 용량 초과',BUNDLE_TEST_BUDGET_EXCEEDED:'분할 저장 용량 한도 초과',STATE_CHECKSUM_MISMATCH:'이전 저장본 무결성 실패',RESULT_EXPIRED:'검색 결과 게시 기한 초과',SCAN_FAILED:'검색 실행 실패',PUBLICATION_FAILED:'결과 게시 실패',UNKNOWN_FAILURE:'원인 미확인 실행 실패'};
export function validateAttempt(a,now){
 return a?.schema==='dark-attempt-status-v1'&&a.status==='FAILED'&&/^\d{1,30}$/.test(String(a.runId))&&n(a.slot)&&a.slot%900000===0&&n(a.observedAt)&&a.slot<=a.observedAt&&a.observedAt<=now+60000&&Object.hasOwn(ATTEMPT_CODES,a.code)&&['SCAN','STATE_SEAL','PUBLICATION','UNKNOWN'].includes(a.stage);
}
function attemptNote(result){
 const a=result.latestAttempt;if(!a)return '';
 return '<div class="status" role="status">'+esc('최근 확인된 검색 장애: '+ATTEMPT_CODES[a.code]+' · 실행 '+a.runId+' · '+at(a.observedAt)+' KST')+'<br>신규 게시 결과 아님 · 마지막 검증 결과만 표시합니다.</div>';
}
function render(d,result,url,sample){
 const adaptive=adaptiveValid(d);
 const q=(url.searchParams.get('q')||'').trim().slice(0,80),key=q.toLocaleLowerCase('ko-KR');
 const kind=Object.hasOwn(KINDS,url.searchParams.get('strategy'))?url.searchParams.get('strategy'):'ALL';
 const grade=['ALL','A','BPLUS','B','C','NONE'].includes(url.searchParams.get('grade'))?url.searchParams.get('grade'):'ALL';
 const liquidityAvailable=d.rows.some(r=>r.liquidity3e8===true||r.liquidity3e8===false);
 const liquidity=liquidityAvailable&&url.searchParams.get('liquidity')==='HIGH'?'HIGH':'ALL';
 const selected=b=>(kind==='ALL'||kind===b.kind)&&(grade==='ALL'||(grade==='NONE'?b.grade===null:b.grade===grade));
 const rank=b=>GRADES.indexOf(b.grade);
 const filtered=d.rows.filter(r=>(!key||[r.name,r.symbol].some(v=>v.toLocaleLowerCase('ko-KR').includes(key)))&&(liquidity==='ALL'||r.liquidity3e8===true)&&r.branches.some(selected)).sort((a,b)=>Math.min(...a.branches.filter(selected).map(rank))-Math.min(...b.branches.filter(selected).map(rank))||a.name.localeCompare(b.name,'ko'));
 const pages=Math.max(1,Math.ceil(filtered.length/30)),page=Math.min(pages,Math.max(1,parseInt(url.searchParams.get('page')||'1',10)||1));
 const href=i=>esc(url.pathname+'?'+new URLSearchParams({q,strategy:kind,grade,liquidity,page:String(i)}));
 const opt=(a,b,val)=>'<option value="'+esc(a)+'"'+(a===val?' selected':'')+'>'+esc(b)+'</option>';
 const form='<form action="'+esc(url.pathname)+'" method="get"><input name="q" aria-label="코인 검색" placeholder="한글명 또는 티커" value="'+esc(q)+'"><select name="strategy" aria-label="매매기법">'+opt('ALL','전체 매매기법',kind)+Object.entries(KINDS).map(([a,b])=>opt(a,b,kind)).join('')+'</select><select name="grade" aria-label="등급">'+[['ALL','전체 등급'],['A','A'],['BPLUS','B+'],['B','B'],['C','C'],['NONE','미확인']].map(([a,b])=>opt(a,b,grade)).join('')+'</select>'+(liquidityAvailable?'<select name="liquidity" aria-label="24시간 거래대금">'+opt('ALL','전체 거래대금',liquidity)+opt('HIGH','3억 원 이상',liquidity)+'</select>':'')+'<noscript><button type="submit">필터 적용</button></noscript></form>';
 const cards=filtered.slice((page-1)*30,page*30).map(r=>'<article class="coin"><div class="coinhead"><div><h3>'+esc(r.name)+'</h3><small>'+esc(r.symbol)+'</small></div><small>'+esc(DATA[r.dataStatus]||r.dataStatus)+'</small></div>'+specialDetails(r)+(adaptive?adaptiveDetails(r):'')+'<div class="branches">'+r.branches.filter(selected).map(b=>'<div class="branch"><b>'+esc(KINDS[b.kind])+'</b><strong>'+esc(b.grade==='BPLUS'?'B+':b.grade||'미확인')+'</strong><p>'+esc(STATE[b.state]||b.state)+'</p>'+branchDetails(b)+'<p class="no">진입 차단</p></div>').join('')+'</div></article>').join('');
 const summary='<div class="stats">'+card('전체 원화 시세',d.tickerCoverage+' / '+d.tickerUniverse)+card(sample?'표본 분석':'전체 상세 조회',d.detailScope+'개')+card('정상·조건부',d.valid)+card('부분·미검증',d.partial+d.invalid)+'</div>';
 const eventLabel=d.workflowEvent==='schedule'?'예약 자동검색':d.workflowEvent==='push'?'초기 자동 기동':d.workflowEvent==='workflow_dispatch'?'수동 실행':'이전 연구 실행';
 const extra=!(sample||!n(d.quoteRequested)||!n(d.quoteFresh))?' · 현재가 재확인 '+esc(d.quoteFresh)+' / '+esc(d.quoteRequested):'';
 const scheduled=sample?'':'<p class="note">예약 설정: 매시 01·16·31·46분 (KST, 지연 가능) · 최근 게시 방식: '+esc(eventLabel)+'</p>';
 const continuity=sample?'':d.stateReceipt&&d.continuity&&n(d.continuity.priorQueue)&&n(d.continuity.nextQueue)&&n(d.continuity.cacheHits)&&n(d.continuity.missedSlots)?'<p class="note">복구 상태: '+esc(d.continuity.mode==='RESTORED'?'이전 검증 저장본 이어받음':'기존 복구 목록 초기 연결')+' · 재검사 '+esc(d.continuity.priorQueue)+' → '+esc(d.continuity.nextQueue)+'건 · 재사용 프레임 '+esc(d.continuity.cacheHits)+'개 · 이전 기준 이후 미기록 슬롯 '+esc(d.continuity.missedSlots)+'개</p>':'<p class="note">이 검색 결과의 연속 저장 상태는 미확인입니다.</p>';
 const p1=d.p1&&d.p1.schema==='dark-p1-research-v1'&&d.p1.asOf===d.asOf?'<p class="note">민감형만 관찰 '+esc(d.p1.counts?.SENSITIVE_ONLY??0)+'분기 · 균형형 확인 '+esc(d.p1.counts?.BALANCED_OBSERVED??0)+'분기 · B/B+ 관찰 '+esc(d.p1.watchCandidates)+'종목 (5분 '+esc(d.p1.watchSelected)+'종목) · 연구용 등급 유지</p>':sample?'':'<p class="note">새 전략 추적 결과 연결 대기 · 기존 등급은 그대로 표시</p>';
 const adaptiveSummary=adaptive?'<p class="note">상황별 전략 전환 연구 '+esc(d.adaptive.switches?.length??0)+'건 · 신규 구조 '+esc(d.adaptive.counts?.FIRST??0)+'건 · 매도는 보유 입력 없음 · 실전 신호 아님</p>':sample?'':'<p class="note">상황별 전략 전환 결과 연결 대기</p>';
 const freshness=result.status==='RECENT_RUN'?'최근 확정봉 검색 결과':'이전 검색 결과 · 현재 신호 아님';
 return '<div id="summary"><p>'+esc(sample?'초기 연결 시험 · 제한된 표본':'빗썸 원화시장 · 확정봉 분석')+'</p><div class="status '+(result.status==='RECENT_RUN'&&!sample?'fresh':'')+'">'+esc((sample?'표본 · ':'')+freshness+(result.transport==='GITHUB_CONTENTS'?' · GitHub 대체 경로':' · GitHub 직접 조회'))+'</div>'+attemptNote(result)+summary+'<p class="note">데이터 기준 '+esc(at(d.asOf))+' KST · 실행 '+esc(d.runId)+' · '+esc(d.sourceStatus)+(sample?'':' · 조회 '+esc(d.requests)+'회 / 오류 '+esc(d.requestErrors)+'회 / '+esc(Math.round(d.elapsedMs/1000))+'초')+extra+'<br>조회 범위와 데이터 품질은 별도이며 미검증은 매수 후보가 아닙니다.</p>'+scheduled+continuity+p1+adaptiveSummary+'</div><h2>종목 및 전략 검색</h2>'+form+'<p id="refresh-state" role="status">필터 자동 적용 · 60초마다 최신 결과 확인</p><div id="results"><p>'+filtered.length+'종목 · '+page+' / '+pages+'페이지</p>'+(cards||'<p>검색 조건과 일치하는 종목이 없습니다.</p>')+'<div class="pager">'+(page>1?'<a href="'+href(page-1)+'">이전</a>':'')+'<span>'+page+' / '+pages+'</span>'+(page<pages?'<a href="'+href(page+1)+'">다음</a>':'')+'</div></div>';
}
const client=`(()=>{const form=document.querySelector('form'),status=document.getElementById('refresh-state');if(!form||!status)return;let serial=0,timer,controller;async function refresh(reset){const id=++serial;if(controller)controller.abort();controller=new AbortController();let u=new URL(location.href);if(reset){u.search=new URLSearchParams(new FormData(form));u.searchParams.delete('page');}status.textContent='최신 결과 확인 중…';try{const r=await fetch(u,{cache:'no-store',signal:controller.signal});if(!r.ok)throw Error('연결 오류');const html=new DOMParser().parseFromString(await r.text(),'text/html');if(id!==serial)return;const summary=html.querySelector('#summary'),results=html.querySelector('#results');if(!summary||!results)throw Error('검증 결과 없음');document.querySelector('#summary').replaceWith(summary);document.querySelector('#results').replaceWith(results);if(reset)history.replaceState(null,'',u);status.textContent='최신 결과 확인 '+new Date().toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul'})+' KST';}catch(e){if(id===serial&&e.name!=='AbortError')status.textContent='새 결과 확인 실패 · 이전 결과 유지 (현재 신호 아님)';}}form.addEventListener('submit',e=>{e.preventDefault();refresh(true)});form.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>refresh(true),300)});document.addEventListener('click',e=>{const a=e.target.closest('.pager a');if(a){e.preventDefault();history.replaceState(null,'',a.href);refresh(false)}});setInterval(()=>{if(!document.hidden)refresh(false)},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(false)});})();`;
export function createDashboard(fetcher=fetch,clock=Date.now){
 async function load(sample){
  const path=sample?SAMPLE:PATH,failures=[];let best=null;
  const version=String(Math.floor(clock()/60000));
  const rawUrl=ROOT+path+(sample?'':'?dark_refresh='+version);
  const apiUrl=API+path+BRANCH+(sample?'':'&dark_refresh='+version);
  for(const [u,transport] of [[rawUrl,'GITHUB_RAW'],[apiUrl,'GITHUB_CONTENTS']]){
   try{const res=await fetcher(u,{headers:{accept:transport==='GITHUB_RAW'?'application/json':'application/vnd.github.raw+json','user-agent':'DARK-LAB-integration','cache-control':'no-cache'},redirect:'follow',...(sample?{}:{cache:'no-store'}),signal:AbortSignal.timeout(6000)});
    if(!res.ok){failures.push(transport+'_HTTP_'+res.status);continue;}
    const raw=await res.text();if(raw.length>2100000){failures.push('REPORT_TOO_LARGE');continue;}
    let d=JSON.parse(raw);if(d.encoding==='base64'&&typeof d.content==='string')d=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(d.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));
    const now=clock();if(!validate(d,now,sample)){failures.push(transport+'_UNVERIFIED');continue;}
    const result={status:now>=d.asOf+900000?'HISTORICAL_RUN':'RECENT_RUN',transport,report:d};
    if(!best||d.asOf>best.report.asOf)best=result;
    if(sample||result.status==='RECENT_RUN')return best;
   }catch(e){failures.push(transport+'_'+(e?.name==='TimeoutError'?'TIMEOUT':'FETCH_OR_FORMAT_ERROR'));}
  }return best??{status:'UNAVAILABLE',failures};
 }
 async function loadAttempt(result){
  // Only a stale/missing report incurs one small raw read. No Contents API fallback.
  if(result.status==='RECENT_RUN')return null;
  try{
   const version=String(Math.floor(clock()/60000));
   const res=await fetcher(ROOT+ATTEMPT_PATH+'?dark_refresh='+version,{headers:{accept:'application/json','user-agent':'DARK-LAB-integration','cache-control':'no-cache'},cache:'no-store',signal:AbortSignal.timeout(2500)});
   if(!res.ok)return null;
   const raw=await res.text();if(raw.length>4096)return null;
   const a=JSON.parse(raw);if(!validateAttempt(a,clock()))return null;
   if(result.report&&(String(a.runId)===String(result.report.runId)||a.slot<result.report.asOf||a.observedAt<result.report.finishedAt))return null;
   return a;
  }catch{return null;}
 }
 return {async fetch(request){
  const u=new URL(request.url),p=u.pathname;
  if(request.method!=='GET')return response({error:'METHOD_NOT_ALLOWED'},405,true);
  if(p==='/dashboard.js')return new Response(client,{status:200,headers:{...headers,'content-type':'application/javascript; charset=utf-8'}});
  if(p==='/health')return response({status:'OK',mode:'READ_ONLY_RESEARCH',schedulerConfigured:true,scheduledMinutes:[1,16,31,46],ordersEnabled:false,alertsEnabled:false},200,true);
  if(!['/','/dashboard','/sample','/api/integration-result','/api/sample-result'].includes(p))return response({error:'NOT_FOUND'},404,true);
  const sample=p==='/sample'||p==='/api/sample-result',r=await load(sample);
  if(!sample){const a=await loadAttempt(r);if(a)r.latestAttempt=a;}
  if(p.startsWith('/api/'))return response(r,r.report?200:503,true);
  if(!r.report)return response(layout('<div class="status">검증된 '+(sample?'표본':'전체 시장')+' 결과 연결 대기</div><p>아직 이 범위의 검증된 결과를 불러오지 못했습니다. 결과 없음 또는 정상 작동으로 간주하지 않습니다.</p><p class="note">'+esc(r.failures.join(' / '))+'</p>'+attemptNote(r)+'<p><a href="/sample">초기 연결 시험 결과 보기</a></p>'),503);
  return response(layout(render(r.report,r,u,sample)));
 }};
}
export default createDashboard();
