# DB 및 홈페이지 복구 후보 — 2026-12-21 KST
별도 검증 브랜치, 운영 main/Worker/실제 D1/비용/권한/주문/알림/전략·등급 불변. 이전 장애 복구 후보 276e6c79707b88d69a90ed668df87fe99b7e5a22 계승. 실제 운영 장애 해결 완료 아님.

## 실제 보존 자료 확인
- Library DARK-R8-P0-BACKUP-2026-12-19.zip, 40,919,640 bytes, SHA256 e25aa1e7ad3d8871334be286f7d419073ee8eb83462d905e2b8f56b29bf89280 기존 기록 일치. ZIP CRC 정상, 내부 4개 파일 SHA256 일치. 원시 자료/DB/개별 체결/Library 파일은 공개 repo에 업로드하지 않음.
- DARK-common-research-r8.sqlite 86,294,528 bytes, integrity_check ok, SHA256 51de4f99112bc33b00a5e74ee65af8d31174889f27a2c8851d7fe56fcfdbc0db. common_candles 708,413, 충돌 키 0, live_gap_archive 3,175(활성 1,515), live_trade_pages 34개(전체 체결은 아님), run 50337809320.
- checkpoint-db.py로 실제 원본 동일 run 재입력: ALREADY_IMPORTED, 생성된 SQLite SHA256도 원본과 동일. 원본 해시 불변, 출력 무결성 정상. 새 표본이 아니므로 수집 성과로 과대 계산 금지.
- 실제 보존 state.json.gz 14,493,577 bytes raw 60,080,260 bytes를 8개 조각으로 분할: 압축 총 13,142,276 bytes, 완전 바이트 동일 복원. raw SHA256 e579b22692d2ccc7f943e96d0169632c4c0c6748262bab6983f339704c5166ef. manifest SHA256 18e07e822010983af64425ea72cc942357195c2f2b52e6826dde14d4b93f3ddf. 실제 12/19 백업의 재현이며 12/21 실패한 최신 state는 미확보.
- 현 실제 integration branch latest.json은 여전히 50575958347 / 12월 20일 12:30 KST, 사용자에게 현재 신호 아님. 실제 홈페이지 접속/과거 표시 확인은 앞선 작업에서 수행. 새 후보는 배포하지 않음.

## 후보 구현
- operational/continuity_bundle.py: v2 chunk transport, raw 8 MiB/조각, 개별 압축 18 MiB 이하, 최대 150 MiB raw / 36 MiB aggregate 실험용 한도(상향 운영 승인 아님). SHA256 manifest+각 조각+복원 byte, 정확한 순서/완전 집합/slot&run identity, 초과·누락·변조 차단. 임시 폴더 선검증 후 immutable directory rename. DB 원본 데이터 미삭제.
- operational/import-history-r7.py: 기존 v1 지원 유지, 명시적인 실험 v2 receipt의 bundle만 검증 후 로드.
- operational/checkpoint-db.py: 기존 연구 이관기 재사용. 로컬 원본 read-only, 순서 역행/동일 run 충돌/활성 큐 firstSeen·attempts 역행 차단, 격리 DB 생성 후 integrity_check 및 run/receipt 재검증, 동일 파일시스템 hard link를 이용한 원자적 새 파일 공개(기존 출력 덮어쓰기 없음). 실제 provider 영속 보장과 별개.
- operational/dashboard.mjs: 기존 신호·필터·시간봉·등급 표시 변경 없음. 별도 소형 operational/attempt-status.json 피드에서 유효한 최근 장애 메타데이터만 표시. 이전 정상 결과와 신규 실패를 명시적으로 구분; 이전 데이터 현재 신호로 표시 금지. report fresh일 때 추가 요청 없음, stale/missing일 때 raw 1회만 시도/2.5s timeout, 최대 4096 chars, 잘못된/오래된 진단 무시, 읽기 전용. 실제 status publisher/Worker 미배포.
- operational/build-attempt-status.py: run/slot/관측시간/장애단계/허용 코드의 소형 상태 문서 생성. 실제 관측 메타데이터만 입력할 것. 공개 raw/credentials 금지. 로컬 원자적 쓰기이며 운영 branch의 게시/동시성/최신성 guard는 별도.

## 검사 결과
- Python 3.12.16: python3 operational/test-db-recovery.py = 2/2 지표 테스트 통과. 실제가 아닌 synthetic 20MiB deterministic noise fixture는 21,181,323 압축 bytes로 단일 18MiB 초과 → 3+ 조각 bundle에서 원본 동일 복원, 조각 변조/누락 거부. 실제 데이터 처리량 추정 금지. v2 synthetic DB 2회 순차 import에서 1 candle, 1 raw page, 1 gap 유지, observations 2 및 attempts=2, 재입력 ALREADY_IMPORTED, 역행·덮어쓰기 거부. 36 MiB 총량은 실험만.
- Node v24.24.0: node operational/test-dashboard.mjs 기존 회귀 및 node operational/test-dashboard-recovery.mjs 기존+신규 회귀 그룹 전부 통과. stale/새 진단 분리, missing report 503 상태, 오래된/잘못된 진단 무시, fresh 시 추가 fetch 0. 실제 archive report 50337809320과 실제 후속 실패 50798561587 metadata를 로컬 렌더링한 검사에서도 둘 정확히 구분. 전부 로컬/격리 시험이며 실제 Worker 갱신 아님.

## 운영 연결 게이트 (미완료)
1. 실운영 GitHub workflow의 v2 seal→artifact/cache→boot 복원을 Node22와 검증. 기존 v1 reader/receipt 완전 호환, v2 manifest/총량/순서/모든 조각을 재검증 후에만 새 pointer 승인. 기존 18MiB 전체 cap의 무단 상향 금지: 실험 36MiB 비용 및 한도 검증·사용자 승인. 실제 최신 실패 state 확보 및 항목별 증가 분석 필요. 이전 캐시/자료 상실 금지. 
2. 검증된 동일 run을 장기 DB 저장으로 연결(현재 로컬 체크포인트이며 자동 원격 DB 아님). 기존 D1 후보 단일 SOL 1분 실제 readback 증거 재사용, 본격 전 시장 D1 쓰기/무료 할당량 현시점 확인 없이 연결 금지. 연구 DB/archive와 runner carry-state를 별도 책임으로 운용; 전체 쓰기량, 보존/복원, 외부 백업, 중복 충돌 및 실제 용량·비용 측정. 기존 공개 repo에 raw DB 올리지 않음.
3. 후보 status generator를 workflow 실패 감지 및 별도 작은 status-only artifact와 독립 publisher로 연결. 기존 최신 report와 status의 slot/observedAt/실행 ID를 비교해 오래된/동일 결과 거부; Git compare-and-swap 및 경쟁 충돌 처리, status만 갱신하고 latest.json과 receipt 불변. 이후 reviewed dashboard Worker deploy 승인·실제 화면 검증. 성공 시 status 무시/해제, 기존 필터 및 오류 분리 유지. 현재 상태 피드 배포/자동 전송은 미실행.
4. 반복 실제 15분 예약 96슬롯/24h 대조 및 60초 homepage 실제 갱신, 복구 큐 보존/실제 data quality 시험. 1~15 고정 연구 과제 및 P0~P3 유지. 거래, 매수·매도 알림, 비용, 등급 및 위험 조건 변경 없음.
