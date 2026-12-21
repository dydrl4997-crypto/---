# 2026-12-22 08:16 KST — hybrid actual control result
Run [50922869159](https://github.com/dydrl4997-crypto/---/actions/runs/50922869159), commit 067d005ea4bb8fc4388f20d195594ac2b36f0132, job 157195682948, Node22 gate and actual live test SUCCESS, all job steps success. Actual summary artifact 17488434801, 649 bytes, digest sha256:139e39875690694c76708bad079b8d0b1b515111a4239a2c284087782bf2ae87; summary retained only, no private archive or raw market data published. Source log marker DARK_HYBRID_CONTROL at 08:16:09.457 KST.

- 08:15 actual closed slot (1797894900000), public Bithumb listing 489, both historical controls present. Scoped scan: 2/2 primary, valid0/partial2/invalid0, 18 scanner requests/0 errors, 3450ms. 1 additional market listing request and 1 final quote request, final 1/2 fresh, 0 quote errors. Not comparable to full elapsed runtime without caveat (small selected controls, reduced optional checks, cold private test, no durable transfer). P1 no observation5/balanced observed1, no current candidate asserted. Original criteria unchanged, no orders, alerts, provider writes or production publication.
- Real older feed 50575958347 12/20 12:30 was confirmed on live Cloudflare dashboard at today's inspection; stale currentPlan NEED_FULL_BASELINE. Historic B/B+ controls are not valid current entries or actual active B/B+ tracking, and 0 normal control results. Local private feed adapter preserved old report and labeled actual new scoped result HISTORICAL_CONTROL_ONLY. No deployed Worker modification. Production status still unresolved STATE_SIZE_LIMIT after full scan, latest checked main run50919337694. Do not infer resumed operational scanning or current data from isolated success.
- Next: actual fresh full baseline→adjacent targeted runner, independent remote durable state & scoped merge/recovery, actual same frozen input parity, 15m detection loss comparison/urgent lightweight watch and real Worker verified publication with approved secure persistence. Existing 15 issues and user 00:15/07–23 rules retained. Repeat polling same run only, do not re-run unnecessarily.

Compact logged summary:
```json
{
  "schema": "dark-hybrid-control-summary-v1",
  "baselineRunId": "50575958347",
  "baselineAsOf": 1797737400000,
  "selectedControls": 2,
  "ordersEnabled": false,
  "alertsEnabled": false,
  "providerWrites": false,
  "productionPublished": false,
  "execution": "HISTORICAL_CONTROLS_ONLY",
  "originalCriteriaChanged": false,
  "currentPlan": "NEED_FULL_BASELINE",
  "currentPlanReason": "STALE_OR_MISSED_SCHEDULED_FULL",
  "liveUniverse": 489,
  "controlsPresent": 2,
  "rawStatus": "PARTIAL",
  "scan": {
    "scope": 2,
    "valid": 0,
    "partial": 2,
    "invalid": 0,
    "requests": 18,
    "requestErrors": 0,
    "primaryCompleted": 2,
    "elapsedMs": 3450
  },
  "quote": {
    "eligible": 2,
    "requested": 2,
    "fresh": 1,
    "requests": 1,
    "errors": 0
  },
  "slot": 1797894900000,
  "localConnection": {
    "oldRun": "50575958347",
    "oldStatus": "HISTORICAL_RUN",
    "controlStatus": "HISTORICAL_CONTROL_ONLY"
  },
  "p1Counts": {
    "NO_OBSERVATION": 5,
    "BALANCED_OBSERVED": 1
  },
  "actualCurrentCandidateCount": null,
  "result": "SCOPED_CONTROL_OK"
}
```
