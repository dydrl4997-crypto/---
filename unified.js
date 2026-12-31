'use strict';
const $=id=>document.getElementById(id);
const K={PULLBACK:'눌림목',SURGE_PULLBACK:'급등 후 눌림목',REBOUND:'기술적 반등',BREAKOUT:'돌파매매',MOMENTUM:'급등 초입'};
const G={A:'A',B:'B',BMINUS:'B-',C:'C'};
const STATUS={SETUP_CONFIRMED:'전략 충족',WAIT_CONFIRMATION:'상승 확정봉 대기',OBSERVATION_ONLY:'관찰만',RECHECK_REQUIRED:'재검증 필요',LIQUIDITY_FILTER:'거래대금 기준 미달/미확인',EARLY_WATCH:'조기 추적',REVIEW:'연구 검토',RISK_BLOCKED:'위험 보류',CONFIRMATION_PENDING:'추가 확인',TRACK:'관찰',OBSERVE:'초기 관찰',NO_SETUP:'조건 미충족',DATA_UNVERIFIED:'데이터 미확인',INVALIDATED:'무효화',OBSERVATION_UNRATED:'조건 관찰',PATTERN_OBSERVED:'패턴 관찰',WAIT_NEW_SCAN:'새 검색 대기',HISTORICAL_WARNING_UNVERIFIED:'경고 미확인'};
const DATA={OK:'정상',PARTIAL:'부분 검증',INVALID:'미확인'},rank={A:4,B:3,BMINUS:2,C:1};
const n=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=String(text);if(cls)x.className=cls;return x;},p=(parent,text,cls)=>parent.append(n('p',text,cls));
const dt=x=>Number.isSafeInteger(x)?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'medium'}).format(x):'미확인';
const fmt=x=>typeof x==='number'&&Number.isFinite(x)?x.toLocaleString('ko-KR',{maximumSignificantDigits:8}):'미확인';
const age=m=>Math.max(0,Math.floor((Date.now()-m.asOf)/60000)),stale=m=>Date.now()>=m.asOf+900000;
let data=null,mode='all',page=0,busy=false,failed=false;
function metric(id,m,label){const el=$(id);el.replaceChildren(n('small',label));if(!m){el.append(n('strong','대기','warn'));p(el,'연결된 검증 결과 없음','small');return;}el.append(n('strong',m.scope+'종목'));p(el,dt(m.asOf)+' 기준','small');p(el,age(m)+'분 경과 · '+(stale(m)?'과거 결과':'최근 확정봉'),stale(m)?'warn':'ok');if(m.quality)p(el,'정상 '+(m.quality.OK??'미확인')+' / 부분 '+(m.quality.PARTIAL??'미확인')+' / 미확인 '+(m.quality.INVALID??'미확인'),'small');if(m.counts)p(el,'A '+(m.counts.A??0)+' · B '+(m.counts.B??0)+' · B- '+(m.counts.BMINUS??0),'small');if(!m.fullMarketCoverage)p(el,'전수 기준 '+dt(m.baselineAsOf),'small');else if(Number.isInteger(m.universe))p(el,'전수 범위 '+m.universe+'종목 · 시세 확인 '+(m.fresh??'미확인'),'small');}
function details(parent,title){const d=n('details');d.append(n('summary',title));parent.append(d);return d;}
function branchBlock(parent,b){
 const a=n('div',undefined,'branch'),head=n('div',undefined,'row');
 head.append(n('strong',K[b.kind]),n('span',(G[b.grade]??'미등급')+' · '+(STATUS[b.status]??b.status??'미확인'),'tag grade-'+b.grade));a.append(head);
 p(a,'최초 '+(G[b.firstGrade]??'미등급')+' → 해당 검색 유효 '+(G[b.validGrade]??'미등급'),'small');
 if(b.confirmationFrame)p(a,'확정 '+b.confirmationFrame+' · 검색 시점 '+fmt(b.ageMinutes)+'분 경과','small');
 if(b.coreQuality)p(a,'최근 필수봉 '+({REAL:'실제봉 확인',CONFIRMED_NO_TRADE_OBSERVATION:'정상 미체결 포함 · 관찰만'}[b.coreQuality]??'미확인'),'small');
 if(b.minute)p(a,'15분 + 1분봉 '+(b.minute.status==='RECONCILED'?'일치 검증':'재확인 대기'),'small');
 if(b.scoreConflict)p(a,'점수와 등급 불일치 · 추가 검증','warn');
 if(b.plan)p(a,'연구 기준 '+fmt(b.plan.referenceEntry)+' · 손절 '+fmt(b.plan.stopTrigger)+' · 목표 '+fmt(b.plan.target1)+' · 순손익비 '+fmt(b.plan.netRR),'small');
 if(b.reason)p(a,b.reason,'small');if(Array.isArray(b.patterns)&&b.patterns.length)p(a,b.patterns.join(' · '),'small');
 parent.append(a);
}
function updateStamp(el){const m={asOf:Number(el.dataset.stamp)};el.textContent=el.dataset.label+' · '+dt(m.asOf)+' · '+(stale(m)?'과거 결과 · 현재 신호 아님':'최근 확정봉 연구 결과');el.className=stale(m)?'warn':'ok';}
function sourceBlock(parent,r,m,label,filtered=null){
 const box=n('div');const stamp=n('p');stamp.dataset.stamp=String(m.asOf);stamp.dataset.label=label;box.append(stamp);updateStamp(stamp);
 p(box,'전체 이력 '+(DATA[r.dataStatus]??'미확인')+' · 시세 '+(r.quoteStatus==='FRESH'?'확인':r.quoteStatus==='STALE'?'지연':'미확인'),'small');
 const o=r.observedTurnover24h;
 if(typeof r.turnover24h==='number')p(box,'24h 거래대금 '+fmt(r.turnover24h/1e8)+'억','small');
 else if(o&&typeof o.value==='number'&&o.entryAllowed===false)p(box,'거래소 조회 대금 '+fmt(o.value/1e8)+'억 · '+dt(o.observedAt)+' · 시세 지연','warn');
 else p(box,'거래대금 미확인','small');
 if(!r.approved)p(box,'승인된 5개 전략 등급 확인 불가 · 원본 상세 확인','warn');
 else {
  const selected=filtered??r.branches;
  const graded=selected.filter(b=>b.grade);for(const b of graded)branchBlock(box,b);
  const rest=selected.filter(b=>!b.grade);if(rest.length){const d=details(box,rest.length+'개 미등급 전략 · 상세');for(const b of rest)branchBlock(d,b);}
 }
 const d=details(box,'데이터 품질 · 체결 · 보조지표'),x=r.detail??{};
 p(d,'실제 체결 '+(x.flowStatus==='RECONCILED_SUMMARY'?'일치 확인':'재확인 대기')+' · BTC 상대강도 '+fmt(x.relative?.relative1hPP)+'%p','small');
 for(const [tf,f] of Object.entries(x.frames??{}))p(d,tf+' · 실제 '+fmt(f.real)+' / 미체결 '+fmt(f.noTrade)+' / 미확인 '+fmt(f.unknown),'small');
 if(x.geometry)p(d,'지지 '+fmt(x.geometry.support)+' · 저항 '+fmt(x.geometry.resistance)+(x.geometry.supportLoss?' · 지지 붕괴':x.geometry.reclaim?' · 재탈환':''),'small');
 for(const [tf,v] of Object.entries(x.indicators??{}))if(Array.isArray(v)&&v.length===14)p(d,tf+' · MA20 '+fmt(v[7])+' · MA60 '+fmt(v[8])+' · MA180 '+fmt(v[9])+' · RSI '+fmt(v[10])+' · MACD '+fmt(v[11])+' · 거래량 MA20 '+fmt(v[12]),'small');
 if(Array.isArray(x.divergences)&&x.divergences.length)p(d,'확정 다이버전스 '+x.divergences.map(v=>v.tf+' '+(v.side==='bull'?'상승':v.side==='bear'?'하락':'미확인')).join(' · ')+' (보조)','small');
 if(x.gapPolicy)p(d,'미체결 근거 '+fmt(x.gapPolicy.NO_TRADE_SUPPORTED)+' · 미확인 '+fmt(x.gapPolicy.UNKNOWN),'small');
 parent.append(box);
}
function updateStatus(){if(!data)return;
 $('status').textContent=(failed?'새 결과 연결 실패 · 이전 결과 보존 · 현재 신호 아님\n':'')+(stale(data.full)?'전수 기준 지연 · 과거 결과. ':'전수 최근 확정봉 결과. ')+(data.track?(stale(data.track)?'집중 추적 지연 · 과거 결과.':'집중 추적 최근 확정봉 결과.'):'새 전수 기준의 집중 추적 결과 대기.')+'\n집중 추적 미포함 종목은 재검증되지 않았습니다. 실시간 진입 신호가 아닙니다.';
 $('status').className='notice '+(failed||stale(data.full)||!data.track||stale(data.track)?'warn':'ok');
}
function render(){
 if(!data)return;metric('full',data.full,'전수 정밀검색');metric('track',data.track,'집중 추적');
 updateStatus();
 const q=$('query').value.trim().toLowerCase(),k=$('kind').value,g=$('grade').value,l=$('liq').value;
 const items=[];for(const r of data.rows){
  const use=mode==='full'?'full':mode==='track'?'track':r.track?'track':'full',s=r[use],m=data[use];if(!s||!m)continue;
  if(q&&!(s.name+' '+s.symbol).toLowerCase().includes(q))continue;if(l==='HIGH'&&(!(typeof s.turnover24h==='number')||s.turnover24h<3e8))continue;
  const bs=s.branches.filter(b=>(k==='ALL'||b.kind===k)&&(g==='ALL'||g==='CAND'&&b.grade||g==='NONE'&&!b.grade||g===b.grade));
  if(!bs.length&&!(g==='ALL'&&k==='ALL'&&!s.approved))continue;
  items.push({r,use,s,m,bs,rank:Math.max(0,...bs.map(b=>rank[b.grade]??0))});
 }
 items.sort((a,b)=>b.rank-a.rank||b.m.asOf-a.m.asOf||a.s.symbol.localeCompare(b.s.symbol));
 const total=Math.max(1,Math.ceil(items.length/20));page=Math.max(0,Math.min(page,total-1));$('matches').textContent=items.length+'종목 · '+(mode==='all'?'종목 중복 제거 · 최신 추적 우선, 미추적은 전수 기준':mode==='full'?'전수 기준':'집중 추적 범위');
 const rows=$('rows');rows.replaceChildren();for(const {r,use,s,m,bs} of items.slice(page*20,(page+1)*20)){
  const c=n('article',undefined,'coin'),h=n('div',undefined,'row');h.append(n('h3',s.name+' ('+s.symbol.replace(/^KRW-/,'')+')'),n('span',use==='track'?'집중 추적':'전수 기준','tag'));c.append(h);
  if(mode==='all'&&use==='full')p(c,'현재 집중 추적에서 미확인 · 전수 당시 상태만 표시','warn');
  sourceBlock(c,s,m,use==='track'?'집중 추적':'전수검색',bs);
  if(mode==='all'&&r.full&&r.track){const hist=details(c,'이전 전수 결과 비교 (등급 합산 없음)');sourceBlock(hist,r.full,data.full,'이전 전수검색');}
  rows.append(c);
 }
 if(!items.length)p(rows,'필터에 일치하는 검증 결과 없음. 미등급 포함 또는 원본 상세를 확인하세요.');
 $('page').textContent=(page+1)+' / '+total;$('prev').disabled=page===0;$('next').disabled=page>=total-1;
}
async function load(){
 if(busy)return;busy=true;$('reload').disabled=true;
 try{const r=await fetch('/api/unified',{cache:'no-store'});if(!r.ok)throw Error('HTTP');const d=await r.json();if(d.schema!=='dark-unified-read-v1'||d.entryAllowed!==false||d.ordersEnabled!==false||d.alertsEnabled!==false||!d.full||!Array.isArray(d.rows)||new Set(d.rows.map(v=>v.symbol)).size!==d.rows.length||d.track&&(d.track.baselineAsOf!==d.full.asOf||d.track.asOf<=d.full.asOf))throw Error('SCHEMA');data=d;failed=false;render();}catch{failed=true;if(data)render();else $('status').textContent='검증된 결과 연결 대기 · 원본 상세를 확인하세요.';}finally{busy=false;$('reload').disabled=false;}
}
for(const b of document.querySelectorAll('[data-mode]'))b.addEventListener('click',()=>{mode=b.dataset.mode;for(const x of document.querySelectorAll('[data-mode]'))x.setAttribute('aria-pressed',String(x===b));page=0;render();});
for(const id of ['query','kind','grade','liq'])$(id).addEventListener(id==='query'?'input':'change',()=>{page=0;render();});
$('prev').addEventListener('click',()=>{page--;render();});$('next').addEventListener('click',()=>{page++;render();});$('reload').addEventListener('click',load);load();
setInterval(()=>{if(document.visibilityState==='visible'&&!document.querySelector('details[open]'))load();},120000);
setInterval(()=>{if(data){metric('full',data.full,'전수 정밀검색');metric('track',data.track,'집중 추적');updateStatus();for(const el of document.querySelectorAll('[data-stamp]'))updateStamp(el);}},30000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!document.querySelector('details[open]'))load();});
