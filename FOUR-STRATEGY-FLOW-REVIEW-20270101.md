# 나머지 4전략 체결 검증 집중 개발 — 2027-01-01 KST
사용자 승인: 매매기법에 집중하되 빠르게 진행. 급등 초입 AMP 개별 연구는 종료 및 계승 동결. 대신 눌림목, 급등 후 눌림목, 기술적 반등, 돌파의 기존 V108 판정과 공통 실제 체결 분석 연결을 강화한다. P01-01~18/R01~08/T01~06 및 기존 5전략, 3억원, 4h/1h/30m/15m/1m, 등급·승급, 위험관리, 기존 예약·운영 승인 원칙 유지.
## 확인한 문제 및 연구 구현
- 기존 체결 엔진은 한 번의 공통 집계와 전략별 조건을 이미 제공한다. 새 four-strategy-flow-review.mjs는 기존 buildFlow, at, snapshotShadow 및 고정 해시의 원래 decisionQuality를 재사용한다. 가격/체결 15m OHLC/양/대금과 1m 원본 대조, 시간·원본 해시 및 기존 grade/core/상위봉 유효성 재확인을 통과해야 체결 관찰 표시. 기존 모듈/판정/운영 코드를 수정하지 않음.
- 공통 BID 절대 대금·비중·ASK 대금·활동비·마지막 1m 상대 참여를 한 번 계산. BID 비중 개선이 절대 BID 감소/동일인 경우 MIXED_FLOW_REVIEW. 마지막 1분 참여가 15분 평균보다 작으면 별도 재확인(새 시험 가설, 실제 매매 필수 조건 아님). 체결 근거군 하나만 유지.
- 눌림목: 기존 추세 지지/재탈환 구조와 ASK 감소, BID 회복, 비중 개선. 급등 후 눌림목: 기존 금일 강세/급등 증명, 조정 저점·추격 위험 및 활동 증가. 기술적 반등: 기존 4h 회복 맥락에서 ASK 증가와 BID 회복 동반 시 혼재로 표시(매도 흡수 가능성이나 반전 확정을 단정하지 않음). 돌파: 기존 저항 및 돌파/리테스트 구분, 리테스트는 신규 돌파와 분리. 각 전략별 기존 조건과 이전 overlay 상태를 그대로 보존.
- B/B-는 준비/관찰로 분리하며 새 지원으로 A 승급시키지 않는다. 기존 후보가 아닌 종목도 기존 판정 상태를 표시하지만 새 후보/등급을 생성하지 않는다. 원본 3억·시장 경고·15m/1h/4h 품질 미확인 보류. 30m은 보조 표시. 5전략 중 SURGE_PULLBACK은 PULLBACK, BREAKOUT은 MOMENTUM의 기존 3프로필을 공유함을 명시하여 5개의 독립 민감형이라고 오인하지 않는다.
- 기존 5전략 shadow 호출을 재사용하지만 AMP 신규 개별 분석이나 추가 데이터 요청은 하지 않음. 기존 5전략 결과 불변. 모든 보고서 grade=null, entryAllowed/ordersEnabled/alertsEnabled/productionChanged=false.
## 검증
- test-four-strategy-flow-review.mjs: 기존 동결 approvedGrades를 사용한 가상 fixture. 10개 시나리오 40개 네 전략 판정, 4개 별도 오류/안전 시험 PASS. 정상, 비중 상승/절대 BID 감소, ASK 증가 반등, 리테스트 분리, 마지막 1분 저참여, 누락, 4h stale, B/B- 유지, 미등급, 저유동성 및 변조·cutoff·중복·출처 혼합 거부. 모두 가상 자료, 시장 성과/수익률 아님. 신규 기능을 실제 후보의 하드 필터로 사용할 수 없음.
- 이전 test-trade-flow-research.mjs(35개 비교), test-flow-v108-shadow-adapter.mjs, test-flow-v108-baseline-audit.mjs, test-track-audit.mjs, test-momentum-compression.mjs 모두 PASS. 기존 test-approved-five-v108.mjs 처음 실행 시 동결 로컬 사본에 candidate-evidence-v108.mjs 누락, 고정 운영 커밋 0ac20f766b22d0f8b6ead31859aa9445c39a99e3의 동일 파일(Blob bb393ad5786ad1b917bcacd15eb9c03b6b7580cf)을 임시 폴더에 복원 후 재실행 PASS(A급 15/30분 유지, B, 실제 체결 확인, 미확인, 매도, 안전). 운영 파일 수정 없음. P01 전체 실데이터 검증은 아직 아님.
- 사용자 제공 AMP 자료 이외의 네 전략 동시간대 실제 V108 bundle/source/archive/체결 원본을 확보하지 못했음. 기존 V108-REPLAY.json은 과거 eligibility 요약이며 동일 시장 원본/실현 손익이 아님. 따라서 탐지·오탐 개선율, 수익/최대낙폭과 실서버 추가 메모리는 미검증. 다음 단계는 충분한 동일 시점 원본이 보존된 시장 샘플을 사용해 전략별 실패/정상 후보 및 비교군을 대조하고, 실제 원본이 없으면 신규 검증용 샘플 보존 방식 준비. 운영 적용 별도 승인.
## 실행 (검증 환경에 실제 원본이 준비되면)
`node four-strategy-flow-review.mjs OP_DIR BUNDLE SOURCE ARCHIVE RAW MARKET OUT USER_PROVIDED_V108_ARCHIVE`
RAW는 기존 buildFlow 포맷의 동일 종목/동일 cutoff 1분 봉과 원시 체결 페이지, 원본 해시를 포함해야 한다. AMP 전용 raw wrapper는 이번 일반 네 전략 CLI에서 사용하지 않음. OP_DIR의 core-quality-v108.mjs 해시 확인. 읽기 전용 및 신규 보고서 경로만 사용. 실제 서버나 운영 스캔을 자동 실행하지 않는다.
