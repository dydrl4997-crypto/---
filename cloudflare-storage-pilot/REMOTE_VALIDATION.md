# DARK D1 remote connection gate — 2026-12-18 KST

**Current state: PREPARED, NOT DEPLOYED.** Existing Cloudflare production/pilot worker, GitHub main, strategy modules, alerts and orders unchanged. Cloudflare control plane currently requires sign-in; no new D1 DB or Worker has been created. No paid change.

## Local and CI test scope
- Inherit the existing verified storage migration, ledger and shadow bridge instead of rewriting them.
- New isolated read-only Worker checks an exact, synthetic three-slot seed, including null tape on BAR_ONLY, known missing slot, three unplanned slots and separation from READ_ONLY_PILOT namespace.
- Seed executes twice without duplicate rows; real SQLite file reopen checked. Independent nine new tests, 133 total locally, including binding failure, empty schema/seed, corrupted data, mode contamination, missing usage metadata, unexpected writes, disabled/expired/excessive activation, no external write route and safe errors.
- Cloudflare D1 runtime not yet tested. SQLite adapter is not a real D1 remote service. All values are synthetic, not Bithumb data. No trading or scheduler.

## Remote steps (requires authorised Cloudflare account session)
1. Verify existing Workers/D1 plan is Free and current account resource/usage limits allow the test. Do not upgrade or reuse a production database. Create a **new isolated** D1 database named dark-storage-pilot; verify its name/UUID and no pre-existing data. If the name exists and ownership/purpose are ambiguous, stop.
2. In that database's authenticated SQL console apply the unchanged integration/storage/0001_pilot.sql. Apply cloudflare-storage-pilot/fixture.sql. Execute its final SELECT in a second request, then reapply the two seed INSERTs and verify count remains 3. If any error occurs, preserve evidence and stop.
3. Create separate Worker named dark-storage-pilot from this test branch, root directory cloudflare-storage-pilot. Copy wrangler.jsonc.example to wrangler.jsonc and replace placeholder with verified isolated database UUID. Use only that database binding (PILOT_DB). Do not alter the existing dark-trading-lab Worker, production branch, or its DB bindings. No route, workers.dev URL, preview URL, cron, public mutation endpoint, API credentials or permission expansion configured by default.
4. Only through authenticated Worker preview/invocation, configure PILOT_PROOF_UNTIL_MS as a string UTC epoch milliseconds 5–10 min ahead. Proof rejects missing, expired, malformed or more-than-15-minute windows. GET /health is reachability only; GET /api/storage-proof must return 200 FIXTURE_MATCH, 3 statements and measured 0 rows_written, with 1 RAW_RECONCILED, 1 BAR_ONLY, 1 MISSING, 3 UNPLANNED and fixture_isolated true. If no authenticated invocation is available, stop rather than open a permanent public route. Record actual D1 usage metadata and repeat read before disabling the activation.
5. Remove the activation setting after the test, leave routes/schedules disabled. Do not mark live storage, full scanner, or trading ready. Remote SQL seed plus read proof is not verification of live collector writes; that needs a separately authorised bounded private one-shot test and account quota gating.

Cloudflare D1 getting started: https://developers.cloudflare.com/d1/get-started/
Migrations: https://developers.cloudflare.com/d1/reference/migrations/
Workers Builds configuration: https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
