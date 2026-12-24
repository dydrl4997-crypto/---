# V108 automatic scan stability — 2026-12-24 KST (candidate / pre-deployment)

## Verified incident
- Morning full scan: scheduled 06:46, run 51451742577 created 07:19:26; frozen recovery waited to 07:31:01, used actual 07:30 candle cutoff, completed analysis 07:38:08, published 490 attempted markets (2,084 public calls / 0 errors). This was a delayed recovery, not a 06:45 result.
- Run 51453255493 waited behind the first run and deliberately skipped ALREADY_PUBLISHED_SLOT. The workflow was successful but no new snapshot was published.
- Focus run 51466195660 used 08:45 and published 45 markets. Run 51471222532 used 09:15 and published 49 markets with 232 calls / 0 errors. By the 10:12 KST inspection no later production run appeared in the repository's recent run list.
- Evidence: https://github.com/dydrl4997-crypto/---/actions/runs/51451742577 ; https://github.com/dydrl4997-crypto/---/actions/runs/51453255493 ; https://github.com/dydrl4997-crypto/---/actions/runs/51466195660 ; https://github.com/dydrl4997-crypto/---/actions/runs/51471222532
- Dominant observed problem is schedule delivery delay/gaps, not failure of those completed successful scans. Exact GitHub internal cause is not proven. GitHub documents that scheduled events can be delayed or dropped under load.

## Candidate change
- Keep all 66 original scheduled opportunities and 15-minute closed-slot operating policy intact.
- Add 66 secondary opportunities 5 minutes after the corresponding primary wake-up, in the same concurrency group, preserving cancel-in-progress:false. Duplicate closed slots skip prior to exchange requests. No new trading/alert permissions. No extra server, paid subscription, changes to strategy, grades, frozen engine pin, data/publish gates, request caps or storage caps.
- Existing full recovery requires starting in its safe window. A late full backup may wait for the next closed slot; it never falsely labels results as the original missed cutoff.
- Manual dispatch retains full_manual default, with optional scheduled_recovery mode for latest closed-slot recovery.
- Add explicit GitHub run summary PUBLISHED, NO_NEW_RESULT, FAILED_OR_NOT_RUN; record actual cutoff, scope and recovery reason. Existing publication verification and failure behavior preserved.
- Additional *runner starts* may be up to 132/day; actual market requests and storage caps remain unchanged per successful run. Extra runner opportunities can still contend for the queue and are not independent of GitHub's scheduler. Monitor before claiming punctuality; if not sufficient, consider separately approved independent trigger with scoped credentials. No additional paid service introduced.

## Verification
- Local: YAML validation, shell syntax, frozen engine and publication gate byte/structure comparison, existing recovery test PASS, 66 original + 66 backup slots, 198 simulated primary/missed/duplicate timing cases, 5 publication outcome cases PASS.
- GitHub isolated candidate CI run 51480181904: SUCCESS, frozen engine SHA 0ac20f766b22d0f8b6ead31859aa9445c39a99e3, Node 22, 198 synthetic timing cases and 5 synthetic summary outcomes PASS. No live API calls or publishing in this test.
- https://github.com/dydrl4997-crypto/---/actions/runs/51480181904
- Actual operation after merge is not verified by synthetic tests. Before declaring stability, inspect each eligible 15m slot over at least one full operating day, compare actual cutoff with each due slot, record misses, late starts and recovery, count unique publications, investigate any API/storage/manifest failures, and confirm website freshness; never count skips as newly published.
