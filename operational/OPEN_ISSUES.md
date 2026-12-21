# DARK 고정 미해결 점검표 — 2026-12-19 KST
기존 15개 연구 과제: 전체 15 / 해결 0 / 미해결 15. 기존 번호/명칭/검증 기준 변경 금지. 2026-12-18 감사: operational/INHERITANCE_AUDIT_2026-12-18.md.
## P0 — 데이터 및 반복 운영 (우선순위 고정)
| ID | 문제 | 완료 판정 기준 | 상태 |
|---|---|---|---|
| D01 | 공용 데이터 저장소·과거 데이터 계승 | 기존 r7 원본/해시 확인, 출처 분리된 이관, 실운영 readback, 검증 실패 시 원본 보호 | 실제 이관/조회 확인; 장기 자동 공용 저장 미완료 |
| D02 | 데이터 오류 복구 기록 계승 | 2494 기존 큐 원본 계승, 두 실제 연속 실행에서 firstSeen/attempts 유지, 근거 없는 합성·삭제 금지 | 첫 실제 계승 확인; 다음 실제 복원 미검증 |
| D03 | 실제 API 예약 반복운영 | 실행 지연/누락 처리, 실제 예약으로 96슬롯/24h 기록 및 실패·누락 구분, 복구 확인 | 첫 실가동 성공; 예약 24h 검증 대기 |
| D04 | 체결/캔들 중복·충돌 영속 관리 | 원문 ID 정밀도, 동일 ID 다중 체결 보존, 정확한 페이지 중복 처리, 실제 재실행과 충돌 격리 검증 | 실데이터 저장/재입력 시험 통과; 실제 연속 및 전체 체결 미검증 |
| D05 | 자동 백업·장애 복구 | 무결성 검증, 마지막 성공본 원자 연결, 재기동/손상/복구 시험, 보존 및 비용 제한 확인 | 백업·해시·캐시 생성 확인; 실제 다음 복원/장기 보존 미완료 |
## P1 — 기존 매매기법 계승
- 세부 전략·+7% 급등 후 눌림·전일 변동성·00:15·다이버전스; 5분봉 집중/1분 정밀.
- 최초/현재 등급, 승급·강등·무효화·매도 이력, 시장 상황별 전환 및 외부 스킬 검증.
## P2 — 홈페이지 계승
- 60초 자동 상태 최신화, 즉시 필터링, 데이터 오류/검색 0건 구분, 상태·실패 표시.
## P3 — 탐지 정확도 독립 검증
- 원본 동등 입력 비교, 성공/실패/누락 대조, 탐지율·오탐률·위험·비용 포함 평가.
## 기존 고정 15개 연구 항목 (전부 미해결)
01 매매기법 선정의 정확성 부족
02 상황별 상승 유형 분류 부족
03 매매기법별 평가 기준 미정립
04 발견 조건과 진입 조건의 중복
05 실제 매수·매도 체결 검증 부족
06 추격 매수 판단 기준의 적절성 미검증
07 지지선·저항선 및 목표가 설정 문제
08 매매기법별 손절 기준 정밀화 부족
09 상황별 매도전략 검증 부족
10 등급과 실제 매매 성과의 관계 미검증
11 상승 가설의 무효화 조건 미검증
12 과거 정밀 데이터 확보 부족
13 성공 사례 중심의 표본 편향
14 원본 검색기와 개선 방식의 비교 부족
15 실시간 통합 및 운영 검증 미완료

상태는 근거에 따라 수정하되 항목 자체는 절대 삭제하지 않는다. 모의/코드/연결/실운영/독립 검증 분리. 자동주문, 거래 알림, 기존 전략/등급 조정, 비용 업그레이드는 승인 없이 변경 금지. 다음 작업은 이 문서에서 가장 높은 우선순위의 미해결 항목부터 이어간다. 

## 2026-12-19 01:38 KST 실제 진척 (고정 검증 근거)
- 실제 GitHub push 초기 기동 [50337809320](https://github.com/dydrl4997-crypto/---/actions/runs/50337809320): 01:30 확정봉, 489/489 원화 종목, 2606 요청/통신오류 0, 269초. 정상·조건부 69, 부분 251, 미검증 169. 거래 가능/주문/알림 전부 차단. 실제 최신 결과 및 Cloudflare 홈페이지 표시 일치. 예약 자체의 성공으로 오인 금지.
- D01: R7 원본 SHA256 5fb4142e33ba4295e0571c3b31ad9dc3a5745bfc9b22cfa000f4cc0625b8fa51, 무결성 OK; 418804 기존 봉(직접 14151/기존 스냅샷 404653), 실제 스냅샷 378652봉 합쳐 충돌 없는 고유 키 708413, 충돌 0, 원본 불변. 출처 및 품질 분리. R8 사설 자료 보존과 런타임 저장소 자동 연결은 별개.
- D02: 2494 -> 1515 활성 큐, 일치 834건 모두 firstSeen 유지/attempts 감소 없음. 이전의 1660건은 비활성 역사 보관(해결 판정 아님), 총 3175 고유 복구 기록. 신규 681건 포함. 실제 연속 두 번째 실행의 RESTORED 확인 필요.
- D03: main scheduler c3c67783d8dbcf8ec288e76635d6e1a41c6898df, 매시 01/16/31/46분. 이전 예약 두 실행이 모두 스킵된 원인(지연 가드) 수정. 96슬롯 모의 및 6개 회귀 통과, 실제 첫 실행 성공, 누락 8슬롯 표시. 실제 독립 예약 24시간 관측 후 기대 96슬롯과 실제 게시/실패/누락 횟수 대조.
- D04: 실제 동일 run 재이관 ALREADY_IMPORTED, 708413 고유 봉, 동일 페이지 16건 제외·원문 34개 페이지 보관·한도 초과 178개 누락 표시. 숫자 ID 정밀도/수량 보존. 캔들 충돌 격리는 모의 검증, 전체 체결 저장은 아니며 연속 실가동 미검증.
- D05: 실제 ZIP 상태 14493577 bytes/ SHA256 e1177e5c1a7936f30cb228a433c1035387ab1e0d6ba8e0cb0db0cfc38608bcdb, 아티팩트 17245447681 및 캐시 생성 성공; 읽어 해시 재검증 완료. 실운영은 1일 아티팩트+캐시(퇴거 가능), 해시 불일치 시 게시 차단. 장기 공용 저장소는 비활성 R2 및 비용 승인 보류로 연결 미완료. 새로운 유료 서비스 승인 없이 활성화 금지.
- 다음 실행 첫 조치: 이전 상태 receipt의 정확한 cache/artifact 복구 모드 RESTORED, firstSeen/attempts/중복 보존 및 cacheHits 실수치 확인; 실패할 경우 동일 번호에 오류 기록하고 수정. 420 종목의 품질 부족 및 178 미보존 페이지를 해결로 간주하지 않음. 기존 15개 연구 항목과 P1/P2/P3는 유지. UI 검색 버튼은 여전히 존재하며 P2 미해결.

- 사설 Library 백업 저장 성공: DARK-R8-P0-BACKUP-2026-12-19.zip, 40,919,640 bytes, SHA256 e25aa1e7ad3d8871334be286f7d419073ee8eb83462d905e2b8f56b29bf89280; DB/실제 상태/결과/이전 큐 4개 파일 해시 재검증 완료. 공개 repo에 원시 DB를 올리지 않음.


## 2026-12-21 22:35 KST — 신규 실시간 격리 시험 증거 (기존 항목 유지)
- 실제 run 50810527828/22:30 확정봉, 489종목, 정상 74/부분 276/무효 139, 2740 API 요청 오류0, 별도 11 시세요청 오류0, fresh 217/489. 신규 임시 SQLite 379343 candle variants·34 raw pages·1914 active gaps, 동일 보고서 SHA/run/state 대조, integrity OK, 로컬 홈페이지 reader fresh+stale guard 성공. state 14454271 bytes. P1/adaptive 미실행/실제 배포 및 영구 DB 미검증. 15개 과제 삭제/완료 처리 금지.
- 22:40 실제 운영 branch latest는 50575958347/12월20일 12:30. 최신 성공 격리 run을 운영 게시 성공으로 오인하지 않는다.
- 다음 작업/검증 기준 operational/LIVE_LINK_PROGRESS_2026-12-21.md 참고. D01–D05, P1/P2/P3 미완료 유지. 동일한 actual run 결과를 새 성과로 중복 집계하지 않는다.

## 2026-12-22 00시 야간 증거 (고정 15개 및 미해결 상태 유지)
- 22:45 실제 격리 복원 run 50813964068 성공/정확 cache 및 2 DB receipts/Node22 P0/P1/adaptive, 운영 새 게시 실패 지속. 상세 증거 `operational/NIGHT_2026-12-22_0010_KST.md`.
- 00:14 실제 새 격리 인접 슬롯 workflow run 50831426656/commit 1e32b8fd28349a3b79dfba7e34685a88e9e60cc2, 00:16 단계 9 진행 중. 동일 run 우선 확인, 중복 실행 금지. D02 비활성 동일 gap 복귀 reset 방지 격리 후보 20fb338dc1a372bd97b23040f35ee6840b64470b, synthetic before fail/after pass, 실제 검증 대기. 세 핵심 과제/승인/비용/성과 구분 `operational/NIGHT_2026-12-22_0016_KST.md`.

## 2026-12-22 01시 야간 증거 (기존 고정 15개 유지)
- 실제 50831426656 성공, 00:15/00:30 인접 실제 slot(하나의 Actions run, 두번째 private ordinal), v2 11조각/3 DB receipts/backup hash/2051 shared gap firstSeen·attempts 보존, actual 00:15 +7% arithmetic 9 검증, B+ watch1→0, local dashboard 60s/expiry. 운영 예약 86회 성공42 실패44, 신규 STATE_SIZE_LIMIT 50832380130, actual endpoint old historical. 상세 `operational/NIGHT_2026-12-22_0110_KST.md`.
- 신규 actual D02+exact membership journal equivalence run 50843428979/commit 5aa77f1ae4f034ed5a6c1cc42a76b8549d8791dc 진행 중. 반드시 결론/로그/artifact 먼저 확인, 중복 금지. Synthetic regression 및 actual R8 single-slot 378652 metadata 비교 성공, actual multi-slot reobservation 및 원격 durability 미확정. 실제 failure status-only local report 보호 성공, 운영 게시 미완료. 역사 매도 path Bithumb local GET403, 별도 후보만 준비. 상세 `operational/NIGHT_2026-12-22_0117_KST.md`.

## 2026-12-22 02시 야간 증거 (기존 고정 15개 및 운영 승인 조건 유지)
- 실제 50843428979 SUCCESS/01:15·01:30 인접 확정봉(동일 Actions run 내 둘째 private ordinal), 실제 gzip9 상한 초과→v2 자동 복원·일관성, 554057 variants/1558491 observations exact journal 동등성, DB backup/reopen SHA 검증. 비활성 복귀 큐 실제 표본 0: D02 해당 gate 미완료. 운영 main 예약 88회 성공42 실패46, 신규 STATE_SIZE_LIMIT 50843586566·50852885276, 공개 endpoint 50575958347/12월20일12:30 그대로. 상세 `operational/NIGHT_2026-12-22_0210_KST.md`.
- 신규 actual 50855308111/commit a7eefd664e7c3e67e110b37a6ccb7abe649ec0ed: 02:21 KST restored job step9 진행 중; 두 synthetic Node22 cache/artifact cross-runner jobs 성공(실제 자료 transport와 구분). 재실행 금지, 실제 결론/로그/summary artifact 먼저 확인. Actual R8 DB→원본 동일 raw SHA 재구성 후보, 누락·변조 차단 및 D02 deferred-history 후보 synthetic, 운영 미연결. 상세 `operational/NIGHT_2026-12-22_0219_KST.md`. 장기 DB/실제 Worker·별도 Actions run 간 실제 continuity·실제 수익성 미완료. 무단 비용·권한·main/pin/Worker·알림·자동주문·등급 변경 없음.

- 02:22 업데이트: **50855308111 SUCCESS** (02:15 KST 실제 새 단독 슬롯), 정상74/부분211/무효204, fresh 40/489, 2826 요청 오류0, gzip9 18966991 >18MiB→actual v2 20049173 verified, 신규 96155 candle variants·backup/reopen hash 일치. Actual historical 전체 prior B/B+ 2개 risk-veto branch 15m paths 확보, 실제 체결·수익 미검증; 1/3/5m 9개 중 2개 aggregation match/7개 불완전. Artifact 17461319838 ZIP SHA 및 log 3개 exact 일치. 별도 Actions run 간 인접 slot continuity/원격 durability/실제 게시 미완료, 고정 15개 그대로. `operational/NIGHT_2026-12-22_0222_KST.md` (commit 63a79782095c456d79ac723fe6d1bf1f9b2be0c0). 다음 회차 이 최신 완료 증거 기준, 무의미한 반복 금지.

## 2026-12-22 03시 야간 증거 (고정 15개/운영 승인 기준 그대로)
- Main 동일 commit 예약89회 성공42 실패47, 신규 실제 50862546078/03:00 slot/Node22 step18 STATE_SIZE_LIMIT, 489/60정상/188부분/241무효, 2952 요청0오류 fresh28; 게시 job skipped/artifact 없음. 운영 latest run50575958347/12-20 12:30 그대로. 실제 /api/integration-result 두 GET 60초 간격 SHA 동일, /dashboard 및 served JS 60초 timer/no-store/failure 보호 확인, 새 운영 게시 또는 실제 브라우저 timer 검증 아님.
- 신규 actual [50866427319](https://github.com/dydrl4997-crypto/---/actions/runs/50866427319), commit375e229ee544de1a1afdf0786760bc355de0bebf, job157001596000: step1–9 성공 (exact prior cache→actual DB+journal/meta→byte-identical raw/receipt repack+pinned Node22 boot); step10 new real slot 진행 중. 반드시 최신 결론/로그/summary artifact부터 확인, 재실행 금지. Local atomic multi-file generation+R8 exact reopen+CAS/누락/변조 차단 후보15cbe86c0410c8ad9c5a161f5e482c35f7fb6d05 / test0f561551c52457d458198d3fdcc578e3a8b31532 PASS. 원격 durability/실제 별도 Actions-run 인접 continuity/Worker 운영 게시 미완료. D1 official limits 및 실제 01:30 논리 row mutation 기반 projection direct migration free 한도 부족, 실제 사용량 미확인. 운영/비용/권한/알림/주문/등급 불변. 세 핵심과제 07시 인계 근거 `operational/NIGHT_2026-12-22_0318_KST.md` (commit b6a8b33bfc6db1ee4f993991098abc39ca61d570).

- 03:24 업데이트: **50866427319 SUCCESS** actual 03:15 slot, old actual v1 50575958347 DB→byte-identical original receipt+pinned Node22 boot→RECONSTRUCTED prior input real scan→new actual v2 automatic fallback→same final reopened DB exact older/new raw and new v2 chunk bytes, 2 receipts/integrity, backup SHA52fdc2fa7c1be5b4ba37a39e36208fbf0189b10e37e1b0a261f3166b32fe678a. 489/58정상/164부분/267무효, 3247 req0err/fresh33, 98202 new variants/557859 total, shared queue773 preserved, prior deferred139/actual returning0. Artifact17467127969 ZIP verified and five JSON exact log matches. Actual local evidence, NOT provider durability, 03:00 failed main→03:15 candidate adjacent timestamps but no state link. Actual P1 watch0/switch0/no performance, public publish false. 상세 `operational/NIGHT_2026-12-22_0324_KST.md` (commit115d0a09c30aee7d0a16c1e1780dd7794b6a6e80). 다음 회차 동일 run 중복 실행 금지. 고정15 및 승인 제한 유지.

## 2026-12-22 04시 야간 증거 (고정15/승인 기준 유지)
- 운영 동일 commit 예약90회 42성공/48실패, actual 50871240273/03:45 slot 489/56정상/158부분/275무효, 3316req 오류0/fresh25, Node22 step18 STATE_SIZE_LIMIT, publish skipped/artifact 없음. 실제 /api/integration-result unchanged old 50575958347/12-20 12:30. **실제 브라우저 60s 자동 재확인 실행** 화면 04:15:35 KST status, old report/stale 및 알림/주문 미활성 보호 확인. 운영 fresh publication 아직 미완료.
- Private exact SQLite page delta 후보 c35962a22aa04abdc5f42fe30225b39db6ca1da1/test fdeeeccf37402e6a9f64a57f1949c0e4883ab955, actual R8 static same historical run chain 8+1 pages, manifest+payload 4250B, exact source/target SHA/integrity/복원·누락/변조/잘못된 base 차단 PASS. Actual new-slot delta size는 아직 미측정. 장기 공급자 미연결.
- 신규 [50877736543](https://github.com/dydrl4997-crypto/---/actions/runs/50877736543) code bfd263ea829dd775f59927bccb026982755e17eb/job157040977129 step10 진행 중 04:17, old actual cache/integrity/Node22 original regression passed. Actual one fresh new slot, original quality gate reason aggregate + two-generation process-crash and concurrent CAS candidate (synthetic tiny PASS only until actual outcome). 반드시 최신 동일 run 로그/summary artifact 먼저 확인, 중복 금지. 상세 `operational/NIGHT_2026-12-22_0417_KST.md` (commit bb00f0f62fa2c6fe8ec22d41046bfe8c2ef8438b). Main/pin/Worker/권한/요금/알림/주문/등급 변경 없음. 기존 고정 연구15 그대로; 실제 원격 durability, 별도 Actions-run 인접 continuity, 실매매 성과 미검증.

- 04:24 업데이트: **50877736543 SUCCESS** real 04:15 slot 489/54정상/178부분/257무효, 2884req0err/fresh33; gzip9 19065043>18MiB→v2 20153450 verified. New100655 variants/560312 total, shared653 preserved, backup/reopen SHA c6d44dc8c28b2299322ebee67497457efe527ee0869e7882e06fad444bb2e901. Real two-gen process crash before pointer swap old protected, orphan verified/reused, concurrent CAS [0,92], old/new raw hash exact independent readback. Actual quality all456 stale have generated age>30s, earliest rule pre-slot338/age>120s63/generated>30s55, 257invalid each unusable core frame, no source HTTP/frame errors; 1032 recent gaps UNKNOWN kind, no synthetic. Actual grade/threshold untouched, no switch/position/performance. Artifact17470883316 SHA &3 log JSON exact. Local proof, not power-loss/provider/production publication; real incoming slot page delta and separate Actions-run adjacent verified continuity still unproved. Detail `operational/NIGHT_2026-12-22_0424_KST.md` (commit570d82773069b11c088ba6acc310bbd63edcf13b). Next check no duplicate scans, prioritize necessary real incoming delta + distinct slot quality/capacity if useful. Fixed15 unchanged.


## 2026-12-22 05시 야간 증거 (기존 고정 15개 및 승인 기준 유지)
- 직전 actual 50877736543 SUCCESS 확인, 동일 재실행 없음. 운영 main 동일 commit 예약92회 42성공/49실패/1진행 중(50888283347). 신규 actual 50880648553/04:30 slot 489/52정상/172부분/265무효, 2956 req0err/fresh34, Node22 step18 STATE_SIZE_LIMIT, 전송/cache/publish skipped. 실제 05:11 `/api/integration-result` HISTORICAL_RUN/GITHUB_RAW, exact prior 50575958347/12-20 12:30 receipt bbcd78cfc6db151e2e63733f45175955f801ef8647377e3a33967d499c94a56c unchanged; 실제 홈페이지 fresh publication 미완료, 기존 정상본 보호.
- 신규 actual [50888700813](https://github.com/dydrl4997-crypto/---/actions/runs/50888700813), commit57ccb77dbd98d52f7a598ec6ed54f367bc25b926/job157079019550 단계1–8 SUCCESS (pinned Node22 original P0/P1/adaptive, exact prior cache/backup verified), 단계9 진행 중 05:12. 실데이터 05:15/05:30 target, 실제 slot 미확정. **실제 incoming physical page delta로 복원한 DB에 다음 live slot append**, 두-delta exact SHA/integrity/누락/변조 차단/queue actual returning audit & original quality 두 슬롯 목적(이전 static R8/same underlying run delta와 다른 검증). 반드시 동일 run 최신 결론/로그/summary artifact `dark-sqlite-page-delta-summary` 우선, 중복 실행 금지. 상세 `operational/NIGHT_2026-12-22_0513_KST.md` (commit4f121e46d99e2e22c36e7cd5c7e862dad1ed5e90). 원격 지속 DB/D1 usage/실제 Worker fresh/별도 Actions-run 인접 continuity/매매성과 미검증; 진척 % 미산정. 운영 main/pin/Worker/권한/비용/알림/주문/등급 불변, 고정15 보존.


## 2026-12-22 06시 최종 야간 점검 증거 및 07:00 인계 (고정15/승인 기준 그대로)
- **50888700813 SUCCESS** (commit57ccb77dbd98d52f7a598ec6ed54f367bc25b926/job157079019550, artifact17477043529), actual 05:15→05:30 15m adjacent distinct slots/hashes in one job; second private ordinal5088870081302, not another Actions run. Node22 exact previous cache/original P0/P1/adaptive gates. gzip9 19112402/19142164 >18MiB → v2 opt-in20200192/20235762 verified. 05:15 489/48정상/174부분/267무효 fresh36, 05:30 489/48정상/260부분/181무효 fresh40; 3177→2310req0errors/cacheHits867; valid+fresh19→18. 102576 then733 new variants, final562966, trade bounded not full archive; shared534/2086 firstSeen+attempts preserved, conflicts0, inactive actual return0 unverified. Exact 3 DB run/receipt rows and actual backup/reopen SHA final66bee46a21445a613975ee9b1c53429bba1251bf143931f649346b643eda366d. **Actual incoming first catch-up page delta 11019130B and adjacent 2107095B incl manifests; reconstructed DB used next actual append; two-delta chain and corruption/wrong-base/missing rejection exact PASS**, original preserved, no remote/provider write. Journal equivalence not integrated here; separate prior actual proof retained. Adjacent sample projection 202281120B (192.91MiB)/96 slots delta, DB growth427819008B/96, logical D1 row writes310656/day estimated, not actual usage/cost; long-term/provider and separate Actions actual adjacent continuity unverified.
- Actual same operating commit93 schedule runs42 success/51 failure, **50 consecutive failed since last normal**, 05:15 run50888283347/job157077565908 (489/48/174/267 fresh38,3185req0err) &06:00 run50896502672/job157105765306 (489/47/223/219 fresh55,3247req0err) both step18 STATE_SIZE_LIMIT and transfer/cache/publication skipped. Through 06:00 25 expected 15m slots, 8 actual recorded main attempts failed, 17 no observed attempt; not 96-slot daily proof. 06:10 actual public endpoint same historical run50575958347/12-20 12:30 (41h40m old) response SHA27acc0018109ce5afbf9f7271ab15b63084728de9a844473969826fa8bf194c8, exact original latest/state receipt intact; fresh live publication unverified. 
- P1/strategy actual two slots watch0/switch0/no position or real PnL; balanced73→91/sensitive22→21 aggregates not same-symbol transitions; original gate arithmetic matched, invalid causes core unusable, all stale generated-age flag, no data synthesis. Earlier 00:15 +7% arithmetic and B+ watch, historical vetoed paths/1·3·5m limited evidence retained. No full same-input equivalence or real fills/exit performance. 
- Independent actual summary and review: ZIP SHA f9d3c7f41422ed4b51e33b9a76955427b447eea4a2d56cd49adbd6fdaeaaae42 verified, 11 aggregate JSON/8 exact log records. Retention-safe compact receipt evidence `operational/evidence/NIGHT_2026-12-22_0610_DELTA_SUMMARY.json` (a7036a90712ef33395f64a3d644ba8c26a4a8a31, exact readback); no raw DB/state export. Full 06:13 handoff/detail/three task table/15 unchanged `operational/NIGHT_2026-12-22_0613_KST.md` (b6de0a5f446d4f8888b0773a5f3f56ff2ce1e84f). No duplicate run. 07:00 report refresh actual main/endpoint before aggregate. All 15 remain unresolved/no progress % estimate, main/pin/Worker/permissions/cost/alerts/orders/criteria unchanged; explicit provider/production approval gates remain.
