# DARK — 실제 체결/상위봉 공백 교차 검증 및 독립 1m 증거 연결 (2027-01-02 KST)

## 계승 및 범위
- 부모 개발 커밋 31e1c3496700cf4b1803397dfab957e9573d1ed6. 기존 L01~L06, L13, P01, 고정 통합 순서 유지. 이전 결과 보고서 DARK-2027-01-02-HISTORICAL-TRADE-QUALITY.md는 별도 보존.
- 개발 후보(shadow), 원래 공개 피드/승인 등급/운영 일정/실거래/알림/비용 미변경. 기존 1m 요청과 L01 체결 재사용, 추가 API 없음.
- 원본 R8 DB SHA256 51de4f99112bc33b00a5e74ee65af8d31174889f27a2c8851d7fe56fcfdbc0db / SQLite quick_check OK / cutoff 2026-12-19 01:30 KST. 34 원본 페이지 해시와 순서, 페이지 내부 ID, 양의 체결 확인. 단일 페이지가 전후를 포함한 구간만, 중복 페이지 결합 안 함. 다른 페이지의 긍정 체결 증거도 점검. 사후 보존 자료 검증이므로 해당 시각 실시간 탐지와 다름.

## 실제 과거 공백 결과
- 2,560개 미체결 추정 슬롯 전수(26종목). 그 중 2,430(94.921875%)은 보존된 가장 가까운 확정 상위봉과 실제 15m 하위봉들의 OHLCV 및 거래대금 합계가 상대 공차 1e-9 이내 일치 동시에 원본 체결 구간 내 양의 tick 부재.
- 30m 870 / 1h 760 / 4h 800. 상위봉 128건 미보존, 전체 자식 범위 2건 부족; 불일치 또는 보존 페이지 내 해당 구간 양의 체결 0. 큰 parent로 작은 parent 불일치를 덮지 않음.
- 기존 76개 exact gap log: WAIT_PARENT_CLOSE 9/9, PARENT_NOT_STORED 32/67 교차 일치; 나머지 35개 상위봉 미보존. 이는 과거 재생 교차 일치이며 운영 큐 해결/삭제 아님.
- PARENT_AND_TAPE_CORROBORATED는 독립 1m 원본 검증과 구분. 기존 정책의 NO_TRADE_SUPPORTED를 신규 승급하지 않음. 정상 미체결 판단을 위한 추가 근거, 130개 미해결, 기존 진입 게이트 유지.
- 실제 원시 tick의 거래 분 단위 집계 기준 2,336개 15m 확정봉 내 35,040분 슬롯: 긍정 체결 5,024, 해당 페이지에 체결 없는 30,016. 분 단위 재집계 2,336/2,336 상위봉 OHLCV/거래대금(1e-9) 일치. 1m 캔들을 거래소에서 독립 수집한 것은 아님. 생성한 가상 캔들/검색기 주입 없음.

## 독립 1m 증거 보존 상태
- R8 DB: 1m 원본 없음. R8 state archive에도 15/30/60/240m 자료만 보존. 참고 보관 P01-29, V122-history-pilot DB, R18 zip, V111-gap-retest zip의 확인한 자료에는 동일 시각 독립 1m 원본 없음.
- P01-29 ZIP SHA256SUMS 39/39 일치. 실제 12/27 run 52072990719 full page 20 rows / 52117226142 track page 20 rows의 1m 요약(전략 중복 제거): 총 8 symbol-slot; RECONCILED 3(BTC, XRP, MAGMA), UNVERIFIED 5(ADA, HBAR, LINK, ONDO, VIRTUAL). 세 요약의 realMinutes=15, lastEnd=asOf. 원문 1m OHLCV 부재, 독립 재검증 0건이며 요약만 확인. P01-31 six-actual 페이지 해시 동일, ADA/LINK 1m 미확인, MAGMA 1m 요약 일치. P01-31 6종 실제 원인/복구 확정 금지.
- 이 단계의 실운영 독립 1m 원본 검증은 자료 부족으로 미완료.

## 후보 코드 결함 및 수정
- 기존 flowComparison이 1m summary의 status/asOf/lastEnd만 검증, 별도 원본 최종 15m 지문 및 최종 1m tick OHLCV/거래대금 직접 대조 없음. 통제 시험에서 summary 단독 또는 작은 수량의 절대공차 오류를 재현(합성, 실제 오류 건수 아님).
- captureMinuteProof: 기존 요청 응답의 정렬/정합성/양의 OHLCV/시간 격자/중복/상대 공차/15m aggregate, 최신 15m hash와 별도 1m series/final hash. 원문은 일시 처리, 1m 마지막 봉과 지문만 추가. 기존 approvedMinute 구조·판정 미변경.
- crossCheckMinute: 최종 공통 체결 market/cutoff/parent hash, 독립 1m proof, 마지막 1m OHLCV + 거래대금과 실제 tick 집계 비교. 동시각 가격 순서 모호 시 보류; 비어 있는 구간이나 이전 1m summary만으로 확인하지 않음. 전략 진단 route만 보호; 기존 등급 게이트/공개 compact 변경 없음.
- 통제 시험 9/9, 공통 14/14, 품질 9/9 = 32/32; 통합 17/17 (중복 단위 테스트 포함, 단순 합산 금지); W/삼중바닥 24/24, 기존 회귀 15묶음, AMP 압축 fixture 통과. R14 SHA 및 verify-r14 통과. Node 24.24.0 (운영 Node22 별도 시험 필요).
- 과거 체결 재생 2336/2336, CVD 통제 변형 645 전부 차단, 0 불일치 유지. API 3 호출 fixture에서 기존 순서 및 approvedMinute 보존. 자동 매매 및 실운영 미검증.
- 재현: python3 operational/replay-r8-gap-parent.py /path/to/R8.sqlite /tmp/gap-result.json; python3 operational/replay-r8-trades.py /path/to/R8.sqlite /path/to/r14/scanner /tmp/trade-result.json. 모두 read-only, 원시 자료 미게시.

## 다음 고정 진행
1. 실제 거래소 1m 원본이 확보되는 동일 시점에 15m 및 raw tape와 3-way 대조, 예상 공백 130개와 P01-31 6종은 원인 미확인으로 유지. 원본 증거 확보 시 기존 API/예산 내 우선순위 재검증.
2. 독립 실행권/예약(P0/P1/L15) 유지하며 실제 과거 5개 전략별 탐지 누락/오탐·전환 검증으로 진행(독립 1m 미검증을 진입 허용으로 간주하지 않음). 다른 업무와 독립 검증 병행 가능.
3. 모든 신규 기능은 운영 전 통합 P01 회귀, 실시간/24h 63/66 및 전수 2회, 사용자 승인. 기존 자동매도 제외, 3억/금일 실제 +7%/기존 등급 기준 및 원본 보존 유지.
