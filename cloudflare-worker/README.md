# DARK Cloudflare connectivity pilot v0.1.0

Separate read-only connectivity check. No credentials, private data, market data, scheduled jobs, order placement, storage, or existing scanner integration. The public health response indicates only Worker reachability; it does not imply the market data pipeline is healthy.

Cloudflare Workers Builds: project name dark-trading-lab; root directory cloudflare-worker; build command node --test worker.test.mjs; deploy command npx wrangler deploy; preview builds off. Select the pilot branch if the setup UI permits, otherwise merge only after owner approval. Do not add secrets to this public repository.

Local verification: Node 22.16.0, node --test worker.test.mjs (8 passed), node --check worker.mjs. Wrangler deployment and remote smoke tests remain pending. After deployment, GET /health must return 200 with market_data=not_connected and trading=disabled; GET /trade must return 404; POST /health must return 405. Stop on failure. No existing scanner files or workflows changed.

## Deployment retry checklist

- Set production branch to `dark-cloudflare-pilot` and save; root directory must be `cloudflare-worker`.
- Do not retry historical `main` builds: Cloudflare retries their original branch and commit. A fresh push on the configured production branch should trigger a new build.
- 2026-12-15 re-verification: Node v22.16.0, 8/8 tests passed, syntax check passed. Local worker and test Git blob hashes match the committed files (04e9d88a41ad5f7c76ff2a5f0ec45093459ea12c and 3fe1ed4e5a26c3126fb505d4559d26f47c8b8cd0). No runtime code changes. Remote deployment remains unverified.

## 2026-12-16 KST — v0.2.2 ticker dashboard

- v0.2.1 live GET /api/ticker returned status ok and BTC/ETH/SOL KRW quotes in direct browser verification. v0.2.1 dashboard was reachable at 17:35 KST.
- v0.2.2 adds request-driven quote cards, Korean coin names, exchange response timestamps, a manual refresh link, fail-closed display and short per-isolate request reuse (15s success, 30s failure). No automatic polling or persistent storage. The /health market_data field remains not_connected for the full scanner pipeline; ticker capability is separately marked on_demand_pilot.
- Local Node v24.24.0: syntax check and 22/22 offline tests passed; committed worker/test content matched local. Code commit 08518ef1b379c4ea4f3a86abe5b4dce6877c52ba. Live v0.2.2 deployment and browser smoke verification pending at time of this record.
- No main changes, orders, alerts, paid changes, private API keys or permission changes. Next: candle/trade samples, gap validation, storage, existing scanner integration.

## v0.2.3 runtime compatibility hardening

Replaced cross-request in-flight promise sharing with reuse of completed plain public ticker values only; concurrent cold requests have independent fetches. This avoids cross-request I/O context risk identified in Cloudflare's official best practices and errors documentation. Per-isolate reuse is opportunistic, not a global guarantee. Node 24.24.0 syntax and 23/23 offline tests passed. Worker and test bytes verified against GitHub; code commit f9a93b237a7d7f1be4376f90eaf451841a582516. Actual deployment verification pending. No additional fees or permissions requested.

## v0.2.4 live incident follow-up

At 17:36 KST v0.2.2 rendered all three ticker cards but failed closed (GET /api/ticker returned HTTP 503, FETCH_OR_VALIDATION_FAILED); the root cause is not yet established. Direct upstream browser access returned 403 in that browser only, not proof of exchange outage. v0.2.4 preserves the existing 120-second freshness guard and adds reason codes, affected market and timestamp age when applicable, distinguishes transport/timeout/redirect/HTTP/JSON/schema failures, and requests no-cache upstream. Node 24.24.0: 25/25 offline tests and syntax check passed; verified committed source and test bytes. Code commit 80231e3133a656cc0822524e8cc0eb5c9af662d6. Live deployment confirmation pending at record time.
