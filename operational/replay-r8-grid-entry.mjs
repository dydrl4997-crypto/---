// Fixed 48-hour, 15-minute anchors; overlapping forward windows; no live entry.
// Historical research outcome proxy, not actual trade, signal truth, or PnL.
import {writeFileSync} from 'node:fs';
import {reviewBottoms} from './pullback-bottom-review.mjs';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=resolve(process.argv[2]),imp=p=>import(pathToFileURL(resolve(root,p)).href);
const {boundary,inspectBars}=await imp('js/data-health.mjs');
const {inspectPullback,STABLE_MARKETS}=await imp('js/pullback-v901.mjs');
const {inspectRebound}=await imp('js/rebound-v911.mjs');
const {inspectMomentum}=await imp('js/momentum-v92.mjs');
const {dailySevenPercentMover,detectDivergences}=await imp('js/engine.mjs');
const {surgePullback}=await imp('js/surge-pullback.mjs');
const {decisionQuality}=await import('./core-quality-v108.mjs');
const Q=900000,H=3600000,U={'15m':15,'30m':30,'1h':60,'4h':240},K=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'];
const profiles={PULLBACK:'PULLBACK',SURGE_PULLBACK:'PULLBACK',REBOUND:'REBOUND',BREAKOUT:'MOMENTUM',MOMENTUM:'MOMENTUM'};
const stat=()=>({eligible:0,unknown:0,detected:0,confirmed15:0,watchRisk:0,evalDetected:0,positiveDetected:0,negativeDetected:0,evalNotDetected:0,positiveNotDetected:0,negativeNotDetected:0,ambiguous:0,futureMissing:0,firstTarget:0,firstStop:0,noBarrier:0,states:{}});
const by=Object.fromEntries(K.map(k=>[k,stat()])),global={sampled:0,stableExcluded:0,liquidityUnknown:0,below3e8:0,liquid:0,lowerBoundQualified:0,errors:0,dayVerified:0,dayQualified:0,anyDetected:0,overlap:0};const errors=[],examples={},observations=[],byDay={},bottomStates={},episodes={},openEpisodes=new Map();
const allowed=new Set(['DISCOVERED','PREPARING','REVIEW_SHADOW']);
function outcome(map,t){
 const p=Array.from({length:4},(_,i)=>map.get(t+i*Q));
 if(p.some(b=>!b))return 'MISSING';
 const ref=p[0].open,hi=ref*1.02,lo=ref*.99;
 for(const b of p){
  // Opening gaps determine first crossing only if already beyond one threshold.
  if(b.open>=hi)return 'TARGET';if(b.open<=lo)return 'STOP';
  if(b.high>=hi&&b.low<=lo)return 'AMBIGUOUS';
  if(b.high>=hi)return 'TARGET';if(b.low<=lo)return 'STOP';
 }
 return 'NO_BARRIER';
}
const inc=(o,k)=>o[k]=(o[k]??0)+1;
function record(k,ready,profile,detected,confirmed,path,market,t,extra={}){
 const day=new Date(t+9*H).toISOString().slice(0,10);
 const d=(byDay[day]??=Object.fromEntries(K.map(k=>[k,{eligible:0,detected:0,confirmed:0}] )))[k];
 const key=market+'|'+k, ep=openEpisodes.get(key), summary=episodes[k]??={episodes:0,confirmedEpisodes:0,firstDetectionConfirmed:0,latencies:{},interrupted:0};
 if(!ready||!detected){if(ep)openEpisodes.delete(key); }
 else {
  const actual=(!ep||ep.last!==t-Q)?{first:t,last:t,confirmed:false}:ep;
  if(actual!==ep)summary.episodes++;
  if(confirmed&&!actual.confirmed){actual.confirmed=true;summary.confirmedEpisodes++;if(t===actual.first)summary.firstDetectionConfirmed++;inc(summary.latencies,String((t-actual.first)/60000));}
  actual.last=t;openEpisodes.set(key,actual);
 }
 if(ready){d.eligible++;if(detected)d.detected++;if(detected&&confirmed)d.confirmed++;}
 const obs={market,t,k,ready,profile:profile??'CORE_UNKNOWN',detected,confirmed:!!confirmed,path,...extra};
 observations.push(obs);
 const x=by[k];if(!ready){x.unknown++;return false;}x.eligible++;inc(x.states,profile);
 if(['WATCH_RISK','WATCH_RECLAIM','BLOCKED'].includes(profile))x.watchRisk++;
 if(detected)x.detected++;if(detected&&confirmed)x.confirmed15++;
 if(path==='MISSING')x.futureMissing++;else if(path==='AMBIGUOUS')x.ambiguous++;else{
  if(path==='TARGET'){x.firstTarget++;if(detected)x.positiveDetected++;else x.positiveNotDetected++;}
  else{if(path==='STOP')x.firstStop++;else x.noBarrier++;if(detected)x.negativeDetected++;else x.negativeNotDetected++;}
  if(detected)x.evalDetected++;else x.evalNotDetected++;
 }
 if(detected&&(examples[k]??=[]).length<3)examples[k].push({market,asOf:t,state:profile,confirmed15:!!confirmed,outcome:path});
 return detected;
}
let meta;
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
 if(!line)continue;const x=JSON.parse(line);if(!meta){meta=x;continue;}
 const {market,frames}=x;const all=Object.fromEntries(Object.entries(U).map(([k,u])=>[k,frames[u]??[]])),mMap=new Map(all['15m'].map(b=>[b.time,b]));
 for(const t of meta.slots){
  global.sampled++;if(STABLE_MARKETS.has(market)){global.stableExcluded++;continue;}
  const prev=Array.from({length:96},(_,i)=>mMap.get(t-(96-i)*Q));
  const missing=prev.some(b=>!b),turnover=prev.filter(Boolean).reduce((n,b)=>n+b.turnover,0);
  if(missing&&(meta.liquidityMode!=='LOWER_BOUND'||turnover<3e8)){global.liquidityUnknown++;continue;}
  if(turnover<3e8){global.below3e8++;continue;}global.liquid++;if(missing)global.lowerBoundQualified++;
  const sets={},health=[];
  for(const [tf,u] of Object.entries(U)){
   const end=boundary(t,u),a=all[tf].filter(b=>b.end<=end).slice(-200);sets[tf]=a;
   let error=null;try{if(a.length)inspectBars(a,u,t,tf);}catch{error='ARCHIVE_INVALID';}
   // sourceFresh here means structurally validated historical archive, NOT live-feed freshness.
   health.push({tf,sourceFresh:!!a.length&&!error,error,count:a.length,expected:end,latest:a.at(-1)?.end===end,gaps:[]});
  }
  const src={symbol:market,dataStatus:'PARTIAL',dataHealth:health,candleEnds:Object.fromEntries(health.map(h=>[h.tf,sets[h.tf].at(-1)?.end])),marketWarning:null,initialTicker:{status:'UNVERIFIED'},turnover24h:turnover,divergences:[]};
  const q=decisionQuality(src,sets,t),core=k=>q.strategies[profiles[k]]?.state==='REAL_WINDOW_READY'&&q.frames['4h']?.state==='REAL_WINDOW_READY';
  const m=sets['15m'],mid=boundary(t,1440),tod=m.filter(b=>b.time>=mid);const day=t>mid&&tod.length===(t-mid)/Q&&tod.every((b,i)=>b.time===mid+i*Q&&b.end===b.time+Q)?dailySevenPercentMover(m):{verified:false,qualified:false};
  if(day.verified)global.dayVerified++;if(day.qualified)global.dayQualified++;
  const path=outcome(mMap,t);let n=0;
  const h=sets['1h'],hEnd=boundary(t,60);
  const rel=(a,key)=>a.at(-1)[key]/(a.slice(-21,-1).reduce((s,b)=>s+b[key],0)/20);
  const hTrigger=q.frames['1h'].state==='REAL_WINDOW_READY'&&t-hEnd<=30*60000&&h.at(-1).close>h.at(-1).open&&h.at(-1).close>h.at(-2).high&&rel(h,'volume')>=1.15&&rel(h,'turnover')>=1.15;
  const bottom=reviewBottoms({frames:sets,source:src,quality:q,asOf:t});
  for(const f of ['hour','fifteen']){const z=bottom[f];inc(bottomStates,z.tf+'|'+(z.pattern?.kind??'NONE')+'|'+z.state);}
  const coreInfo=(k,p,s,trigger,volume,plan,hourContext)=>({
   reason:p?.reason??(k==='SURGE_PULLBACK'&&!day.verified?'DAY_PATH_UNKNOWN':'CORE_OR_SCOPE_UNKNOWN'),
   core:q.strategies[profiles[k]]?.state, fourHour:q.frames['4h']?.state,
   sensitive:!!s, priceTrigger:!!trigger, volume:!!volume, hourTrigger:!!hourContext,
   plan:plan??null, lastClose:m.at(-1)?.close??null, nextOpen:mMap.get(t)?.open??null,
   risks:(p?.risks??[]).map(r=>typeof r==='string'?r:r.id),patternIds:(p?.signals??[]).map(x=>x.id),
   bottom:k==='PULLBACK'||k==='SURGE_PULLBACK'?{hour:bottom.hour.state,fifteen:bottom.fifteen.state,cross:bottom.hourPattern15m?.state??null}:null
  });
  try{
   // Each profile sees only its own closed historical inputs. No fabricated authority/quote/flow.
   const pb=core('PULLBACK')?inspectPullback(src,sets,t,'balanced'):null;
   const rb=core('REBOUND')?inspectRebound(src,sets,t,'balanced'):null;
   const mo=core('MOMENTUM')?inspectMomentum(src,sets,t,'balanced'):null;
   const sp=core('SURGE_PULLBACK')&&day.verified?surgePullback(m,day):null;
   const ps=pb?inspectPullback(src,sets,t,'sensitive'):null,rs=rb?inspectRebound(src,sets,t,'sensitive'):null,ms=mo?inspectMomentum(src,sets,t,'sensitive'):null;
   const ok=p=>p&&!['UNVERIFIED','SEPARATE_MARKET'].includes(p.state);
   const detected=p=>ok(p)&&allowed.has(p.state)&&p.signals?.length>0;
   const pbH=hTrigger&&pb?.signals?.some(z=>z.defended&&z.continuous&&m.at(-1).close>=z.level&&h.at(-1).close>=z.level);
   const rbH=hTrigger&&rb?.context?.defended===true;
   const spH=hTrigger&&sp?.discovered===true&&m.at(-1).close>sp.low;
   const freshBreak=!!(detected(mo)&&['M01','M04'].includes(mo.selectedSignal)&&mo.evidence?.breakout15===true&&mo.evidence?.retest15!==true);
   const breakS=!!(detected(ms)&&['M01','M04'].includes(ms.selectedSignal)&&ms.evidence?.breakout15===true&&ms.evidence?.retest15!==true);
   const breakLevel=mo?.signals?.find(x=>['M01','M04'].includes(x.id)&&x.level>0)?.level;
   const moLevel=mo?.signals?.find(x=>x.id===mo.selectedSignal)?.level??mo?.signals?.[0]?.level;
   const bpH=hTrigger&&breakLevel>0&&h.at(-1).close>breakLevel, moH=hTrigger&&moLevel>0&&h.at(-1).close>moLevel;
   n+=record('PULLBACK',!!ok(pb),pb?.state,!!detected(pb),pb?.evidence?.trigger15===true&&pb?.evidence?.volumeRecovery===true,path,market,t,coreInfo('PULLBACK',pb,detected(ps),pb?.evidence?.trigger15,pb?.evidence?.volumeRecovery,pb?.plan,pbH));
   n+=record('SURGE_PULLBACK',!!sp,sp?.chasing?'BLOCKED':sp?.discovered?'DISCOVERED':'NO_SETUP',!!(sp?.discovered&&!sp.chasing),sp?.trigger===true,path,market,t,coreInfo('SURGE_PULLBACK',sp,false,sp?.trigger,sp?.volumeRecovery,sp?.stop>0&&sp?.peak>0?{price:m.at(-1).close,stop:sp.stop,target:sp.peak,rr:(sp.peak-m.at(-1).close)/(m.at(-1).close-sp.stop)}:null,spH));
   n+=record('REBOUND',!!ok(rb),rb?.state,!!detected(rb),rb?.evidence?.trigger15===true&&rb?.evidence?.volumeRecovery===true,path,market,t,coreInfo('REBOUND',rb,detected(rs),rb?.evidence?.trigger15,rb?.evidence?.volumeRecovery,rb?.plan,rbH));
   n+=record('BREAKOUT',!!ok(mo),mo?.state,freshBreak,freshBreak&&mo.evidence.volumeRecovery===true,path,market,t,coreInfo('BREAKOUT',mo,breakS,mo?.evidence?.breakout15,mo?.evidence?.volumeRecovery,mo?.plan,bpH));
   n+=record('MOMENTUM',!!ok(mo),mo?.state,!!detected(mo),mo?.evidence?.breakout15===true&&mo?.evidence?.volumeRecovery===true,path,market,t,coreInfo('MOMENTUM',mo,detected(ms),mo?.evidence?.breakout15||mo?.evidence?.retest15,mo?.evidence?.volumeRecovery,mo?.plan,moH));
   if(n)global.anyDetected++;if(n>1)global.overlap++;
  }catch(err){global.errors++;if(errors.length<20)errors.push({market,t,error:String(err.message)});}
 }
}
if(process.env.DARK_GRID_OBS)writeFileSync(process.env.DARK_GRID_OBS,observations.map(x=>JSON.stringify(x)).join('\n')+'\n');
console.log(JSON.stringify({byDay,bottomStates,episodes,source:'R8_ACTUAL_ARCHIVE_CANDLE_DISCOVERY_PROXY_ONLY',...meta,global,byStrategy:by,examples,errors,actualTradeOutcomesVerified:false,independent1mVerified:false,entryAllowed:false,policy:'FIXED_48H_15M_ANCHORS_OVERLAPPING_OUTCOMES; NEXT_4x15M; +2% BEFORE -1%; NO_COSTS; AMBIGUOUS_AND_MISSING_EXCLUDED; ARCHIVE_24H_TURNOVER (STRICT_COMPLETE or proven LOWER_BOUND) >= 3e8; BALANCED_PROFILE; NO_WARNING_OR_FRESH_QUOTE_ASSUMPTION'},null,2));
