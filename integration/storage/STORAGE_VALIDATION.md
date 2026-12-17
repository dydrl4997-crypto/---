# DARK storage / recovery pilot — 2026-12-17 KST

Scope: isolated GitHub test branch. No live Cloudflare D1 database, production Worker binding, deployment, cron, alerts, order API, strategy/grade override or paid change. The original R14 archive and previously deployed worker are unchanged.

## Implemented
- D1-compatible SQL migration and prepared-statement/atomic batch storage adapter. Separate FIXTURE and READ_ONLY_PILOT partitions, only BTC/ETH/SOL, one closed one-minute watch plan.
- Persist expected slots before collection. Distinguish UNPLANNED, pending, missing, unknown, bar-only, raw-reconciled and conflicting evidence. No invented zero candles or synthetic trade flow.
- Preserve first evidence and quarantine contradictory verified summaries. A bar-only record upgrades only with the same independently reconciled bar. Identical writes and completed collection are idempotent.
- Durable reservation lease (30 seconds, at most two claims per slot), stale reservation tokens denied, rate-limit hold (60 seconds) across symbols, cycles and database reopen. Late rate-limit signals can halt future acquisition without treating the late data as fresh. This cannot protect a response that is never committed due to process/DB failure.
- Internal one-shot runner uses existing V117-derived collector; it is not an HTTP endpoint or scheduler. Stop collection on storage failure or HTTP 429/418. No unrestricted backfill: old records need independent historical review, and expired trade flow is not manufactured.
- Read-only aggregate status gateway (local smoke only). DB failure returns 503. No public write path, price records, private data or candidate signals.

## Actual local tests
- 124/124 Node tests (95 retained plus 29 storage tests), including the original collector with synthetic inputs, real SQLite transactions, on-disk restart and rollback, retry cap, rate-limit hold after reopening, stale data and fixture isolation. The SQLite adapter mimics the D1 binding surface; it is NOT remote D1 or a Cloudflare emulator.
- 60-minute synthetic workload: 180/180 verified slots, 600 SQLite table changes, 360 mocked (not live) exchange API calls, 1,801 SQL statements including audit. No live market data collected.
- Original R14 verifier, original V112/V115/V116 tests, and original V911 gap tests (six PASS statements) pass locally. The single-newline V911 workflow is restored only on this pilot branch with the pinned original test, not a placeholder success.
- Existing health/dashboard/integration-status routes and new storage status route tested with mocked data. Source status remains historical PARTIAL; the 84 historical source errors are not repaired.

## Free-plan budget (estimate, not measured remote usage)
- Cloudflare D1 official pricing: https://developers.cloudflare.com/d1/platform/pricing/ . 100,000 rows written/day, 5 million rows read/day, 5 GB account-wide; indexes add billed rows and UTC daily reset. D1 query limits: https://developers.cloudflare.com/d1/platform/limits/ . Batch semantics: https://developers.cloudflare.com/d1/worker-api/d1-database/ .
- 487 markets x 1,440 minutes = 701,280 slots/day even before indexes/metadata, so NOT a viable per-minute D1 full-universe scheme on free tier.
- 3-market pilot x 1,440 minutes = 4,320 slots/day. The local workload implies ~14,400 table changes/day under the normal first-attempt path. A deliberately conservative 2x row/index estimate gives ~28,800 billed row writes/day before other account usage. With up to two claims and two record state changes per slot, plus one cycle row and rate hold, a planning upper case is 17 table changes/cycle (~24,480/day, ~48,960 estimated rows including a 2x multiplier). Actual D1 metadata and account aggregate usage must be measured before scheduling. This is not an enforced account-level quota cap, a billing guarantee, or a real live daily workload. Other account databases, reads, storage, requests, migration and retention cleanup consume quota.
- One ordinary 3-market runner invocation uses 30 SQL statements and up to 15 upstream calls. A rate-limit hold may add a statement; remote Workers/D1 request and execution limits still need runtime measurement. No scheduled invocation configured.
- Proposed remote pilot only after verifying existing free account and creating an isolated test D1, applying the migration and binding explicitly. Retention/export, quota stop gates and backup restore on real D1 are mandatory before broad expansion. No automatic deletion configured.

## Unfinished
Remote D1 provisioning/migration/binding and real runtime test; durable archive/retention policy; actual source backfill (84 errors), independent live data reconcile, global usage enforcement, 15-minute scheduler, dashboard publication and notification preview. This stage deliberately fails closed; it cannot reconstruct expired raw trades merely from a bar.
