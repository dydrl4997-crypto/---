// Alternative is comparison-only: 1m quality evidence, never a standalone entry trigger.
import {gradeDraft} from './grade-approval.mjs';
import {crossCheckMinute} from './minute-cross-check-shadow-v108.mjs';
const SAFE={entryAllowed:false,gradeOverride:false,ordersEnabled:false,alertsEnabled:false};
export function minuteQuality(common,summary,proof,t){
 const check=crossCheckMinute(common,summary,proof,t);
 const contradiction=proof?.status==='UNVERIFIED'&&['PARENT_IDENTITY','MINUTE_SHAPE_OR_RANGE','STRICT_AGGREGATE_MISMATCH'].includes(proof.reason)||
  ['FINAL_MINUTE_TAPE_OHLCV_TURNOVER_MISMATCH'].includes(check.reason)||
  proof?.status==='RECONCILED'&&['MINUTE_OR_PARENT_PROVENANCE_MISMATCH','LEGACY_MINUTE_NOT_RECONCILED'].includes(check.reason)||
  proof?.status==='RECONCILED'&&common?.comparison?.minute?.trades===0;
 return {actualCommonVerified:common?.status==='VERIFIED_SHADOW'&&common.asOf===t,state:contradiction?'CONFLICT':check.status==='SEPARATE_1M_AGGREGATE_RECONCILED'?'RECONCILED':'UNAVAILABLE',reason:contradiction&&proof?.status==='UNVERIFIED'?proof.reason:check.reason,...SAFE};
}
export function compareMinuteReview(e,nonMinuteRisk,baseline,quality){
 if(!e||!baseline||baseline.grade!=='A')return {state:'NOT_COMPARED',approvedGrade:baseline?.grade??null,...SAFE};
 const alt=gradeDraft({...e,existingRiskGatesPassed:nonMinuteRisk===true&&quality.actualCommonVerified===true&&quality.state!=='CONFLICT'});
 // A grade stays a chart classification. This is a hypothetical manual-review difference,
 // not a change to the approved grade, entry, actual order or alert.
 return {state:quality.state==='CONFLICT'?'QUALITY_CONFLICT':alt.entry!==baseline.entry&&alt.grade===baseline.grade?'REVIEW_POLICY_DIFF':'NO_COMPARABLE_REVIEW_CHANGE',
  approvedGrade:baseline.grade,approvedEntry:baseline.entry,hypotheticalDraftGrade:alt.grade,hypotheticalDraftEntry:alt.entry,independent1mQuality:quality.state,actualPerformanceVerified:false,...SAFE};
}
