// Research observation bridge: directly reuses existing V114 input contract.
// Never enables orders, signals, alerts, entry or grade changes.
const M=60000,SAFE=['ordersEnabled','alertsEnabled','entryOverride','gradeOverride'];
const VERIFIED_CHECKS=['nonempty','lowerBoundary','volume','turnover','low','high','openCompatible','closeCompatible','lastTimestamp'];
const finite=Number.isFinite;
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),1e-12)*1e-7;
export function observationPacket(result,plan,receivedAt){
 const reject=reason=>({status:'BLOCKED',reason,packet:null});
 if(!plan||SAFE.some(k=>plan[k]!==false)||plan.actualScheduler!==false||plan.marketCollection!==false||plan.status!=='PLANNED_OFFLINE'||!Array.isArray(plan.watch))return reject('PLAN_UNSAFE_OR_UNAVAILABLE');
 const watched=plan.watch.map(x=>x?.symbol);if(new Set(watched).size!==watched.length)return reject('DUPLICATE_WATCH');
 if(!result||result.scanner_ready!==false||result.ordersEnabled!==false||result.alertsEnabled!==false)return reject('UNSAFE_RESULT');
 const {market,end,bar}=result;
 if(!watched.includes(market))return reject('NOT_WATCHED');
 if(!Number.isSafeInteger(end)||end%M||!Number.isSafeInteger(plan.firstMinuteEnd)||!Number.isSafeInteger(plan.lastMinuteEnd)||end<plan.firstMinuteEnd||end>plan.lastMinuteEnd)return reject('OUTSIDE_CYCLE');
 if(!Number.isSafeInteger(receivedAt)||receivedAt<end||receivedAt>=end+M||result.reused===true)return reject('STALE_OR_CACHED_INPUT');
 if(!['BAR_ONLY','RAW_RECONCILED'].includes(result.status)||!bar||bar.time!==end-M||bar.end!==end||['open','high','low','close','volume','turnover'].some(k=>!finite(bar[k])||bar[k]<=0)||bar.low>Math.min(bar.open,bar.close)||bar.high<Math.max(bar.open,bar.close)||!Number.isSafeInteger(bar.last)||bar.last<bar.time||bar.last>=end)return reject('BAR_UNVERIFIED');
 const packet={symbol:market,end,receivedAt,bar:{...bar,observedAt:receivedAt},tape:null};
 if(result.status==='RAW_RECONCILED'){
  const a=result.tradeAudit?.target,t=result.tape;
  if(result.reason!=='RECONCILED'||!a||a.verified!==true||a.endpointOrderAmbiguous!==false||!VERIFIED_CHECKS.every(k=>a.checks?.[k]===true)||!t||!Number.isSafeInteger(t.trades)||t.trades<=0||t.trades!==a.received||!finite(t.buyTurnover)||!finite(t.sellTurnover)||t.buyTurnover<0||t.sellTurnover<0||!near(t.buyTurnover,a.buyTurnover)||!near(t.sellTurnover,a.sellTurnover)||!near(t.buyTurnover+t.sellTurnover,bar.turnover))return reject('TAPE_SUMMARY_UNVERIFIED');
  packet.tape={complete:true,symbol:market,start:end-M,end,observedAt:receivedAt,buyTurnover:t.buyTurnover,sellTurnover:t.sellTurnover,trades:t.trades};
 }else if(result.tape!==null)return reject('BAR_ONLY_WITH_TAPE');
 return {status:'OBSERVATION_PACKET',reason:result.status,packet};
}
const REPORTS=['pullback-v901','rebound-v911','momentum-v92','exit-wave-v93','integrated-v94','sync-v111','risk-v107','strategy-v108','tracking-v109','context-v113','wave-watch-v114','position-review-v115','market-v106'];
const exactSet=(rows,expected)=>{if(!Array.isArray(rows))return false;const s=new Set(rows.map(x=>x?.symbol));return rows.length===expected.size&&s.size===expected.size&&[...expected].every(x=>s.has(x));};
export function buildManifest(source,reports,{generatedAt,sourceSha256,cacheSha256,originalSha256}){
 const asOf=source?.analysisAsOf;
 if(!Number.isSafeInteger(asOf)||asOf%900000||!Number.isSafeInteger(generatedAt)||generatedAt<source.finishedAt||!Number.isSafeInteger(source.finishedAt)||source.finishedAt<asOf||!['OK','PARTIAL','FAILED','STALE'].includes(source.status)||!Array.isArray(source.results)||!source.results.length)return (()=>{throw Error('invalid snapshot')})();
 const expected=new Set(source.results.map(x=>x.symbol));if(expected.size!==source.results.length||[...expected].some(s=>typeof s!=='string'||!s.startsWith('KRW-')))throw Error('invalid source universe');
 if([sourceSha256,cacheSha256,originalSha256].some(s=>typeof s!=='string'||!/^[a-f0-9]{64}$/.test(s)))throw Error('missing source fingerprints');
 for(const k of REPORTS){
  const r=reports[k];if(!r||r.asOf!==asOf||r.ordersEnabled!==false||r.alertsEnabled!==false||r.entryOverride===true||r.gradeOverride===true||r.mode!==undefined&&r.mode!=='RESEARCH_ONLY')throw Error('unsafe/missing report '+k);
 }
 for(const k of ['sync-v111','risk-v107','strategy-v108','context-v113','wave-watch-v114','market-v106'])if(!exactSet(reports[k].rows,expected))throw Error('coverage mismatch '+k);
 const int=reports['integrated-v94'];for(const profile of ['sensitive','balanced','conservative'])if(!exactSet(int.profiles?.[profile]?.rows,expected))throw Error('coverage mismatch '+profile);
 const strategy=reports['strategy-v108'];
 if(strategy.rows.some(r=>r.entryAllowed!==false||Object.values(r.branches??{}).some(b=>b.entryAllowed!==false)))throw Error('entry enabled');
 const pos=reports['position-review-v115'];const plan=reports['wave-watch-v114'].minutePlan;
 if(!plan||SAFE.some(k=>plan[k]!==false)||plan.actualScheduler!==false||plan.marketCollection!==false||!Array.isArray(plan.watch)||new Set(plan.watch.map(x=>x?.symbol)).size!==plan.watch.length||plan.watch.some(x=>!expected.has(x.symbol)))throw Error('unsafe minute plan');
 if(!Array.isArray(pos.rows)||pos.rows.some(r=>r.ordersEnabled===true||r.entryOverride===true))throw Error('unsafe position report');
 return {schema:'dark-shadow-integration-v1',mode:'HISTORICAL_REPLAY',source_as_of:asOf,source_finished_at:source.finishedAt,generated_at:generatedAt,source_status:source.status,coverage:source.results.length,reports_verified:REPORTS.length,universe_reported_full:source.metrics?.fullCoverage===true,source_complete:source.status==='OK'&&source.metrics?.fullCoverage===true,grade_counts:strategy.gradeCounts??{},market_regime:reports['market-v106'].decision?.regime??'UNVERIFIED',planned_watch_count:plan.watch.length,position_input_status:pos.inputStatus??'UNKNOWN',source_hashes:{snapshot:sourceSha256,cache:cacheSha256,original:originalSha256},scanner_ready:false,ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false,live_storage:'not_connected',live_scheduler:'not_connected',live_dashboard_publication:'not_connected'};
}
