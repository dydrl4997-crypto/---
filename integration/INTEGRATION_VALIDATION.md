# DARK — Shadow integration pilot (2026-12-17 KST)

No deployment, live scheduling, alerts, trading, grade/entry override, or write to the original scanner. The historical data is not current market evidence.

## Verified locally
- R14 ZIP SHA-256: 13475cbff8f9c6d94d9e1c5ecc661edeb9531b76979dcbb863590387f93a0152. Original verifier passes with full sync/PNL/deployment still BLOCKED.
- Archived V110 actual snapshot, as-of 2026-12-03 23:00 KST: 487 reported symbols, 84 errors, source PARTIAL. The prior fullCoverage field is universe coverage, not data completeness. Manifest now explicitly retains PARTIAL and source_complete=false.
- The unchanged original V112 pipeline plus V106 market context generated and validated 13 research reports. Strategy V108, risk V107, tracking V109, momentum V92 and rebound V911 match archived JSON. Pullback, exit-wave and integrated report differences were observed; the R13 recorded P12/W04/W07 removals explain known label changes; complete per-row parity is not asserted. No live candidate or entry is approved.
- Separate historical V117 raw capture (not the V110 date): three markets reconciled, then ingested into unchanged V114 in an explicitly constructed fixture watch plan. 3 expected / 3 observed / 0 missing, OBSERVATION_ONLY. V114 validates summary, not raw tape itself; raw tape reconciliation is from collector. This does not prove live candidate eligibility.
- 95/95 Node tests (75 existing, 20 new). R14 verifier and original V112, V115, V116 tests also passed locally.
- Local gateway smoke with current worker and mocked ticker: /health, /dashboard, /api/integration-status return 200; existing dashboard retained. No actual network requests. Historical summary only.
- Only aggregate historical manifest and source hashes committed, not raw/captured data, position records, or original outputs.

## Reproduction
`node --test cloudflare-worker/*.test.mjs integration/*.test.mjs`
`node integration/verify-gateway.mjs`
For a private, independently verified R14 extraction and V110 capture: `node integration/run-shadow-replay.mjs EXTRACTED_R14 CAPTURED_SOURCE NEW_OUTPUT ORIGINAL_ZIP`. No existing output directory is overwritten.

## Remaining gates
Live universe capture and candle/transaction reconciliation, persistent storage, repair/backfill, quota and scheduler validation, dashboard publication, notification preview/dedup, position input, further original-report parity and independent production release review. No live activation until approved. Existing short-lived Cloudflare minute endpoint's cutoff is not extended here.
