// Draft ONLY. Pure evidence-to-classification contract, never sends orders or alerts.
// All facts must be supplied by the existing verified candle/research pipeline.
export const STRATEGIES=Object.freeze({
 PULLBACK:['trendSupport','pullbackStructure'],
 SURGE_PULLBACK:['verifiedSurge','pullbackStructure','trendSupport'],
 REBOUND:['fourHourReversalContext','defendedLow','reversalStructure'],
 BREAKOUT:['resistanceDefined','breakoutPreparation'],
 MOMENTUM:['baseCompression','activityExpansion']
});
export const Q=15*60000,MAX_A_AGE=2*Q;
const bool=x=>x===true||x===false;
const no=(reason,status='DATA_UNVERIFIED',extra={})=>({grade:null,status,entry:'BLOCKED',reason,ordersEnabled:false,alertsEnabled:false,entryAllowed:false,...extra});
export function gradeDraft(e){
 if(!Object.hasOwn(STRATEGIES,e.kind))return no('UNKNOWN_STRATEGY');
 const facts=e.facts??{},t=e.asOf;
 if(!Number.isSafeInteger(t)||t%Q!==0||!Number.isSafeInteger(e.verifiedAt)||e.verifiedAt!==t||e.marketWarning!=='NONE'||e.coreQuality==='UNKNOWN'||!['REAL','CONFIRMED_NO_TRADE_OBSERVATION'].includes(e.coreQuality))return no('LATEST_CORE_OR_WARNING_UNVERIFIED');
 if(e.invalidated===true||e.stopBroken===true)return no('STRUCTURE_INVALIDATED','INVALIDATED');
 if(e.invalidated!==false||e.stopBroken!==false||e.hourContextKnown!==true||e.fourHourContextKnown!==true)return no('RISK_OR_CONTEXT_UNVERIFIED');
 const required=STRATEGIES[e.kind];
 if(required.some(k=>!bool(facts[k]))||!bool(e.momentumShift))return no('STRATEGY_OR_MOMENTUM_UNVERIFIED');
 const structure=required.every(k=>facts[k]===true);
 const anchor={PULLBACK:['trendSupport'],SURGE_PULLBACK:['verifiedSurge','trendSupport'],REBOUND:['fourHourReversalContext','defendedLow'],BREAKOUT:['resistanceDefined'],MOMENTUM:['baseCompression']}[e.kind].every(k=>facts[k]===true);
 // verified no-trade is legitimate data for observation, not actual price/volume confirmation.
 if(!structure)return e.momentumShift&&anchor?graded('BMINUS','EARLY_WATCH',e,'지표 및 가격 구조 개선 관찰'):no('STRATEGY_NOT_MET','NO_SETUP');
 if(e.coreQuality==='CONFIRMED_NO_TRADE_OBSERVATION')return e.momentumShift?graded('BMINUS','EARLY_WATCH',e,'확인된 무거래 포함 · 실제 확정봉 대기'):no('NO_TRADE_OBSERVATION','OBSERVATION_ONLY');
 if(!bool(e.volumeRecovery)||!bool(e.confirmed)||!bool(e.planKnown)||!bool(e.roomOK)||!Number.isInteger(e.independentFamilies)||e.independentFamilies<0)return no('REQUIRED_EVIDENCE_UNVERIFIED');
 if(e.confirmed===false){
  if(e.volumeRecovery&&e.planKnown&&e.roomOK&&e.independentFamilies>=2)return graded('B','WAIT_CONFIRMATION',e,'핵심 구조 및 활동 확인 · 상승 확정봉 대기');
  return e.momentumShift?graded('BMINUS','EARLY_WATCH',e,'가격·활동 회복 진행 중'):no('SETUP_NOT_READY','NO_SETUP');
 }
 if(!['15m','1h'].includes(e.confirmationFrame)||!Number.isSafeInteger(e.confirmedAt)||e.confirmedAt>t||e.confirmedAt%(e.confirmationFrame==='1h'?60*60000:Q)!==0)return no('CONFIRMATION_TIME_INVALID');
 if(e.previousA===true&&t-e.confirmedAt>MAX_A_AGE)return no('A_RECHECK_REQUIRED','RECHECK_REQUIRED',{previousGrade:'A'});
 if(t-e.confirmedAt>MAX_A_AGE)return no('OLD_CONFIRMATION_RECHECK_REQUIRED','RECHECK_REQUIRED');
 if(!e.volumeRecovery||!e.planKnown||!e.roomOK||e.independentFamilies<3)return no('CONFIRMATION_BUT_A_EVIDENCE_NOT_MET','OBSERVATION_ONLY');
 return graded('A','SETUP_CONFIRMED',e,'전략 충족 · 확정봉 '+(t-e.confirmedAt)/60000+'분 경과');
}
function graded(grade,status,e,reason){
 // Grade describes chart setup; manual entry review is a separate strict veto.
 const entry=grade!=='A'?'WAIT':e.chasing===true?'CHASE_BLOCKED':e.chasing!==false||e.quoteFresh!==true||e.actualTapeVerified!==true||e.existingRiskGatesPassed!==true?'RECHECK_REQUIRED':'MANUAL_REVIEW';
 const score=typeof e.existingScore==='number'&&Number.isFinite(e.existingScore)?e.existingScore:null;
 const scoreConflict=score!==null&&(grade==='A'?score<80:grade==='B'?score<65||score>=80:false);
 return {grade,status,entry:scoreConflict&&entry==='MANUAL_REVIEW'?'RECHECK_REQUIRED':entry,reason,score,scoreConflict,entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
}
// Source-of-truth schedule: expected cutoff vs real start. No promise of exact server trigger.
export function slotDraft(t){
 if(!Number.isSafeInteger(t)||t%Q!==0)throw Error('INVALID_SLOT');
 const d=new Date(t+9*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();
 const mode=m===405||m===900?'FULL':m>=420&&m<=1380?'TRACK':'OFF';
 return {mode,cutoff:t,expectedStart:mode==='OFF'?null:t+60000};
}
