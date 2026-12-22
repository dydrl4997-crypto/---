# Scanner upgrade V2 — 2026-12-22 KST
Status: development candidate, archive parity verified, not deployed. No paid services, real exchange calls, alerts, orders, or main/Worker production mutation during replay.

## Evidence
- Source: verified archived Bithumb states, last successful publication run 50575958347, 489 observed markets, 4 frames per market, closed slots 2026-12-20 12:15 and 12:30 KST.
- V1 commit 40ef76c8270abf62ed4345548882e8f34e9efc15; replay run 50946913894, job 157276539144. Parity passed but reject V1 due to excess requests from old gaps.
- V2 commit b98645bb50932b03b617600a3506e8d0e43b0a3e; replay run 50947365245, job 157278051009. All workflow steps passed. Both are virtual request counts served from real archived candles, not new exchange API traffic.
- Pinned scanner module original SHA-256 aa87a00b0bb6e6feb8fef59b46527dc696c1da3d521c8eef059fb3c8b9369963; candidate hook module 64991988c8c2dd0137f97d7b087206dbb3b773999f3cd25c27058f0eea28796d.
- Archive receipt SHA-256 bbcd78cfc6db151e2e63733f45175955f801ef8647377e3a33967d499c94a56c.

| Warm replay, second slot | Incumbent | V1 | V2 |
|---|---:|---:|---:|
| Virtual requests (all) | 1037 | 1620 | 1037 |
| Candle rows | 19775 | 298370 | 19775 |
| Serialized JSON bytes | 4632745 | 70252051 | 4632745 |
| Per-market decisions matching incumbent | 489 | 489 | 489 |

V2 reproduces incumbent load, not a proven additional live savings. Synthetic 40-market boundary harness suggests lower rows on a new 4h boundary (9920 vs 2560, 162 requests each); real boundary remains unverified. V2 proof state separates verified response boundary and latest verified candle; preserves genuine gaps, overlap checks, hashes, fail-closed on conflict. 24h audit interval is trial policy; old corrections outside overlap not detected until re-audit. 1005 incremental / 20 full (13 backfill,7 short cache) / 931 reuse; 1956 response proofs, not 1956 valid fresh frames. Original health/repair gates unchanged. Downstream strategy/risk/context/wave/P1 489/489 parity each. Quality 64/318/107 valid/partial/invalid first slot, 66/228/195 second slot. All V108 strategy grades 1467 UNRATED, P1 candidates zero, no historical ticker/actual tape; this does NOT establish accuracy for actionable A/B/B+ entries, returns, or live operations.

## Next gates
1. Closed-slot actual public read-only V2 vs incumbent, including actual 4h boundary and non-UNRATED decisions; verify latest authority, backfill and tamper gates; log request/bytes/latency. Stop on 429 or quota limits; no paid API.
2. Durable private state growth and restore across independent executions; last main run 50942489505 failed STATE_SIZE_LIMIT after scanning 489/489, 2772 requests with zero errors. Last good publication 50575958347. No resolution claimed.
3. After above, verify existing B/B+ tracking, grade promotion alerts, hybrid full scans (07/12/15/18/21/23 KST plus one minute), 15-minute watch cadence, existing midnight rules and mobile freshness/display. Do not change production schedule or deploy until verified and approved.
4. No invented historical flow or candles; never lower quality gates to save storage.
