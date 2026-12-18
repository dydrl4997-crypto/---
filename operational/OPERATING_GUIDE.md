# DARK operational research scanner
- Existing pinned r14 package and strategy code are unchanged.
- Branch: dark-live-integration-once. Production main and pre-existing production Worker / D1 untouched.
- Worker: dark-scan-integration-pilot, deployment 59fa1b70, SHA256 ce5df3cc2e5734fc93649e73a87b4111fb1647d71a51b6627a39b0af12338925.
- Full market: https://dark-scan-integration-pilot.dydrl4997.workers.dev/dashboard
- Historical five-market sample: https://dark-scan-integration-pilot.dydrl4997.workers.dev/sample
- API: /api/integration-result.
- Manual workflow: Dark V121 Watch Selection Shadow; select dark-live-integration-once branch. No cron; the single verification push trigger is removed after the run.
- Full scan checks complete KRW ticker and all four requested candle frame coverage; each coin's validity is separate. All output is research-only; no buy/sell instructions or alerts.
- A successful workflow publishes only a compact JSON on the dedicated branch, under a separate short-lived job token; rejects stale or non-newer slot, changed branch head, mismatched run, or incomplete coverage. No direct Cloudflare writes, API keys, or storage migration.
- Run budget 420s within 15-minute closed-candle slot, request starts spaced by 100ms, existing retry/data/repair/tape logic. Cold-start only; no cross-run candle cache or tracking state persistence verified.
- Result retrieval has two GitHub routes. Missing/unverified report is explicit; expired data marked historical. Filter by Korean name/ticker, strategy and grade. Results paginated 30 markets per view.
- Offline regression: node operational/test-dashboard.mjs (synthetic full report never published as real); live historical sample search confirmed in browser.
- Before continuous operation: verify actual full run and auto-publication, repeat on distinct slots, measure rate-limit errors/latency/quotas, verify rolling candle reuse, track detection/false positives and alerts dedupe; approve scheduling separately.

## Actual first full-market run, 2026-12-18 23:15 KST
- Run 50313741286, both jobs success. Exact full scope 489/489 and 1956/1956 primary frame attempts, 1580 latest fresh frames. Source PARTIAL: 30 OK, 36 QUALIFIED, 220 PARTIAL, 203 INVALID; 2926 requests, 0 request errors, 300.515 seconds. 60/60 selected flow checks verified, official notices OK.
- Auto publication job 155201651463 committed the same run's report to operational/latest.json (46dc6cc prefix), Cloudflare actual direct GitHub retrieval confirmed, all 489 accessible over 17 pages. Live UI Korean name + strategy filter returned three Ethereum-name matches.
- Diagnostic artifact 17234292695 matched published SHA256; 116 markets at >= 300m KRW rolling 24h turnover, 61 normal/qualified, 47 partial, 8 invalid. Of 203 invalid rows, 114 had missing latest 15m candle. Of 220 partial rows, 203 lacked required continuous 25 15m bars; 150 lacked required continuous 49 hourly bars; overlap exists. No candle retrieval exceptions found. Gaps may reflect no trades or unknown data; do not fill without evidence.
- All 161 active strategy branches remained UNRATED, core pass 0; all had QUOTE_UNVERIFIED_AT_REPORT. Initial quote age exceeded four minutes by finish, so final quote refresh is added to next manual run using original tickerSnapshot and v110 candidate-evidence sidecar. Original technical conditions remain unchanged. Local mocked freshness/429 tests passed; second actual full run with refreshed quote is not yet verified.
- New publication payload adds final quote coverage and actual 24h turnover per market, without changing original grades. Current report remains historical evidence; next run must validate the added fields.
