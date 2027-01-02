// V108 approved policy: actual closed candles + existing frozen profiles, never orders.
import {gradeDraft,STRATEGIES,Q,MAX_A_AGE} from './grade-approval.mjs';
import {decisionQuality} from './core-quality-v108.mjs';
export const POLICY='V108_APPROVED_FIVE_20261223';
const valid=n=>typeof n==='number'&&Number.isFinite(n),positive=n=>valid(n)&&n>0;
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const rel=(a,k,n=20)=>a.length>=n+1&&positive(mean(a.slice(-n-1,-1).map(b=>b[k])))?a.at(-1)[k]/mean(a.slice(-n-1,-1).map(b=>b[k])):null;
const realWindow=(a,n,step,end)=>a.length>=n&&a.slice(-n).every((b,i)=>b.end===end-(n-1-i)*step&&b.volume>0&&b.turnover>0);
const rank={A:3,B:2,BMINUS:1}, safe={entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
const known=f=>f&&['REAL_WINDOW_READY','NO_TRADE_OBSERVATION_ONLY'].includes(f.state);
const baseKind=k=>k==='SURGE_PULLBACK'?'PULLBACK':k==='BREAKOUT'?'MOMENTUM':k;
const riskIds=new Set(['F01','F02','F04','F05','F06']);
const riskText=/구조 붕괴|핵심 저점 붕괴|강한 하락|매도 우세|윗꼬리·매도|돌파 실패|추격 위험/;
const stateKnown=p=>p&&!['UNVERIFIED','SEPARATE_MARKET'].includes(p.state);
const signalNames=p=>p?.signals?.map(s=>s.name??s.id).slice(0,8)??[];
export function approvedGrades(batch,result,prior=null,comparison=null){
 const t=batch.asOf, by=new Map(batch.rows.map(x=>[x.source.symbol,x])),old=prior?.approvedTracking??{},next={},counts={A:0,B:0,BMINUS:0,UNRATED:0},events=[];
 for(const row of result.report.rows){
  const input=by.get(row.symbol);if(!input)throw Error('APPROVED_SOURCE_MISSING');
  const {source,sets,branches}=input,q=decisionQuality(source,sets,t),m=sets['15m']??[],h=sets['1h']??[],p=m.at(-1)?.close,hEnd=Math.floor(t/3600000)*3600000;
  const hr=realWindow(h,21,3600000,hEnd),mr=realWindow(m,24,Q,t),flow=row.context.flow,flowOK=flow?.status==='RECONCILED_SUMMARY',buy=flowOK&&flow.side==='BUY',sell=flowOK&&flow.side==='SELL';
  const liquid=valid(source.turnover24h)?source.turnover24h>=3e8:q.turnoverLowerBound>=3e8;
  const qm=q.frames['15m'],qh=q.frames['1h'],q4=q.frames['4h'];
  const momentum=mr&&m.at(-1).close>m.at(-4).close&&m.at(-1).close>m.at(-2).close&&['volume','turnover'].every(k=>mean(m.slice(-3).map(b=>b[k]))>=1.15*mean(m.slice(-23,-3).map(b=>b[k])));
  const hourTrigger=hr&&t-hEnd<=MAX_A_AGE&&h.at(-1).close>h.at(-1).open&&h.at(-1).close>h.at(-2).high&&rel(h,'volume')>=1.15&&rel(h,'turnover')>=1.15;
  row.approvedBranches={};
  for(const kind of Object.keys(STRATEGIES)){
   const k=baseKind(kind),raw=branches[k],b=raw.balanced,s=raw.sensitive,c=raw.conservative,base=row.branches[k],key=row.symbol+'|'+kind,previous=old[key];
   const e=b.evidence??{},ctx=b.context??{},trend=b.trend??{},signals=b.signals??[],sigs=s.signals??[],surge=source.specialResearch?.surge,day=source.specialResearch?.currentDay7;
   const supported=signals.filter(x=>x.continuous===true&&positive(x.level)&&p>=x.level&&h.at(-1)?.close>=x.level),defended=supported.filter(x=>x.defended===true);
   const selected=signals.find(x=>x.id===b.selectedSignal);
   const breakSig=['M01','M04'].includes(selected?.id)?selected:signals.find(x=>['M01','M04'].includes(x.id)&&positive(x.level));
   const rebound=ctx.hadDecline===true&&ctx.fourHourCollapse===false&&ctx.fourHourHeavy===false&&ctx.fourHourRecovery===true;
   const trendSupport=trend.up===true&&supported.length>0;
   const surgeTrend=trend.up===true&&(trendSupport||positive(trend.ma20)&&h.at(-1)?.close>=trend.ma20&&p>=trend.ma20);
   const breakoutTrigger=!!breakSig&&(e.breakout15===true||e.retest15===true)&&selected?.id===breakSig.id&&p>=breakSig.level;
   let facts,confirmation=false,volume=e.volumeRecovery===true,early=momentum||base.earlyWatch?.watch===true,anchor=null,pattern=null;
   if(kind==='PULLBACK'){
    facts={trendSupport,pullbackStructure:defended.length>0};anchor=defended[0]??supported[0];pattern=anchor?.id;confirmation=e.trigger15===true||(hourTrigger&&defended.length>0);
   }else if(kind==='SURGE_PULLBACK'){
    facts={verifiedSurge:day?.verified===true&&day.qualified===true,pullbackStructure:surge?.discovered===true,trendSupport:surgeTrend};anchor=positive(surge?.low)?{level:surge.low}:null;pattern='SURGE';confirmation=surge?.trigger===true||(hourTrigger&&surge?.discovered===true&&p>surge.low);volume=surge?.volumeRecovery===true;
   }else if(kind==='REBOUND'){
    facts={fourHourReversalContext:rebound,defendedLow:ctx.defended===true,reversalStructure:ctx.slowSellCandleProxy===true&&signals.length>0};anchor=signals[0];pattern=anchor?.id;confirmation=e.trigger15===true||(hourTrigger&&ctx.defended===true); 
   }else if(kind==='BREAKOUT'){
    facts={resistanceDefined:!!breakSig,breakoutPreparation:!!breakSig&&ctx.hourAvailable===true&&ctx.hourBearish===false};anchor=breakSig;pattern=anchor?.id;confirmation=breakoutTrigger||(hourTrigger&&!!breakSig&&h.at(-1).close>breakSig.level);
   }else{
    facts={baseCompression:signals.length>0&&ctx.hourAvailable===true&&ctx.hourBearish===false,activityExpansion:e.leading===true||volume};anchor=selected??signals[0];pattern=anchor?.id;confirmation=e.breakout15===true||e.retest15===true||(hourTrigger&&positive(anchor?.level)&&h.at(-1).close>anchor.level);
   }
   // No-trade supported bars may contribute to observation only. No invented signals.
   const qual=q.strategies[k]?.state,core=qual==='REAL_WINDOW_READY'?'REAL':qual==='NO_TRADE_OBSERVATION_ONLY'?'CONFIRMED_NO_TRADE_OBSERVATION':'UNKNOWN';
   const plan=row.approvalPlans?.[kind]?.plan??null;
   // Preserve existing route-specific price distance and conservative-pattern checks;
   // they restrict A/B, not a verified B- observation.
   const strictOverlap=signals.some(x=>(c.signals??[]).some(y=>x.id===y.id));
   const strictStructure=kind==='PULLBACK'?positive(trend.atr)&&defended.some(x=>p-x.level<=1.5*trend.atr):kind==='REBOUND'?ctx.drawdownATR>=3&&strictOverlap:kind==='MOMENTUM'?strictOverlap:kind==='BREAKOUT'?(c.signals??[]).some(x=>x.id===breakSig?.id):true;
   const roomOK=!!plan&&!row.approvalPlans[kind].errors.length&&strictStructure;
   const hardProfile=b.state==='BLOCKED'&&(kind!=='BREAKOUT'||b.reason!=='추격 제한')||(b.risks??[]).some(x=>typeof x==='string'?riskText.test(x):riskIds.has(x.id));
   const chasing=kind==='SURGE_PULLBACK'?surge?.chasing===true:/추격/.test(b.reason??'')||(b.risks??[]).some(x=>typeof x==='string'&&x.includes('추격'));
   const invalidated=hardProfile||sell||base.status==='INVALIDATED'||(kind==='SURGE_PULLBACK'&&surge?.chasing===true);
   const stopped=positive(plan?.stopTrigger)&&p<=plan.stopTrigger||!!previous?.grade&&positive(previous?.stop)&&p<=previous.stop;
   const structure=Object.values(facts).every(Boolean);
   const currentFrame=(kind==='SURGE_PULLBACK'?surge?.trigger===true:kind==='BREAKOUT'?breakoutTrigger:k==='MOMENTUM'?e.breakout15===true||e.retest15===true:e.trigger15===true)?'15m':hourTrigger&&confirmation?'1h':null;
   let retained=false;let confirmedAt=currentFrame==='15m'?t:currentFrame==='1h'?hEnd:null,frame=currentFrame;
   // Retain a confirmed pattern for 15/30m only after this cutoff rechecks support, actual core, risk and room.
   if(!confirmation&&previous?.grade==='A'&&previous.pattern===pattern&&positive(previous.anchor)&&p>=previous.anchor&&structure&&!invalidated&&!stopped&&roomOK&&t-previous.confirmedAt<=MAX_A_AGE&&previous.lastObservedAt===t-Q){
    retained=true;confirmation=true;confirmedAt=previous.confirmedAt;frame=previous.frame;volume=volume||previous.volume===true;
   }
   const verifiedFacts=stateKnown(b)&&source.dataStatus!=='INVALID'&&(kind!=='SURGE_PULLBACK'||day?.verified===true);
   const nonMinuteRisk=base.corePass===true&&!!base.review&&roomOK;
   const evidence={kind,asOf:t,verifiedAt:t,marketWarning:source.marketWarning,coreQuality:verifiedFacts?core:'UNKNOWN',invalidated,stopBroken:!!stopped,hourContextKnown:known(qh)===true,fourHourContextKnown:known(q4)===true,facts,momentumShift:!!early,volumeRecovery:volume,confirmed:confirmation,planKnown:!!plan,roomOK,independentFamilies:Number(structure)+Number(volume)+Number(buy||(retained&&previous.confirmationBuy===true&&!sell)),confirmationFrame:frame,confirmedAt,previousA:previous?.grade==='A',quoteFresh:source.initialTicker?.status==='FRESH',actualTapeVerified:flowOK,existingRiskGatesPassed:nonMinuteRisk&&source.approvedMinute?.status==='RECONCILED'&&source.approvedMinute.asOf===t&&source.approvedMinute.state==='RECOVERY',chasing,existingScore:base.sourceScore};
   let g=gradeDraft(evidence);
   // Existing, independently tested B- research must not disappear just because
   // an observed rising candle fails the A-grade risk/flow gate. This is never
   // B or A, and cannot be used as an entry signal.
   const anchoredWatch=kind==='SURGE_PULLBACK'?facts.verifiedSurge&&facts.trendSupport&&facts.pullbackStructure&&momentum:kind==='BREAKOUT'?facts.resistanceDefined&&facts.breakoutPreparation&&base.earlyWatch?.watch===true:base.earlyWatch?.watch===true;
   if(g.grade===null&&g.reason==='CONFIRMATION_BUT_A_EVIDENCE_NOT_MET'&&anchoredWatch&&liquid&&verifiedFacts&&core==='REAL'&&known(qh)&&known(q4)&&!invalidated&&!stopped&&!chasing){
    g={...safe,grade:'BMINUS',status:'EARLY_WATCH',entry:'WAIT',reason:'기존 검증 상승 모멘텀 · A급 손익비/체결/엄격 구조 추가 확인',score:null,scoreConflict:false};
   }
   if(!liquid)g={...safe,grade:null,status:'LIQUIDITY_FILTER',entry:'BLOCKED',reason:'검증 거래대금 3억원 미만 또는 미확인'};
   // The approved watch is distinct from legacy numerical scoring. Extra branch scores were never calibrated.
   if(['SURGE_PULLBACK','BREAKOUT'].includes(kind))g={...g,score:null,scoreConflict:false,entry:g.grade==='A'?'RECHECK_REQUIRED':g.entry};
   const grade=g.grade,firstGrade=previous?.firstGrade??grade,change=grade!==previous?.grade;
   const candidate=liquid&&verifiedFacts&&core==='REAL'&&known(qh)&&known(q4)&&structure&&confirmation&&volume&&roomOK&&!invalidated&&!stopped&&!chasing;
   row.approvedBranches[kind]={...g,kind,validGrade:grade,firstGrade,confirmedAt:grade==='A'?confirmedAt:null,confirmationFrame:grade==='A'?frame:null,ageMinutes:grade==='A'?(t-confirmedAt)/60000:null,plan:grade&&roomOK?plan:null,scoreSource:['SURGE_PULLBACK','BREAKOUT'].includes(kind)?'NOT_CALIBRATED':'EXISTING_RAW_SCORE',evidenceCandidate:!!candidate,minute:source.approvedMinute??{status:'NOT_REQUESTED',asOf:t,entryAllowed:false},patterns:signalNames(b),facts,coreQuality:core,profiles:{sensitive:{state:s.state,signals:signalNames(s)},balanced:{state:b.state,signals:signalNames(b)},conservative:{state:c.state,signals:signalNames(c)}},hard:base.sourceHard??[],executionGates:base.executionGates??[],reasons:[g.reason,...(!strictStructure?['EXISTING_STRICT_STRUCTURE_NOT_MET']:[]),...(row.approvalPlans?.[kind]?.errors??[])],...safe};
   if(comparison instanceof Map)comparison.set(key,{evidence,nonMinuteRisk});
   counts[grade??'UNRATED']++;if(grade||firstGrade)next[key]={grade,firstGrade,lastObservedAt:t,confirmedAt:grade==='A'?confirmedAt:null,frame:grade==='A'?frame:null,pattern:pattern??null,anchor:anchor?.level??null,stop:plan?.stopTrigger??null,volume,confirmationBuy:buy||(retained&&previous.confirmationBuy===true)};
   if(change&&(grade||previous?.grade))events.push({symbol:row.symbol,kind,from:previous?.grade??null,to:grade,asOf:t});
  }
  delete row.approvalPlans;
 }
 // Keep bounded prior history of unobserved rows; never claim their last grade is current.
 for(const [key,v] of Object.entries(old))if(!by.has(key.split('|')[0])&&t-v.lastObservedAt<=4*3600000)next[key]={...v,grade:null};
 result.report.approvedPolicy=POLICY;result.report.approvedCounts=counts;result.report.approvedEvents=events;result.tracking.approvedTracking=next;
 return result;
}
