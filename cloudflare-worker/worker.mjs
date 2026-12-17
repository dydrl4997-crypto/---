import { createMinutePilotReader } from './trade-reconcile.mjs';
import { MARKETS, createSampleReader } from './market-sample.mjs';
const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });
}
const VERSION = '0.2.7';
// Temporary one-shot public diagnostics. After cutoff, no additional upstream calls.
const MINUTE_PILOT_DEADLINE = 1797477601654;
const MARKET_NAMES = {'KRW-BTC':'비트코인 (BTC)','KRW-ETH':'이더리움 (ETH)','KRW-SOL':'솔라나 (SOL)'};
const formatTime = d => new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'medium'}).format(d);
const formatPrice = n => new Intl.NumberFormat('ko-KR',{maximumFractionDigits:8}).format(n)+'원';
export async function readTicker(fetcher = fetch, now = Date.now()) {
  const markets = ['KRW-BTC','KRW-ETH','KRW-SOL'];
  const failed = (reason, detail={}) => ({status:'unavailable',reason,quotes:[],...detail});
  let response;
  try {
    response = await fetcher('https://api.bithumb.com/v1/ticker?markets=KRW-BTC%2CKRW-ETH%2CKRW-SOL', {headers:{accept:'application/json','cache-control':'no-cache'}, redirect:'manual',signal:AbortSignal.timeout(5000)});
  } catch (e) { return failed(e?.name==='TimeoutError'||e?.name==='AbortError'?'FETCH_TIMEOUT':'FETCH_ERROR'); }
  if(response.status>=300 && response.status<400) return failed('UPSTREAM_REDIRECT');
  if (!response.ok) return failed('HTTP_'+response.status);
  let rows;
  try { rows=await response.json(); } catch { return failed('INVALID_JSON'); }
  if (!Array.isArray(rows) || rows.length !== markets.length) return failed('INVALID_MARKET_COUNT');
  const quotes=[];
  for(const market of markets){
    const matches=rows.filter(x=>x && x.market===market);
    if(matches.length!==1) return failed('MISSING_OR_DUPLICATE_MARKET',{market});
    const x=matches[0];
    if(!Number.isFinite(x.trade_price)||x.trade_price<=0) return failed('INVALID_PRICE',{market});
    if(!Number.isFinite(x.timestamp)) return failed('INVALID_TIMESTAMP',{market});
    const ageSeconds=Math.floor((now-x.timestamp)/1000);
    if(x.timestamp>now+60000) return failed('FUTURE_TIMESTAMP',{market,age_seconds:ageSeconds});
    if(now-x.timestamp>120000) return failed('STALE_TIMESTAMP',{market,age_seconds:ageSeconds});
    quotes.push({market,price:x.trade_price,timestamp:x.timestamp});
  }
  return {status:'ok',source:'Bithumb public ticker',quotes};
}

// Per-isolate brief reuse; this is not persistent storage or a guaranteed global cache.
export function createTickerReader(fetcher = fetch, clock = Date.now) {
  let entry;
  return async function () {
    const now=clock();
    if(entry && now<entry.until && (entry.value.status!=='ok' || entry.value.quotes.every(q=>now-q.timestamp<=120000))) return entry.value;
    // Do not share in-flight fetches across Cloudflare request contexts.
    const value=await readTicker(fetcher,now);
    entry={value,until:clock()+(value.status==='ok'?15000:30000)};
    return value;
  };
}
function dashboard(now, ticker) {
  const kst = formatTime(now);
  const ready = ticker.status==='ok';
  const quoteCards = ready ? ticker.quotes.map(q=>'<section class="panel"><h3>'+MARKET_NAMES[q.market]+'</h3><div class="value">'+formatPrice(q.price)+'</div><p>데이터 시각 '+formatTime(q.timestamp)+' KST</p></section>').join('') : Object.values(MARKET_NAMES).map(name=>'<section class="panel"><h3>'+name+'</h3><div class="value warn">미확인</div><p>유효한 최신 시세를 받지 못함</p></section>').join('');
  const tickerStatus = ready ? '시세 수신 정상' : '시세 미확인';
  const tickerClass = ready ? 'ok' : 'warn';
  const safeReason = !ready && typeof ticker.reason==='string' && /^[A-Z0-9_]+$/.test(ticker.reason)?ticker.reason:'UNKNOWN';
  const diagnosis = ready?'':('<p>조회 상태: '+safeReason+(MARKET_NAMES[ticker.market]?' · '+MARKET_NAMES[ticker.market]:'')+(Number.isFinite(ticker.age_seconds)?' · '+ticker.age_seconds+'초 차이':'')+'</p>');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DARK | 다크 트레이딩 연구소</title><style>
:root{color-scheme:dark;--bg:#0b101a;--panel:#141d2c;--line:#283449;--text:#e9eef8;--muted:#a4b1c6;--accent:#76e3ca}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.6 system-ui,sans-serif}main{max-width:980px;margin:auto;padding:24px 16px 48px}header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.brand{font-weight:900;letter-spacing:.18em;color:var(--accent);font-size:25px}h1{font-size:clamp(24px,5vw,38px);margin:18px 0 4px}h2{font-size:18px;margin:28px 0 10px}h3{font-size:16px;margin:0 0 8px}p{margin:6px 0;color:var(--muted)}.badge{display:inline-block;border:1px solid var(--line);border-radius:99px;padding:4px 10px;font-size:12px;color:var(--muted)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px}.panel{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:17px}.value{font-size:22px;font-weight:800;margin:5px 0}.ok{color:var(--accent)}.warn{color:#f4cf86}.notice{border-left:3px solid #f4cf86;padding-left:14px;margin:20px 0}.nav{display:flex;flex-wrap:wrap;gap:8px}a{color:var(--accent);text-decoration:none;border:1px solid var(--line);border-radius:9px;padding:9px 12px;display:inline-block}a:focus-visible{outline:2px solid var(--accent)}footer{margin-top:30px;color:var(--muted);font-size:12px}small{color:var(--muted)}
</style></head><body><main><header><span class="brand">DARK LAB</span><span class="badge">READ-ONLY · v${VERSION}</span></header><h1>다크 트레이딩 연구소</h1><p>빗썸 원화 현물시장 · 모바일 연구 대시보드</p><div class="notice"><strong>시험 운영 화면</strong><p>빗썸 공개 시세 3종목을 요청 시 조회합니다. 시세 조회와 검색기·저장소 연결은 별개이며 후보, 등급 및 매매 신호는 아직 표시하지 않습니다.</p></div><div class="nav"><a href="#market">시장 분석</a><a href="#scanner">검색기</a><a href="#risk">매도·위험관리</a><a href="#data">데이터 검증</a><a href="/health">서버 상태 JSON</a><a href="/api/ticker">빗썸 시세 연결 시험</a></div><h2 id="market">시장 분석</h2><div class="grid"><section class="panel"><small>서버 응답</small><div class="value ok">응답 정상</div><p>${kst} KST · 요청 시각</p></section><section class="panel"><small>시장 데이터 · 시세 시험</small><div class="value ${tickerClass}">${tickerStatus}</div><p>장세 · 주도주 분석 미연결</p></section><section class="panel"><small>유효 후보</small><div class="value">미확인</div><p>0건으로 간주하지 않음</p></section></div><h2>빗썸 원화 시세</h2><p>거래소 데이터 생성 시각 기준 · 자동 갱신 없음</p>${diagnosis}<div class="grid">${quoteCards}</div><p><a href="/dashboard">시세 새로고침</a></p><h2 id="scanner">전략 검색기</h2><div class="grid"><section class="panel"><h3>눌림목</h3><span class="badge">연결 대기</span><p>일반 · 급등 후 2차 상승 / 1시간 구조, 15분 확정</p></section><section class="panel"><h3>기술적 반등</h3><span class="badge">연결 대기</span><p>1시간·4시간 검증 / 거래량·상단 저항</p></section><section class="panel"><h3>급등 초입 · 돌파</h3><span class="badge">연결 대기</span><p>조기 발견과 실제 진입 분리</p></section><section class="panel"><h3>변동성 확대 · 00:15 강세 눌림</h3><span class="badge">연결 대기</span><p>상승·하락 변동성 및 강세 이력 확인</p></section></div><section class="panel" style="margin-top:12px"><h3>등급 및 진입 상태</h3><p>A · B+ · B · C / 최초 발견과 현재 유효 등급 분리. 현재는 분석 보류. 다이버전스는 보조 검증으로 사용.</p></section><h2 id="risk">매도 · 위험관리</h2><div class="grid"><section class="panel"><h3>손절 · 무효화</h3><p>손절가·목표가·구조 훼손 확인 / 데이터 미연결</p></section><section class="panel"><h3>익절 · 추적 · 시간 손절</h3><p>분할 익절 및 청산 검토 / 데이터 미연결</p></section><section class="panel"><h3>주문 · 알림</h3><div class="value warn">비활성</div><p>이 홈페이지는 주문을 실행하거나 알림을 전송하지 않음</p></section></div><h2 id="data">데이터 · 독립 검증</h2><div class="grid"><section class="panel"><h3>실시간 · 과거 데이터</h3><p>시세 3종목 조회 시험 · 캔들·체결·공백 분류 연결 대기</p></section><section class="panel"><h3>백테스트 · 복구</h3><p>검증 결과·실행 ID·표본 / 이 화면에서 미확인</p></section></div><footer>연구용 · 실제 매매 시스템과 분리 · 서버 상태는 데이터 품질이나 수익성을 보증하지 않습니다.</footer></main></body></html>`;
}
export function createWorker(tickerReader = createTickerReader(), sampleReader = createSampleReader(), minuteReader = createMinutePilotReader(), clock = Date.now, deadline = MINUTE_PILOT_DEADLINE) {
 return {
  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    if (!['/', '/health', '/dashboard', '/api/ticker', '/api/market-sample', '/api/minute-reconcile'].includes(pathname)) return json({ error: 'NOT_FOUND' }, 404);
    if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { allow: 'GET' });
    if (pathname === '/api/minute-reconcile') {
      const market=searchParams.get('market');
      if(!MARKETS.includes(market)||searchParams.getAll('market').length!==1) return json({error:'INVALID_MARKET',allowed:MARKETS},400);
      if(clock()>=deadline)return json({error:'PILOT_WINDOW_CLOSED',scanner_ready:false},410);
      const result=await minuteReader(market);
      return json(result,result.status==='UNKNOWN'?503:200);
    }
    if (pathname === '/api/market-sample') {
      const market=searchParams.get('market');
      if(!MARKETS.includes(market)||searchParams.getAll('market').length!==1) return json({error:'INVALID_MARKET',allowed:MARKETS},400);
      const result=await sampleReader(market);
      return json(result,result.status==='sample_ok'?200:503);
    }
    if (pathname === '/api/ticker') { const result = await tickerReader(); return json(result, result.status === 'ok' ? 200 : 503); }
    if (pathname === '/dashboard') return new Response(dashboard(new Date(), await tickerReader()), { headers: { ...headers, 'content-type':'text/html; charset=utf-8', 'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'referrer-policy':'no-referrer' } });
    return json({ service: 'dark-trading-lab', version: VERSION, status: 'ok', stage: 'connectivity-pilot', market_data: 'not_connected', ticker: 'on_demand_pilot', candle_trade_sample: 'on_demand_pilot', minute_reconciliation: clock()<deadline?'temporary_pilot':'pilot_closed', minute_pilot_until: new Date(deadline).toISOString(), trading: 'disabled', checked_at: new Date().toISOString() });
  }
};
}
export default createWorker();
