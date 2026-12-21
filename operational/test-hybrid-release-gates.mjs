import assert from 'node:assert/strict';import {releaseStatus} from './hybrid-release-gates.mjs';
const s=releaseStatus({remoteState:{provenance:'SYNTHETIC_ONLY',differentRunVerified:true,exactReadback:true,durabilityVerified:true}});
assert.equal(s.status,'BLOCKED');assert.equal(s.failures.length,5);assert.equal(s.activationAuthorized,false);
const asOf=Date.parse('2026-12-22T07:00:00+09:00'),now=asOf+960000;
const r=releaseStatus({remoteState:{provenance:'LIVE_PRIVATE_STATE',differentRunVerified:true,exactReadback:true,durabilityVerified:true},baseline:{provenance:'ACTUAL_BITHUMB',asOf,fullMarketAnalysis:true,p1Verified:true,runId:'1'},target:{provenance:'ACTUAL_BITHUMB',asOf:asOf+900000,baselineRunId:'1',continuityVerified:true,outsideScopePreserved:true,fullMarketAnalysis:false},light:{source:'BITHUMB_PUBLIC_TICKER_ONLY',fullMarketAnalysis:false,finishedAt:now-1000,fresh:1},connection:{productionReadbackVerified:true,fullRoutePreserved:true,staleGuardVerified:true},now});
assert.equal(r.status,'REVIEW_REQUIRED');assert.equal(r.activationAuthorized,false);
console.log('PASS release blocks synthetic persistence and requires fresh actual evidence + user review even when all gates pass');
