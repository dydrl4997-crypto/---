# Live integration first connection — 2026-12-18 KST
Run: https://github.com/dydrl4997-crypto/---/actions/runs/50310961601
GitHub Actions job 155188802960: success; pinned r14 hash verified. One push-triggered run from dedicated branch only, no cron, read-only permissions.
At 23:00 KST: 489/489 actual KRW ticker snapshots, 5 sampled markets (BTC, ETH, SOL, USDT, XRP), 5 valid / 0 partial / 0 invalid; unchanged common research pipeline completed, website result built and evidence artifact uploaded (17233361749). 67 scanner requests (not total discovery calls). Technical subset only; no full-market technical scan, no orders, alerts or entry permission.
Dashboard worker renders exact GitHub-produced snapshot, marks historical results after one analysis slot, fails closed on missing or invalid data. Local renderer checked against actual result; remote Cloudflare deployment must be separately verified. No D1 full raw-market storage needed.

## Cloudflare end-to-end verification
Separate Worker: dark-scan-integration-pilot; active deployed version adeb7c03.
Dashboard: https://dark-scan-integration-pilot.dydrl4997.workers.dev/dashboard
JSON: https://dark-scan-integration-pilot.dydrl4997.workers.dev/api/integration-result
Initial remote report fetch returned HTTP 503; updated fetch logic and verified active dashboard and JSON independently display GITHUB_RAW, the exact run ID 50310961601, ticker 489/489, 5 detailed markets. Root cause of initial failure not established. GitHub Contents API is an alternate route; if both remote fetches fail, the embedded verified snapshot is explicitly labeled historical/manual with failures, never a fresh signal. Exact deployed Worker SHA256 d23b0a2cfe9085b7c2c8a6e3ad13a9a454b600f9efcc9993c49f1fbd318dfec4. Local tests of direct, alternate, historical, malformed/unsafe remote rejection and read-only enforcement passed.
This verifies one end-to-end real sample, not continuous operation, automated publication, market-wide detailed scan or trade-tape reconciliation. Existing main branch, production Workers and storage unchanged; no scheduled scans, alerts, trades or paid upgrades enabled.
