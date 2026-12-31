import assert from 'node:assert/strict';
import {memInfo,parseJournal,unitSummary,oomSummary} from './memory-audit.mjs';
const m=memInfo('MemTotal: 1048576 kB\nMemAvailable: 204800 kB\nSwapTotal: 2097152 kB\nSwapFree: 1572864 kB\n');assert.equal(m.MemTotal,1024);assert.equal(m.MemAvailable,200);assert.equal(m.swapUsedMiB,512);assert.equal(m.Dirty,null);
const j=parseJournal('DARK_LIVE_RESOURCES {"freeMiB":2000,"memAvailableMiB":300,"swapTotalMiB":2048}\nDARK_LIVE_START {"kind":"FULL","slot":900000}\nDARK_SPEED_PHASE {"stage":"BASE","rssMiB":430,"ms":3000}\nDARK_SPEED_PHASE {"stage":"OPTIONAL","rssMiB":550,"ms":1000,"status":"SKIPPED_BUDGET_OR_TIME"}\nDARK_LIVE_VERIFIED {"scope":492}\nDARK_LIVE_RESOURCES {"memAvailableMiB":80}\nDARK_LIVE_FAILED {"error":"RESOURCE_GUARD"}');
assert.equal(j.runs[0].scope,492);assert.equal(j.runs[0].outcome,'VERIFIED');assert.equal(j.runs[1].failure,'RESOURCE_GUARD');assert.equal(j.phaseMaxNodeRssMiB.OPTIONAL,550);
assert.equal(unitSummary('MemoryPeak=1048576\nMemoryMax=infinity\nControlGroup=/system.slice/dark-live-scan.service').memoryPeakMiB,1);assert.equal(unitSummary('ControlGroup=/../bad').controlGroup,null);assert.equal(oomSummary('kernel: Out of memory\nfoo').matchingLogLines,1);
console.log('DARK_MEMORY_AUDIT_FIXTURE PASS (synthetic only; not server measurements)');
