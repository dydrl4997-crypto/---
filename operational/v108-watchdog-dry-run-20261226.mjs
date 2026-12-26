// V108 watchdog dry-run only. No I/O, no token, no production dispatch.
// Caller must obtain validated, fresh manifests and GitHub actions status.
export function plannedSlot(nowMs) {
  if (!Number.isSafeInteger(nowMs)) return null;
  const slot = Math.floor(nowMs / 900000) * 900000;
  const kst = new Date(slot + 9*3600000);
  const h = kst.getUTCHours(), m = kst.getUTCMinutes();
  if (h === 6 && m === 45 || h === 15 && m === 0) return {slot, kind:'FULL'};
  if (h >= 7 && h < 23 || h === 23 && m === 0) return {slot, kind:'TRACK'};
  return null;
}
export function dryRunDecision({scheduledAt, now, state, active, manifest, budgetOk}) {
  if (!Number.isSafeInteger(scheduledAt) || !Number.isSafeInteger(now) || now < scheduledAt) return {action:'SKIP',reason:'INVALID_CLOCK'};
  const p=plannedSlot(scheduledAt);
  if (!p || scheduledAt !== p.slot + 4*60000) return {action:'SKIP',reason:'OFF_OR_WRONG_TRIGGER'};
  if (now > p.slot + 9*60000 || plannedSlot(now)?.slot !== p.slot) return {action:'SKIP',reason:'STALE_TRIGGER'};
  if (state !== 'VERIFIED' || typeof active !== 'boolean' || budgetOk !== true || !manifest || !Number.isSafeInteger(manifest.full) || !Number.isSafeInteger(manifest.track) || manifest.full > now || manifest.track > now) return {action:'SKIP',reason:'UNKNOWN_STATE_OR_BUDGET'};
  if (p.kind==='FULL' && manifest.full >= p.slot || p.kind==='TRACK' && (manifest.track >= p.slot || manifest.full >= p.slot)) return {action:'SKIP',reason:'ALREADY_PUBLISHED'};
  if (active) return {action:'SKIP',reason:'RUN_ACTIVE'};
  return {action:'WOULD_DISPATCH',mode:'scheduled_recovery',slot:p.slot,kind:p.kind};
}

// Reproduce the 16 pure cases; no network. node operational/v108-watchdog-dry-run-20261226.mjs
const cases = [
  [
    "early full 06:49",
    "2026-12-26T06:49:00+09:00",
    {},
    "WOULD_DISPATCH"
  ],
  [
    "focus 07:04",
    "2026-12-26T07:04:00+09:00",
    {},
    "WOULD_DISPATCH"
  ],
  [
    "afternoon full 15:04",
    "2026-12-26T15:04:00+09:00",
    {},
    "WOULD_DISPATCH"
  ],
  [
    "last slot 23:04",
    "2026-12-26T23:04:00+09:00",
    {},
    "WOULD_DISPATCH"
  ],
  [
    "overnight",
    "2026-12-26T00:04:00+09:00",
    {},
    "OFF_OR_WRONG_TRIGGER"
  ],
  [
    "before 06:45",
    "2026-12-26T06:34:00+09:00",
    {},
    "OFF_OR_WRONG_TRIGGER"
  ],
  [
    "wrong trigger +6",
    "2026-12-26T07:06:00+09:00",
    {},
    "OFF_OR_WRONG_TRIGGER"
  ],
  [
    "active run",
    "2026-12-26T07:04:00+09:00",
    {
      "active": true
    },
    "RUN_ACTIVE"
  ],
  [
    "unknown active",
    "2026-12-26T07:04:00+09:00",
    {
      "active": null
    },
    "UNKNOWN_STATE_OR_BUDGET"
  ],
  [
    "unknown state",
    "2026-12-26T07:04:00+09:00",
    {
      "state": "UNKNOWN"
    },
    "UNKNOWN_STATE_OR_BUDGET"
  ],
  [
    "budget exhausted",
    "2026-12-26T07:04:00+09:00",
    {
      "budgetOk": false
    },
    "UNKNOWN_STATE_OR_BUDGET"
  ],
  [
    "same focus slot",
    "2026-12-26T07:04:00+09:00",
    {
      "track": "SAME"
    },
    "ALREADY_PUBLISHED"
  ],
  [
    "same full slot",
    "2026-12-26T06:49:00+09:00",
    {
      "full": "SAME"
    },
    "ALREADY_PUBLISHED"
  ],
  [
    "late arrival",
    "2026-12-26T07:04:00+09:00",
    {
      "delay": 6
    },
    "STALE_TRIGGER"
  ],
  [
    "clock moved backward",
    "2026-12-26T07:04:00+09:00",
    {
      "delay": -1
    },
    "INVALID_CLOCK"
  ],
  [
    "future manifest",
    "2026-12-26T07:04:00+09:00",
    {
      "full": "FUTURE"
    },
    "UNKNOWN_STATE_OR_BUDGET"
  ]
];
export function selfTest(){
 let coverage=0;const from=Date.parse('2026-12-26T00:00:00+09:00');
 for(let i=0;i<96;i++)if(plannedSlot(from+i*900000))coverage++;
 if(coverage!==66)throw Error('unexpected coverage '+coverage);
 const results=cases.map(([name,t,opts,expected])=>{let scheduledAt=Date.parse(t),slot=Math.floor(scheduledAt/900000)*900000;let value=v=>v==='SAME'?slot:v==='FUTURE'?scheduledAt+60000:slot-900000;let got=dryRunDecision({scheduledAt,now:scheduledAt+(opts.delay??0)*60000,state:opts.state??'VERIFIED',active:Object.hasOwn(opts,'active')?opts.active:false,manifest:{full:value(opts.full),track:value(opts.track)},budgetOk:opts.budgetOk??true});return {name,expected,actual:got.reason??got.action,pass:(got.reason??got.action)===expected}});
 if(results.some(x=>!x.pass))throw Error(JSON.stringify(results));return {coverage,passed:results.length,total:results.length,results};
}
if(typeof process!=='undefined'&&process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href)console.log(JSON.stringify(selfTest(),null,2));
