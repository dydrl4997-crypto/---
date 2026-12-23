# V108 quality completion — 2026-12-23 KST

## Prior status
18:30 full 490 attempted, 28 archive OK, 240 partial, 222 invalid. 20:00 scheduled focus 52, 1 B branch, 2 B- branches, 224 public calls, 0 errors (run 51317322126). Recovery scheduler recurring focus publication verified. No automatic orders, alerts or position submission.

## Development
- New recent per-strategy real-window diagnostics match original V108 mandatory windows (PULLBACK 15m25/1h65; REBOUND 15m25/1h48/4h24; MOMENTUM 15m32/1h24). Old archive quality is preserved; actual current core checked separately. Confirmed no-trade intervals only give a zero-activity time-grid marker with last actual close for research SMA/volume MA; unknowns stop the series. No synthetic OHLCV, no grade or stop threshold changes.
- Prioritize latest essential-window gap targets, trade-present proof and liquidity, preserve 24/12 target and 2550 request limits.
- Optional candidate tape pass bounded 12 full/6 focus, fail-closed fallback keeps verified baseline. Reconcile actual candle turnover, volume and extrema. Three-way matched test controls evaluation time and separates tape from quote refresh. Ungraded sensitive queue cap 80, 4h expiry, <=8 existing focus slots with current fresh >=300m KRW turnover, existing grade watches prioritized. Seed only from manifest/hash-verified baseline.
- Critical profile input bug: aggregate PARTIAL status prevented original QUALIFIED profile review gate even when strategy recent windows were entirely real. Adapter passes existing QUALIFIED **only locally inside that strategy's profile** with real exact recent windows, matching current candleEnds, no warning, no entry-excluded source. Raw archive status and all independent frozen core/price/volume/flow/quote/stop gates unchanged.
- UI asset prepared at 90f632ddce2f8b866382ba7c93089dbb73867003, displays archive vs recent quality and candidate stage, without claiming entry.
- Frozen R14 ZIP unchanged. Local regression tests passed. Stage pin fcc3172add8dfcb1875b661e905648d69b1411cc; earlier stage run 51322896582 succeeded. Expanded stage run 51323810500 pending.

## First live stage (actual 20:30 KST cutoff)
20 selected symbols, 82 calls, 0 errors. Old archive OK 13/20, recent any strategy real window 19/20. Selected sample not random, not whole market or before-after accuracy. No eligible new candidates during this cutoff; actual tape improvement not demonstrated at this cutoff. Yesterday 18:45 prior stage 3/3 reconciled but quote/tape confounded, separate comparison now built.

## First historical stage
490 current-listed market attempts, only 47 complete continuous 97-bar (15m) day series; 2 verified >=10% close-to-close winners, 2 controls, 521 calls, 0 API errors. Both winners had zero archive-OK slots across 24 fixed two-hour observations but 21 recent-ready slots. Only 1/2 sensitive and 0/2 balanced first observations precede first +10% closing threshold. This is retrospective selected-cohort research, not hit rate or profitability. Current listing and warning survivorship/availability bias, no historical tape or ticker. Expanded stage uses exact KST midnight actual 4h close endpoints, while explicitly labeling incomplete 15m path and turnover limits, avoiding unjustified exclusions from winner selection. No grade profitability claim; reserve enough cases for independent holdout later.
