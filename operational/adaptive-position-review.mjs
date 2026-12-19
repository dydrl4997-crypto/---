// Research only. Explicit position input, never a broker connection or automatic sell.
const SAFE={ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
const Q=900000;
const pos=x=>Number.isFinite(x)&&x>0;
const active=new Set(['PULLBACK','REBOUND','MOMENTUM','BREAKOUT']);
const preempt=new Set(['STOP_REVIEW','TRAIL_EXIT_REVIEW','EXIT_RISK_REVIEW','PARTIAL_PROFIT_REVIEW','TARGET2_REVIEW','SHORT_PROFIT_REVIEW','TIME_EXIT_REVIEW','UNVERIFIED','MONITOR_UNVERIFIED']);
export function adaptiveExit(position,base,market,now,asOf){
 const deny=reason=>({action:'UNVERIFIED',reason,actualFillVerified:false,...SAFE});
 if(!position?.symbol||market?.symbol!==position.symbol||!Number.isSafeInteger(asOf)||asOf%Q||!Number.isSafeInteger(now)||now<asOf||now>=asOf+Q||!base||base.ordersEnabled!==false||base.alertsEnabled!==false)return deny('EXPLICIT_POSITION_AND_MATCHED_CUTOFF_REQUIRED');
 const x=market.context??{},route=market.route??{},q=position.quote??{},price=q.price;
 if(!['HYPOTHETICAL','CONFIRMED'].includes(position.kind)||!pos(position.entry)||!pos(position.stop)||position.stop>=position.entry||!pos(position.quantity)||!Number.isSafeInteger(position.openedAt)||position.openedAt>now||q.symbol!==position.symbol||q.verified!==true||!pos(price)||!Number.isSafeInteger(q.tradeAt)||q.tradeAt<position.openedAt||now-q.tradeAt<0||now-q.tradeAt>30000)return deny('EXPLICIT_POSITION_AND_FRESH_QUOTE_REQUIRED');
 // Preserve the original V115 absolute hard-stop, previous trailing floor and any stricter decision.
 const prior=position.trailingStop??null;
 const invalidTrail=prior!==null&&(!pos(prior)||prior<position.stop||!pos(position.highWater)||prior>position.highWater);
 const validCandidate=base.action!=='UNVERIFIED'&&pos(base.trailingStop)&&base.trailingStop>=position.stop&&pos(base.highWater)&&base.trailingStop<=base.highWater;
 const defenseFloor=Math.max(position.stop,invalidTrail?0:prior??0,validCandidate?base.trailingStop:0);
 const finish=(action,reason,style=market.exitStyle??'UNVERIFIED')=>({action,reason,style,originalStrategy:position.strategy??null,currentResearchStrategy:active.has(route.current)?route.current:null,protectionFloor:defenseFloor,originalStop:position.stop,remainingQuantity:position.quantity,actualFillVerified:false,...SAFE});
 if(price<=position.stop)return finish('STOP_REVIEW','ORIGINAL_HARD_STOP_TOUCH','PROTECT_STRUCTURE_FAILURE');
 if(invalidTrail)return deny('INVALID_PRIOR_TRAIL');
 if(position.marketExitBlocked===true)return deny('MARKET_EXECUTION_UNVERIFIED');
 if(price<=defenseFloor&&defenseFloor>position.stop)return finish('TRAIL_EXIT_REVIEW','EXISTING_MONOTONIC_TRAIL_TOUCH');
 if(['STOP_REVIEW','TRAIL_EXIT_REVIEW','EXIT_RISK_REVIEW','UNVERIFIED'].includes(base.action))return finish(base.action,'ORIGINAL_V115_PRECEDENCE');
 if(!pos(position.highWater)||position.highWater<position.entry||typeof position.target1Taken!=='boolean'||typeof position.target2Taken!=='boolean'||!pos(position.target1)||position.target1<=position.entry||position.target2!=null&&(!pos(position.target2)||position.target2<=position.target1)||position.target2Taken&&!position.target1Taken)return deny('POSITION_HISTORY_OR_TARGET_INVALID');
 if(route.asOf!==asOf||x.valid!==true)return finish(preempt.has(base.action)?base.action:'MONITOR_UNVERIFIED','ADAPTIVE_CONTEXT_UNVERIFIED_ORIGINAL_PRECEDENCE');
 if(x.warning===true||x.supportLoss===true&&pos(x.support)&&price<x.support)return finish('DEFENSE_REVIEW','CONFIRMED_STRUCTURE_OR_MARKET_WARNING');
 if(x.sellPressure===true&&x.trends?.['1h']==='DOWN'&&x.trends?.['15m']==='DOWN')return finish('EXIT_RISK_REVIEW','CONFIRMED_MULTIFRAME_WEAKNESS_AND_RECONCILED_SELL');
 if(preempt.has(base.action))return finish(base.action,'ORIGINAL_V115_PRECEDENCE');
 const R=position.entry-position.stop, profitR=(price-position.entry)/R;
 // Older fixed stop/targets never replaced by another strategy's hypothetical plan.
 if(price>=position.target1&&!position.target1Taken)return finish('PARTIAL_PROFIT_REVIEW','ORIGINAL_FIRST_TARGET_UNFILLED');
 if(position.target2!=null&&price>=position.target2&&!position.target2Taken)return finish('TARGET2_REVIEW','ORIGINAL_SECOND_TARGET_UNFILLED');
 const nearRes=pos(x.resistance)&&price>=x.resistance-.3*R;
 if(profitR>0&&nearRes&&x.resistanceFailure===true&&(x.weakActivity===true||x.sellPressure===true))
  return finish('SHORT_PROFIT_REVIEW','RESISTANCE_REJECTION_AND_WEAK_ACTIVITY_OR_SELL','SHORT_PROFIT_REVIEW_CONTEXT');
 // Preserve the original V93 research time ceilings (2h rebound, 4h others);
 // new rebound route can tighten review but not restart opening time or extend an older deadline.
 const limit=Math.min(position.strategy==='REBOUND'?2:4,(route.current??route.activeRoute)==='REBOUND'?2:4)*3600000;
 if(now-position.openedAt>=limit&&profitR<.5&&x.weakActivity===true&&x.trends?.['15m']==='DOWN')
  return finish('TIME_EXIT_REVIEW','ORIGINAL_OR_TIGHTER_TIME_REVIEW_NO_PROGRESS');
 if(x.sellPressure===true||x.weakActivity===true||x.resistanceFailure===true)return finish('WATCH_EXIT_RISK','WEAKNESS_NOT_CONFIRMED_EXIT');
 return finish(base.action,'NO_ADDITIONAL_ADAPTIVE_EXIT_CONDITION');
}
export async function reviewExplicit(source,wave,strategy,adaptive,input,originalModule){
 if(adaptive?.asOf!==source?.analysisAsOf||adaptive?.schema!=='dark-adaptive-research-v1'||adaptive?.ordersEnabled!==false||adaptive?.alertsEnabled!==false||adaptive?.gradeOverride!==false||adaptive?.entryOverride!==false)throw Error('ADAPTIVE_CONTEXT_MISMATCH');
 if(input==null)return {asOf:adaptive.asOf,mode:'RESEARCH_ONLY',inputStatus:'NO_POSITION_INPUT',rows:[],...SAFE};
 const {buildPositionReview}=await import(originalModule);
 const baseline=buildPositionReview(source,wave,strategy,input);
 const by=new Map(input.positions.map(p=>[p.symbol,p]));
 return {asOf:adaptive.asOf,mode:'RESEARCH_ONLY',inputStatus:baseline.inputStatus,rows:baseline.rows.map(r=>({symbol:r.symbol,originalExit:r.exit,adaptiveExit:adaptiveExit(by.get(r.symbol),r.exit,{symbol:r.symbol,...adaptive.rows[r.symbol]},input.now,adaptive.asOf),actualFillVerified:false})),...SAFE};
}
