# DARK storage resilience — 2026-12-18 KST
Scope: isolated research branch; no automatic deployment, scheduler, public route, order, alert, or grade changes. Production scanner and existing live pilot deployment unchanged.

## Changes
- Reserve the one-shot cycle and pending slot in a single atomic D1 batch using strict primary-key inserts. A duplicate or uncertain committed reservation is blocked before any Bithumb call. A failed slot insert rolls back the cycle. A crash after reservation leaves an auditable PENDING slot.
- Re-read and compare each persisted candle field and reconciled trade aggregate field with the original validated collection, not just JSON string presence. JSON corruption, differing payload, and unverified receipt fail closed.
- New standalone read-only recovery audit (max 60 minutes, 3 permitted symbols, two SQL statements): distinguish no intention to collect, missing planned slot, expired pending, upstream UNKNOWN, BAR_ONLY, reconciled aggregate, conflict, corrupted stored fields and inconsistent ledger membership. No invented historical data or automatic recovery. This tool is not published as a Worker route and does not replace the existing production audit.
- Unchanged 5 upstream / 25 statement caps and time-limited token; one named market and fixed minute. D1 must still validate actual remote rollback/duplicate and readback behavior.

## Evidence
- Node syntax checks: every local .mjs passed. Complete available suite: 182 tests, 182 passed, 0 failed; prior baseline 165. 12 additional source/bundled tests and 5 additional recovery/workload tests.
- Concurrent eight invocations yield exactly one success and seven 409 responses; only two fixture upstream calls. Failure at slot insert rolls back both rows; interruption after commit retains PENDING; syntactically valid but altered candle or invalid tape JSON fails readback; preexisting orphan is not replayed.
- Acceleration: 24 hours, 1,440 cycles, 4,320 reconciled synthetic slots, 8,640 mocked upstream requests, 14,400 SQLite table changes, 43,248 SQL statements (including 24 hourly audits), one database close/reopen, zero missing or corrupted slots. This uses file-backed SQLite with a D1-shaped adapter and simulated clock; it is not 24 wall-clock hours, not exchange data and not D1 billing.
- Bundle SHA256: b739e9bfbafc798f48942df1dccc8e10b589e4438c899a1ef36626e318462a8b.
- Cloudflare dashboard observed: existing isolated worker version 195f58a1 Ready at 100%, No URLs enabled, PILOT_DB binding present; last 24h 14 invocations, 0 shown errors. Dashboard lists removal of all three activation bindings. No change made to Cloudflare today during this stability stage.
- Prior real SOL test only: see LIVE_STORAGE_VALIDATION.md. No new real BTC/ETH data collected in this stage.

## Quota guard and unresolved gates
D1 Free current published allowance: 100k written rows and 5M read rows per day, 5 GB total. Source: https://developers.cloudflare.com/d1/platform/pricing/ . Prior SOL real run reported 6 billed row writes per market-minute; extrapolation only: three markets continuously ≈25,920 writes/day; 50 markets ≈432,000/day, above free limit. Actual batched accounting, indexes, existing account usages, failure and retry overhead and Worker/Bithumb limits are not measured by accelerated test. No full-market one-minute scheduler or paid upgrade approved. Recommend candidate-only pilot and a conservative quota stop, after verified real D1 metrics.
1. Remote private preview: deploy branch bundle only after reviewing static editor diagnostics, then gated one-minute BTC and ETH collection separately; independently read back D1 rows, repeat duplicate and disabled-path checks, remove temporary activation.
2. Run read-only forensic audit against actual pilot DB; do not synthesize historical trades or treat an absent planned slot as zero volume. Historical repair implementation and verified historical source remain open.
3. Cloudflare sustained collection, real D1 quota and outage behavior, a durable daily quota stop and restart behavior remain open. Real aggregate storage is not a raw trade archive; raw retention/size/cost policy needs review.
4. Existing 16 static editor diagnostics remain untriaged; Node syntax/test success does not clear Cloudflare editor diagnostics.
5. Restricted GitHub-to-Cloudflare automatic deployment not active; broad account edit token was not granted. Main unchanged.
6. Final scanner safety gate: use only verified evidence, confirm 15-minute closed-candle/1h trend analysis integration, then run shadow-mode acceptance and independent review. No trading, alert or scheduler activation until user approves.

## Independent remote read-only audit completed after branch creation
- Cloudflare D1 console SELECT with LEFT JOIN, json_extract and turnover comparison: prior real SOL minute retains RAW_RECONCILED / RECONCILED, exactly 1 attempt, 8 trades, TOTALS_MATCH. Fixture BTC reconciled (2 synthetic trades), ETH BAR_ONLY, SOL PENDING, unchanged.
- Separate aggregate SQL with json_each checked every registered cycle: FIXTURE 1 cycle / 3 planned / 3 stored / 0 orphan / 0 missing planned slots; READ_ONLY_PILOT 1 cycle / 1 planned / 1 stored / 0 orphan / 0 missing planned slots. Fixture gaps were intentionally simulated; these results do not establish completeness outside the registered time scope.
- Only SELECTs executed, no remote writes, no new exchange requests. This is manual inspection of existing database, not execution of the new recovery-audit module by Cloudflare.
