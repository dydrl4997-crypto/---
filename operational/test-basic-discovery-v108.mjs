import assert from 'node:assert/strict';
import {breakoutObservations} from './current-v108-snapshot.mjs';
const p=(state,evidence={})=>({state,evidence});
const out=breakoutObservations({sensitive:p('PREPARING',{breakout15:true,retest15:false,volumeRecovery:true}),balanced:p('BLOCKED',{breakout15:true,retest15:false}),conservative:p('UNVERIFIED')});
assert.equal(out.sensitive.state,'OBSERVED');assert.equal(out.balanced.state,'RISK_BLOCKED');assert.equal(out.conservative.state,'DATA_UNVERIFIED');assert(Object.values(out).every(x=>x.entryAllowed===false));
assert.equal(breakoutObservations({balanced:p('NO_SETUP')}).balanced.state,'NO_SETUP');
assert.equal(breakoutObservations({balanced:p('DISCOVERED')}).balanced.state,'DATA_UNVERIFIED');
assert.equal(breakoutObservations({balanced:p('PREPARING',{breakout15:false,retest15:true})}).balanced.state,'OBSERVED');
console.log('DARK_BASIC_DISCOVERY_TEST PASS (existing breakout evidence only, fail closed, no grade/order upgrade)');
