# AMP 실제 원본 확보 준비 — 체크포인트·자원 보호 (2027-01-01 KST)
기존 P01-01~18, R01~08, T01~06과 승인 5전략, 등급/스케줄/거래대금/운영 승인 원칙 유지. 연구 전용 파일만 추가했다. 운영 서버·검색 결과·예약·알림·주문 변경 없음. 실제 AMP 원본은 여전히 미확보.

## 문제와 개선
기존 amp-tape-capture.mjs는 네트워크 오류/429/시간 제한 발생 시 이전 수집 페이지를 저장하지 못하는 제한이 있었다. amp-tape-checkpoint.mjs는 기존 captureAmpTape와 replayAmpTape를 재사용하며 수집한 원본 응답 페이지를 요청 URL 및 SHA-256과 함께 private 0700 폴더의 개별 변경 불가 파일로 원자적 저장한다. 동일 KST 일자 동일 범위 재실행 시 기존 페이지를 검증하고 재사용하여 재호출하지 않는다. 완료 시에는 raw 복사본 대신 page count와 capture digest·metadata만 complete.json에 저장. 원본을 지우거나 변경하지 않는다. 최초부터 완료까지 조회 범위·순서·페이지 커서·1m OHLCV/체결량·대금 대조는 기존 엔진을 그대로 사용한다. 실패/부분 수집이 전체 합격은 아님.
- 실제 기본 범위 최대 24h, 1m 9페이지+체결 120페이지, 실제 원본 합계 기본 16MiB 제한, 한 실행 120초 연구 요청 예산, 요청 사이 300ms. 조회량 상한 또는 429에서 중단, 자동 재시도/운영 실행 없음. 실제 고빈도 AMP 24h 완전 수집을 보장하지 않는다.
- NCP CLI 각 요청 전 disk available 768MiB 이상, MemAvailable 384MiB 이상, dark-live-scan.service inactive 및 timer active·다음 예정 시간 최소 180초 확인. 확인 불가/자원 부족이면 중단. 이는 보수적 연구 가드이며 실서버 적용 검증 아님.
- 조회 일자가 바뀌면 같은 checkpoint에 다른 daysAgo를 혼합하지 않는다. 새 폴더로 조회해야 하며 기존 raw 유지. 비정상 종료 시 capture.lock이 남을 수 있고 사용자 확인 없이 삭제하지 않는다. 원본 페이지 내용 오류/변조 시 덮어쓰거나 정상으로 바꾸지 않는다.
- capture 완료 metadata는 raw를 중복 보존하지 않음. 필요하면 replay로 보고서만 저장하거나 export로 기존 어댑터 입력용 raw JSON을 별도로 생성(추가 저장량 발생). raw hash는 로컬 무결성 검증이며 거래소 인증 서명 아님.

## 시험
- test-amp-tape-checkpoint.mjs 가상 데이터 PASS: 429 전 2페이지 저장, 재실행 시 2페이지 재사용/1페이지 요청, 30분 확정봉 일치, 완료 후 중복 수집 방지, 변조·KST 변경·동시 lock·자원·시간 제한 시 중단. 전부 가상. 실제 서버 접근/거래소 호출 없음.
- bench-amp-tape-checkpoint.mjs: 24h/1,440분, 범위 내 57,600 가상 틱(총 57,640), 124 모의 호출, raw body 7.734MiB. 첫 중복 raw 완료본 방식은 17.5665MiB 저장량, peak process RSS 242.01MiB. 중복 완료본을 없앤 최종 방식은 8.7836MiB(약 50% 절감, 원본 페이지 유지). 최종 기본 제한 16MiB에서 3회 동일 저장량, RSS 217.59/241.91/216.22MiB, elapsed 4.748/4.867/4.900초. 모의 응답 및 완료 검증 포함, 실제 API 대기 생략. 측정 환경 Node v24, 서버 전체 RAM 또는 실제 소요시간 아님. RAM 절감 확정 주장 금지. 단일 기존 측정값과 여러 최종값 비교는 비교용으로 제한.
- 이전 V108 shadow adapter, 결과 페이지 audit, 공통 실제 체결 엔진, AMP 가격/체결 재생 가상 회귀 재실행 PASS. 사용자 실제 5전략 개선 효과 및 운영 적용 검증 미완료.

## 실제 console에서 진행할 작업 (연구 전용)
1. 먼저 기존 AMP 가격 수집 amp-capture.mjs 및 amp-replay.mjs를 실행하여 2026-12-31 실제 가격 원본과 첫 급등 기준 시점을 확보. 급등 시점은 화면만으로 추측하지 않는다. 가격 수집은 운영 예약 시간 충돌과 자원 여유를 확인하고 실행한다.
2. 급등 직전 날짜·시각을 ISO KST로 확정 후 독립된 private 새 폴더로 아래를 수행. 예시는 형식이며 실제 시점은 원본 분석 이후 확정한다.
   node amp-tape-checkpoint.mjs /root/amp-research-window-01 FROM_ISO TO_ISO
   node amp-tape-checkpoint.mjs replay /root/amp-research-window-01 /root/amp-flow-report-01.json
   node amp-tape-checkpoint.mjs export /root/amp-research-window-01 /root/amp-tape-raw-01.json
3. 429 또는 시간/자원 중단 시 이미 받은 raw 파일은 유지. 다음 동일 KST 일자 안전 구간에 동일 명령 재실행. partial은 실제 부족 범위 표기 후 더 짧은 시점을 별도 새 폴더에서 확보.
4. 실제 AMP raw 확보 후 기존 V108 과거 결과 페이지 audit, 동일 시점 full-source 보존 여부 확인, 조건부 독립 백테스트 및 실제 신규 후보/반례 검증. 과거 원본이 없다면 신규 관측부터 검증되지 않은 과거 데이터를 정상으로 만들지 않는다. 운영 연결 전 실서버 RAM/디스크·API·P01/R/T 회귀 및 사용자 별도 승인.
