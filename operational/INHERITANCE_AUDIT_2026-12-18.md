# DARK 연구소 계승·반복실행 감사 — 2026-12-18 KST
전체 15개 / 해결 0 / 미해결 15.
감사 범위: 복구 기준점 r1~r7(페이지와 체크포인트 ZIP 2개 해시 일치), 고정 점검표, 운영 소스, 기존 pinned r14, 실제 23:15 및 23:30 기준봉 결과, 로컬 회귀시험. 새 탐지조건/등급/주문/알림 변경 없음. 독립 인적 감사 또는 실제 수익 검증 아님.

## 근거와 버전
- 복구 기준점: https://chatgpt.com/space/page_8540a139da80819194ab3feed5cb4c17 (실제 읽음). 두 보존 ZIP SHA256 66d0b3bc6595f4ad6a8bcf6fcb3dbec12eb3fdab03a28a1c1287f1d52ddae305. r1은 페이지 텍스트, r2~r7/점검표 및 이전 화면 코드는 ZIP.
- 예약 워크플로 main 9071cf826bcf3c7dc14a69e3ced38425f3bd58f9, pinned scanner b4fb2e00888d95c46922aa43d7abadddea51ae95, r14 archive SHA256 13475cbff8f9c6d94d9e1c5ecc661edeb9531b76979dcbb863590387f93a0152. verify-r14.py --verify-only PASS, full synchronization/PNL/deployment BLOCKED.
- Worker 0803844f, source SHA256 61acd31b96d90a83a39281ab65ef63b72b838fc913cb5fc5a91d986de17d369d; 이전 23:30 실제 화면 검증.
- 23:15 run https://github.com/dydrl4997-crypto/---/actions/runs/50313741286 : 489/489, 66 valid/220 partial/203 invalid, 2926 API requests/0 request errors, 약 301초, 선택 체결 60/60 verified. 실제 원본 진단: 재검사 큐 2494, repairFrames 52, cacheHits 0, 최신 15m 분류 AVAILABLE 303/NO_TRADE_HINT 42/NO_TRADE_SUPPORTED 17/UNKNOWN 127. 공백 사유 최근 WAIT_PARENT_CLOSE 393/PARENT_NOT_STORED 2084/NO_PARENT_CONFIGURED 34. 분류 수는 여러 구간/종목이며 오류 종목 수 아님. 선택 체결 60종목의 duplicate counter 합계 0, 페이지 중첩 중단 0. 중복 실사례 검증을 의미하지 않음.
- 23:30 run https://github.com/dydrl4997-crypto/---/actions/runs/50316212446 : 초기 push 자동 기동; 489/489, 64 valid/229 partial/196 invalid, 2949 requests/0 errors, 300.915초, 선택 체결 60/60, 최종 시세 489 요청/55 fresh/434 stale. 163 UNRATED + 1 C (활성 전략 분기, 종목 수 아님). 자동 게시 성공. 공개 dashboard 116개 rolling 24h 3억원 이상 확인. scanner_ready=false; ordersEnabled/alertsEnabled/entryAllowed=false.
- 23:47:52 KST main SHA schedule event 내역 0개 반환. 실제 독립 cron 연속성 미검증. Push event 성공과 별개. 빈 기존 dark-v911-test.yml 실패는 별도, 수정하지 않음.

## 실측 및 로컬 회귀시험(2026-12-18)
Node v24.24.0 로컬, 실제 실행 워크플로 Node 22 설정. 아래 스크립트 각 exit 0.
- JS 21개: test-v83-precision, v84-gap-trace, v87-tape, v88-policy, v89-recovery, v90-pullback, v901-sensitivity, v91-rebound, v911-gaps, v92-momentum, v93-exit-wave, v94-integration, v102-notices, v103-data, v104-quality, v106-market, v110-integration, v111-sync, v112-pipeline, v115-position-review, v116-minute-collector. scanner/tests 각 파일 node 실행. V104 fault injection 10/10, 485-market unchanged grade regression 및 mock 연속 cache reuse; V83 int64 exact, 485-market cold/warm; V87 동일 ID 반복 및 동일 row multiplicity; V116 15 검증(분리된 1분 연구 수집기).
- Python unittest discover: scanner/research-v107 18, v108 15, v109 15 총 48 test OK. operational/test-dashboard.mjs 및 test-quotes.mjs PASS.
- 예약/publication 모의시험 16/16: auto-15m.yml의 Python heredoc 원문을 추출하고 임시 경로에서 time.time mock. 첫/동일/이전/미래/지연/다음 슬롯 점검 6; 정상 신규 게시, 동일·이전 슬롯 미덮어쓰기, 만료·실행 ID·범위·중복 ticker·order·entry·provenance 거부 10. 실제 cron/동시 runner 충돌 재현이 아니라 동일 guard 코드 단위 검증. concurrency group/cancel-in-progress false 및 non-force publication은 설정/코드 확인.
- 원본 동일 입력 및 회귀 테스트 합격은 실제 탐지율, 오탐률, 수익, 24시간 안정성 합격이 아님.

## 계승 비교
| 계약 | 현재 코드/실측 | 판단 |
|---|---|---|
| 빗썸 전체 KRW, 한글+티커, 15/30/60/240m | run-full + scanV104, 두 번 489 전시장 | 부분: 분석 가능한 데이터 범위 별도 |
| 눌림목 1h 추세/지지, 4h 참고, 30m 보조, 15m 확정 | js/engine.mjs, pullback-v901, strategy-research-v108; 20/60/180 MA, 일목, 지지·재탈환·거래량 | 연구 적용, 정확도 미검증 |
| 기술적 반등 1h/4h 엄격, 실제 수급 | rebound-v911 / V108, verified sell pressure gate, 활동 회복/계획 점검 | 연구 적용, 실제 진입 불가 |
| 급등 초입 및 추격 제한 | momentum-v92/V108 breakout/retest, 거리 gate | 연구 적용, 실제 정확도 미검증 |
| 일반·급등 후 눌림, +7% 첫/2차, 전일 변동성, 00:15, 다이버전스 보조 | engine/surge-pullback 원본 및 실제 23:15 source 필드 surge/day7History/volatility/divergences; compact publish-full은 PULLBACK/REBOUND/MOMENTUM 3개만 | 세부 유형/표시·특수 시점 연결 불완전, 00:15 별도 경로 미확인 |
| B+ 5m 집중, B 필요시, 1m 정밀/후속 실제 체결 | V116 테스트 존재; 현재 run-full V104 선택 15m tape; V120.1/V121/V122 운영 호출 없음 | 미계승(현재 운영 경로) |
| 시장 국면, 구조 전환, 가격별 매물대, 목표·손절·매도 | V105/106, V107/108, V109, V113/114, V115 섀도우 코드/일부 보고 생성; compact publish에는 전략 plan/market state/position review 없음; --positions 없음 | 연구 부분, 실시간 보유/매도·전환 미연결 |
| A80+, B+75~79/B65~74/C50~64, 미확인/발견/진입 분리 | V108 등급 연구, legacy TIER_RULES A85 B60 충돌 보존, 핵심 부족 UNRATED; entry false | 산식 조정 금지, 실제 매매 성과 미검증 |
| 최초/현재 유효 등급·승급만 알림·강등 및 중복 억제 | scanV104 현재회차 필드, V109 previous option; scheduler no --previous, compact report skips these | cross-run 미계승 |
| 최신 결과 중심, 수동 재검색 장애용 비활성 | dashboard GET q 검색은 필터, scan start 아님; auto page 60초 없음; /health, /api/status, /dashboard | 부분, 60초 자동 최신화 미계승 |
| KST 01/16/31/46 자동 스캔 | 현재 02/17/32/47, late >5분 skip, 독립 schedule event 아직 없음 | 1분 차이 및 cron 검증 미완료 |
| 06~23 요약/A 즉시/00:15/보유 위험 별도 | 운영 경로 알림 false, 기존 알림 활성화 안 함; 현재 실발송 미검증 | 안전 정지 유지, 향후 사용자 승인 |
| 하루 1~2회 개인 기본 원칙, 검색기 고정 제한 폐지 | 최신 체크포인트는 고정 제한 폐지; auto order false, scan no daily buy cap | 검색기와 실제 매수 원칙 분리 |
| 데이터 장애: 정상 미체결·가격 갭 보존, 실제 누락 검증 복구, 429/503, 공지 대조, 상위봉 마감 대기, 저유동성/unknown 분리 | scanV104 + gap-policy/data-repair/notice-policy, 실제 snapshot 진단, 3억원 filter; merge 없는 합성 금지, 단위 시험 | 단일 회차 계승, 영속 복구 미계승 |
| ID 정밀도 및 중복 분석 | trade-api-v83 원문 int64 string, flow-v84 row multiplicity保全, page overlap/cursor repeat stop, candle volume/turnover/high-low reconcile. V116 테스트. actual selected duplicate counter 0 | single run 방어 계승, 영속 raw ID/충돌 격리 미연결 |
| 저장/복구/백업 | r7 연구 DB 418804 unique keys/1,526,447 observations, 충돌 격리 및 백업 복원 기록; 현 run-full archive={}, verified={} 및 operations 기본 빈값; raw market state 미보존, compact 결과만 publish; D1 자동 저장/장애 복구/정기 백업 미연결 | 핵심 미계승, 과거 DB 확보/실제 통합 재검증 필요 |
| 외부 스킬 | company-v15 README 명시: TradingAgents/TradingView MCP/Day-Trader-Skill 직접 설치 없이 개념 참고. 시장/전략/위험/체결 자체 모듈·보조 연구 존재. 10,000회 합성 경로와 실제 백테스트 구분. 실서비스 외부 연결/라이선스/보안/회귀 검증 없음; 고래 실조회 미확인 | 부분 참고, 실행 통합 미확인; 무조건 설치 금지 |
| 부서 연구/독립 검증 | V15 demo 역할·규칙, 실제 다중 독립 LLM 운영 아님. 현재 코드/시험/증거 기반 감사; 07 보고 예약 과거 기록, 현재 실제 발송 미검증 | 독립 품질/성과 검증 남음 |

## 고정 점검표(해결 판정 유지, 모두 미해결)
01 매매기법 선정의 정확성 부족 — 연구 구현/회귀 pass, 실제 정확도 비교 필요.
02 상황별 상승 유형 분류 부족 — 3개 branch 외 특수 분류 미연계.
03 매매기법별 평가 기준 미정립 — V108 연구 산식/legacy 충돌; 유지.
04 발견 조건과 진입 조건의 중복 — state/hard gates 존재, 운영 검증 대기.
05 실제 매수·매도 체결 검증 부족 — 60종목 선택 확인, 5m/영속 검증 부족.
06 추격 매수 판단 기준의 적절성 미검증 — 거리 gate, 실제 비교 필요.
07 지지선·저항선 및 목표가 설정 문제 — 연구 plan, 공개 결과 미연계.
08 매매기법별 손절 기준 정밀화 부족 — 위험 plan 및 보호 gate, 실제 검증 미완료.
09 상황별 매도전략 검증 부족 — 섀도우/보유 자료 미연결.
10 등급과 실제 매매 성과의 관계 미검증 — 신규 등급 수정 금지.
11 상승 가설의 무효화 조건 미검증 — 무효화/강등 이력 영속화 미연결.
12 과거 정밀 데이터 확보 부족 — r7 통합 연구 기록, 운영 DB/원천 체결 연결 미완료.
13 성공 사례 중심의 표본 편향 — 실패/대조군 및 별도 기간 검증 필요.
14 원본 검색기와 개선 방식의 비교 부족 — scoped 모의 회귀, 독립 전체 실제 비교 미완료.
15 실시간 통합 및 운영 검증 미완료 — 두 실측 및 게시, cron·상태 영속·24h 미검증.
추가 r1의 재현 신뢰성 과제는 15개 고정 점검표에 임의 추가/번호 변경하지 않고 별도 우선 관문으로 유지.

## 권고 순서(이번에는 검증만, 기존 설정 변경 없음)
1. 영속 복구 상태/공통 DB 및 중복·충돌 정책 연결 설계. Raw 체결을 compact public report 또는 Git 히스토리에 무제한 저장하지 말 것. 우선 비용/공간, 읽기/쓰기 권한, 원본 해시, 복구 큐 및 상태 저장, 단일 writer/atomic snapshot, 백업 실제 복원 시험. 기존 418804 keys 연구 DB 원본 재확보 및 해시 확인 후 운영 통합 판단.
2. 15분 자동 cron 실제 이력 반복 확인, slot 누락/지연/실패/동시 실행 기록, 오류/재기동 연속성. 01/16/31/46 기존 합의 복원 여부 및 1분/2분 실측 비교 후 결정.
3. 원본 세부 전략 출력 및 V120.1/V121/5m/선택 1m 연구 연결, 과거 전략/등급/무효화/매도 이력과 현재 공개 화면을 대조. 60초 상태 조회와 코인 필터 즉시 적용, 수동 스캔 장애용 분리. 사용자 승인 전 거래 알림/주문/등급 임계값 변경하지 않음.
4. 실제 원본-개선 동시 입력 대조→실패 및 비상승 대조군→탐지율·오탐률·기회 누락·손익/위험(비용 포함) 평가→독립 표본 외 검증 후 민감도 개선 검토. 유료 외부 스킬은 검증/승인 전 설치하지 않음.
