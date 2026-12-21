# 2026-12-21 21:38 KST — P0 장애 복구 후보 및 야간 업무 인계
상태: 문제 원인 코드 확인 및 격리 모의 시험. **운영 main/Worker/알림/주문/등급/요금/권한 변경 없음. 실운영 복구 미완료.** 기존 OPEN_ISSUES.md 15개 및 D01~D05/P1~P3 유지.

## 실제 근거
- main 9b73360663f154ed9a8c7f5dbf026f180f3b1854의 schedule 실제 조회 83건: 42 성공, 41 실패. 마지막 성공 run 50575958347, 이후 40회 연속 실패(run number 63~102). 조회 기준 21:31~21:36 KST.
- 실패 run 50683198833 job 156393242950 및 50798561587 job 156766522002의 실제 로그: `Error: STATE_SIZE_LIMIT`, operational/state-continuity.mjs:81/gzip level 3 이후 18MiB 상한 검증. 최신 run은 489/489 상세 조회, 정상/조건부74, 부분257, 미검증158; 요청2578, 오류0. 게시용 P1 607959 bytes, adaptive 791026 bytes 작성 성공. 실제 실패는 state.json.gz seal 단계. 실패 압축 실제 바이트 및 항목별 증가 원인 미측정.
- 최종 정상 run 50575958347: 2026-12-20 12:30 KST, stateReceipt 18,801,173 bytes / 상한 18,874,368 = 99.61%; SHA256 bbcd78cfc6db151e2e63733f45175955f801ef8647377e3a33967d499c94a56c. 기존 artifact 17345741463 로그 확인, 현재 artifact 목록 비어 있음, 실제 압축본 재다운로드 미검증. 실패 최근 run에서 마지막 캐시 정확 복원 단계 성공. 새 상태 전송·캐시·게시 미실행.
- integration branch operational/latest.json 실제 조회: 마지막 성공 run/receipt 동일. 큐 2110→2253, cacheHits 931(과거 기준선); trade page added34/repeated12/omitted134. 현재 최신 큐 및 누락량 미확인. 
- 실제 브라우저 https://dark-scan-integration-pilot.dydrl4997.workers.dev/dashboard 접속 성공. '이전 검색 결과 · 현재 신호 아님' 표시, 12/20 12:30 KST run 50575958347 및 489/489 표시가 저장 결과와 일치. 서버 자체 중단 아님. 새 결과 갱신 불가. 현재 신호로 사용 금지.
- 마지막 게시 P1 관찰 2(B/B+ 각각1), 5분 RAW_RECONCILED 2, 민감형만29분기, 균형형103분기. adaptive switch 0, performanceVerified false/NO_POSITION_INPUT. 신규 전략 정확도·수익성은 미검증. 모든 주문/알림/진입 false.

## 격리 후보
- base scanner 94a9dc8c86635cd2207ba8c8984cdc5f26948425 / original state-continuity blob fe6388b6ffa0e2e9524fab8a9d7623f60cc38d41(로컬 git hash-object 일치).
- candidate commit d43f3dc3356ea9d5bb0d8bde88093029185a918d, blob 64babd66cc4b64f300433a40d2e4e7960f22e051: level3 초과 시 level9 무손실 재압축 1회, 실제 원시·초기·최종 크기 기록. 18MiB/150MiB 한도, receipt, checksum, atomic write, 원래 전략/점수, restore/publish 호환 형식 유지.
- test commit 424eaedcc2ec225d31e46a0315c05281740a3e4e; Node v24.24.0 로컬 모의 회귀 2회 성공. 실행: node --max-old-space-size=4096 operational/test-state-size-fallback.mjs (Git history base 필요).
- 정상 작은 fixture original SHA 동일; 435 가상 시장×4×200봉 synthetic fixture level3 18,955,492(상한초과)→level9 17,461,164 bytes, 완전 deepEqual 복원 및 checksum 통과; 489 가상시장 fixture level3 21,308,303→level9 19,628,763, 여전히 초과하여 차단, 마지막 정상 파일 불변; 변조 receipt 거부. 이는 실제 빗썸 자료/유효 거래 성과 검증이 아님. Node 22 실제 runner 시험·기존 전체 회귀·복구/게시 반복 검증 미완료.

## 야간 1~5순위
1. P0/D03 최신 로그와 마지막 정확 캐시 확인. 실제 state 파일 확보 가능한 승인된 격리 환경에서 gzip level9 가능 여부·원시/압축 항목별 크기·소요시간 측정. 실제 데이터가 제한 초과면 무단 상한 증가/데이터 삭제 금지. 코드 후보를 안전하게 보호 및 회귀시험, main pin 변경/실제 운영 반영은 승인 대기.
2. D01/D02/D04/D05: 원본/운영/백업 분리 설계. 정상 state와 원시/장기 데이터의 분리 저장, manifest+각 조각 SHA256·총량·schema·runId·slot·순서 검증. 원자적 pointer 교체는 전체 조각 복원 후만 실시. 기존 처음 발견/시도 수/충돌 증거/체결 원문 보존. 무료 한도·보존 기간·복원 품질을 측정하고 실제 raw archive 공개 repo 업로드 금지. 기존 one-day artifact/cache와 장기 저장 별개. 신규 상태가 cap에 걸려도 검증 실패 상태만 별도 보존하는 방안(원본 손실/위조 금지).
3. P2: UI와 데이터 게시/장기 저장 책임 분리. 병렬 작업이라도 새 신호로 표시하는 최종 승인은 검증된 동일 slot receipt와 일치해야 함. 게시 실패 시 이전 정상 화면/신호 금지 표시 유지; 상태 전용 가벼운 문서에는 현재 실패 코드/실패 시각/마지막 정상 시각만 담는 후보 설계. 60초 실제 갱신과 15분 운영 반복 검증 후 완료.
4. P1: 최신 증거 없는 B/B+ 후보 생성 금지, 민감→균형 및 실제 확정봉(4h/1h/30m/15m), 5/3/1분 보조, 00:15 TODAY +7% 검증을 보존 자료로 별도 수행.
5. P3: 성공/실패/미상승 대조군·시점 분리, 실제 거래 비용 및 슬리피지, 탐지·오탐·기대값·낙폭·매도 성과 비교. 15개 고정 연구 과제 해결 0이라는 이전 상태를 근거 없이 감점/완료 처리 금지. 주문/알림 등 승인 경계 준수.
