# V108 user-facing scanner — 2026-12-22 KST

## Verified live deployment
- Website: https://dark-scan-integration-pilot.dydrl4997.workers.dev/
- Production Cloudflare Worker: dark-scan-integration-pilot, version **539a8cb1 Active** (observed in Cloudflare editor). Prior production c3a2c7f3 preserved via archive delegation; aee637c5 had a temporary upstream 503. Second deployment succeeded after upstream fetch compatibility/fallback changes and propagation.
- Pinned UI and scan commit: bfe326281149d527c171cb50f4343f38dcc8a8ea.
- Current frontend in production visibly rendered the actual feed and ten Korean-name market cards, no B+ filter. Verified XRP text filter 1/10, strategy filter showed technical rebound only, B- filter showed 0/10 and scope warning, reset+refresh restored 10/10. Old results explicitly labeled 이전 확정봉 결과 · 현재 신호 아님.
- Health: V108-CURRENT-20261222, SCOPED_MANUAL_READ_ONLY, fullMarketCoverage=false, ordersEnabled=false, alertsEnabled=false, autoScheduleChanged=false.
- Initial wrapper and local tests are in this branch. Production 539a8cb1 includes a second upstream fetch compatibility fix (user agent, redirect follow, timeout, raw/contents fallback). Exact production wrapper source was not recovered in the final clipboard read; do not treat initial repo wrapper as a byte-exact backup. Before another deployment, export current active Worker source and inspect editor diagnostics.

## First real market scan
- Workflow: https://github.com/dydrl4997-crypto/---/actions/workflows/dark-v108-user-scan.yml (manual with optional comma-separated markets; no new cron).
- Successful run: https://github.com/dydrl4997-crypto/---/actions/runs/51056812138
- Cutoff: 2026-12-22 21:15 KST; completion 21:25:23 KST; rendered in production.
- Listing 489, verified fresh ticker 104, freshness unverified 385, liquidity/eligibility 65. Detailed scope 10 including BTC; 7 OK/3 partial. 63 public calls, zero reported errors. 30 strategy branches all ungraded; zero A/B/B- and zero entry allowed in THIS scope, not the whole market. One tape reconciliation confirmed (O); remaining tape not verified. 
- Feed branch dark-v108-user-feed, current-v108/latest.json and state.json only (~51.8 KB and 95 bytes respectively at first run). Raw candle/tape data ephemeral; no new persistent full history, no paid API, no automatic order or alert.
- Manual user link from website opens GitHub Actions Run workflow. Refresh reloads published feed, does not execute a scan. Repeat same slot is de-duplicated. 
- B+ removed; B preserved 65–79, A 80–100 with existing hard gates; B- unscored observation only. Three strategies, sensitive discovery then balanced validation, confirmed deviations, relative strength, whipsaw support recovery, distinct first/current grade. Entry blocked in this pilot. 
- See RECLAIM_RESEARCH_2026-12-22.md for dip research; small sample, observational and not a profit claim. Do not confuse synthetic tests and verified market data.
 
## Next
1. Reproduce an adjacent-slot manual run and verify report freshness and scope, then observe repeated B-/B transitions. 
2. Investigate 385 unverified ticker timestamps and three partial detail cases; don't label them no candidate. 
3. Validate current watch persistence and new/old data retention; establish quota measurements and durable exact backup of active Worker.
4. Only after validation implement the existing intended 07:00–23:00 KST operation (07/12/15 or user-agreed broad scans and bounded B-/B tracking). No schedule or alerts newly activated; no full-market detailed coverage claim.
