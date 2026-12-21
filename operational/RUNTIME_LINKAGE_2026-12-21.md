# 검색기 저장/DB·홈페이지 연결 후보 — 2026-12-21 KST 후속
현재 운영 main 변경 없음, 기존 live Worker 배포 없음, 원격 장기 DB 쓰기 없음. 사용자가 야간 문제 해결과 저장·자동 DB·홈페이지 최신화 진척 요청. 이전 a81aa3ae63d84b5882908b3d8e598702e5709bd6 후보 계승.

## 재확인
- 동일 운영 commit 예약 실행 83건(42 성공, 41 실패), 최신 조회 run 50798561587 실패. 실제 last report 50575958347/12월20일 12:30 KST, 18,801,173 bytes/18,874,368(99.61%).
- 이 제한은 repository 코드가 설정한 안전장치이며 Cloudflare/D1 계정의 실제 저장 공간 초과로 판정하지 않음.
- Cloudflare D1 공식 가격 문서를 현재 조회: Free rows written 100,000/day, storage total 5GB; 489 markets × (96+48+24+6) = 85,086 신규 캔들/일 이론값(인덱스, 거래, 장애, 계정 공유 사용량 제외); 전 시장 원격 DB 전환/비용 증가는 승인하지 않음. 출처 https://developers.cloudflare.com/d1/platform/pricing/
- 기존 86,294,528-byte SQLite 전체 복사를 96회 수행하면 약 8.28 GB/day 파일 생성이라는 단순 산술 예시; 무료 환경 지속 저장 방식으로 비효율적. 실제 서비스 사용량 아님.

## 신규 코드 후보
- operational/continuity_bundle.py CLI: 기존 Python v2 완전 일치 분할 transport 재사용. raw/manifest/parts/slot/run/total SHA 검사 유지.
- operational/state-continuity.mjs + seal-continuity.mjs: 실제 scanner entrypoint의 기존 v1 seal/boot 경로 보존. 압축 level3→9 실패시 opt-in `allowBundle=true` 또는 `DARK_EXPERIMENTAL_BUNDLE=1`에만 v2 분할. 기본 false. Python subprocess bounded timeout, private temp/raw, v2 receipt/cache key 분리; v2 boot 및 verify 지원. 실험 총36MiB/원시150MiB를 운영에 무단 적용하지 않음; 실패 시 게시 금지/마지막 정상 결과 보호. v2 활성화 후 이전 reader로 롤백할 경우 v2 복원 호환 필요.
- operational/verify-delivered-state.py: 독립 Python publisher/restore 검증기, v1 및 v2, receipt SHA/slot/run/P1/adaptive 일치, mixed transport 거부.
- operational/auto-search-v2-candidate.yml: 실제 운영 workflow 사본 수정, **inert 경로(operational/), 미실행**. SCANNER_COMMIT=REVIEWED_SCANNER_COMMIT_REQUIRED, DARK_EXPERIMENTAL_BUNDLE=0. 기존 v1 cache path 그대로 유지(키와 path 변경 시 기존 cache 호환 위험), v2 separate bundle cache, artifact fallback, 독립 state readback, P1/adaptive/기존 안전 게이트 유지, 실패 status-only artifact/publisher. status-only job은 latest.json 수정 금지, 비강제 push(CAS 충돌 실패 보호). 실제 Actions artifact 경로/캐시/fallback/runner Node22 및 실제 publish 수행 미검증.
- operational/publish-attempt-status.py: 최신 정상 report와 기존 failure status에 대해 순서/실행 ID 검증, 작은 허용 schema만 받아 atomic status write, report 불변. 후보 workflow는 seal 단계 실패만으로 상태를 생성하며 기타 단계의 status 증거는 아직 확대 필요.
- operational/append-live-db.py: 별도 활성 DB를 실제 원본 해시 확인 후 1회 복제 및 marker 부여, 원본에 append 차단, verified v1/v2 state 트랜잭션, 신규 candle variant/page만 추가, 동일 run idempotent, active gap 역행 차단, 변형 충돌 별개 보존/조회 view에서 제외. 기록 보존과 효율을 위해 새 incremental_run_summary에 run별 신규/재사용 수 기록; **중복 candle의 기존 last_run/observations 메타데이터는 이 경로에서 갱신하지 않는다.** 기존 DB 자료 변경 없음. 상세 재관찰 이력의 연속성/동등성 및 archive 보존·장기 복구 설계 승인 필요. D1 원격 adapter 미구현. 반복 전체 checkpoint 복사 대신 persistent SQLite가 실험대상이며 실제 provider 권한/비용/동시성 검증 전 운영 연결하지 않는다.

## 시험 결과 (로컬 Node v24.24.0, Python 3.12.16)
- test-runtime-bundle.mjs: v1 일반 저장 및 receipt 유지/opt-out oversize fail closed, 20MiB 랜덤 payload 압축 level9 21,060,824 bytes(실험 측정) → bundle 21,180,953 bytes(18MiB 초과) v2 seal/verify/boot 무손실, queue firstSeen/attempts 보존, 조각 삭제 시 복구 차단, v1 이전 파일 정상 유지. synthetic. 실제 R8 v1 및 실제 R8 8조각 v2(Python pack)에서 Python delivery 확인→Node boot 489 markets/1515 active queue, run 50337809320 일치. 실제 scanner inspectBars mocked, 기존 scan API 호출/전체 회귀/실시간 성과 검증 아님.
- test-status-transport.py 2/2 통과: 최신 failure status만 갱신, 이전 report 불변, 늦은 failure/예전 status 거부, 추가 raw field 거부.
- YAML syntax parsed (PyYAML) 및 16 shell run block bash -n pass. 실제 workflow 실행 아니며 노드22/runner topology/retention/cost gate 미완료.
- test-incremental-db.py synthetic 1/1 통과: distinct run 3, 동일 candle variant 재입력 no insert, page 1, active queue attempts regression rollback, 변형 캔들 2개 별도 유지/공통 conflict view 제외, 동일 run ALREADY_IMPORTED, 원본 SHA 불변, 원본 직접 연결 거부. 실제 12/19 R8에서 active-test 복제 성공 및 같은 run 재입력 ALREADY_IMPORTED; 실제 신규 원격 거래 저장 아님.

## 야간 후속 게이트
1. 최신 실패 실제 state bytes 확보, 18MiB 초과 원인 항목 크기 추적, 실제 Node22에서 v1/v2와 기존 P0/P1/adaptive 회귀 및 24h 반복 budget 검증. 실제 계정 quota·cache/retention 측정, 무단 상한상향·결제 금지.
2. 실제 long-lived 저장소 필요: incremental DB 파일 테스트 및 append 백업·복구, 이전 firstSeen/attempts·중복/충돌, 실제 provider 비용/권한/동시성·reobservation 정책 비교. 무료 한도 위험 시 더 적은 검증 시장/배치 또는 외부 보존 후보. 장기 raw archive 공개 repo 금지.
3. 안전한 status-only workflow 검증 후 approval 대상: main pin/CI 활성화, v1 cache fallback 및 v2 실제 publish/readback, 60초 실제 모바일 최신화. status fallback을 표시하더라도 오류·과거 데이터·현재 매매 후보 혼동 금지.
4. 기존 4/5순위 B/B+·등급·매도 전략 성능 검증 병행. 기존 15개 미해결 과제 삭제 금지; 주문/알림/기존 등급/실거래·비용은 변경 금지.
