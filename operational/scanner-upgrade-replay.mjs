// A common frozen-input runner. No external API, ticker fabrication, trading or publication.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {createPrimaryProvider} from './incremental-primary-provider.mjs';
const cmp=(a,b)=>a.localeCompare(b);
export const signalDecision=r=>({symbol:r.symbol,tier:r.tier,score:r.score,signal:r.signal,entryReady:r.entryReady,safe:r.safe,dataStatus:r.dataStatus,strategy:r.strategy,phase:r.phase,entryStop:r.entryStop,entryRR:r.entryRR,currentValidTier:r.currentValidTier,firstDetectedTier:r.firstDetectedTier,divergences:r.divergences,chartPatterns:r.chartPatterns,primaryPattern:r.primaryPattern,hourlySupport:r.hourlySupport,support15:r.support15,support1h:r.support1h,points:r.points,price:r.price,stop:r.stop,resistance:r.resistance,rr:r.rr,volatility:r.volatility,dailyMover:r.dailyMover,surge:r.surge,flow:r.flow,gapPolicy:r.gapPolicy,sharedGapEvidenceV110:r.sharedGapEvidenceV110,candleEnds:r.candleEnds,dataHealth:r.dataHealth?.map(h=>({tf:h.tf,count:h.count,latest:h.latest,sourceFresh:h.sourceFresh,error:!!h.error,usable:h.usable,gaps:h.gaps,contiguousRecent:h.contiguousRecent,recentReconciled:h.recentReconciled,oldUnknown:h.oldUnknown})),referencePrice:r.referencePrice});
export const decisions=s=>s.results.map(signalDecision).sort((a,b)=>cmp(a.symbol,b.symbol));
export const equal=isDeepStrictEqual;
export const fullWindowFingerprint=archive=>createHash('sha256').update(JSON.stringify(Object.keys(archive).sort(cmp).map(s=>[s,Object.keys(archive[s]).sort(cmp).map(tf=>[tf,archive[s][tf].slice(-200).map(b=>[b.time,b.end,b.open,b.high,b.low,b.close,b.volume,b.turnover])])]))).digest('hex');
export async function modules(root,copy){
 const imp=(r,p)=>import(pathToFileURL(resolve(r,p)).href);
 const orig=await imp(root,'server/stability-v104.mjs'),candidate=await imp(copy,'server/stability-v104.mjs');
 const {units,boundary,inspectBars,kstString}=await imp(root,'js/data-health.mjs'),{requestClosed,mergeChecked}=await imp(root,'server/repair-v86.mjs');
 return {orig:orig.scanV104,upgrade:candidate.scanV104,deps:{units,boundary,inspectBars,requestClosed,mergeChecked},kstString};
}
export const baseOptions={workers:4,collectOfficialNotices:false,liveLimit:0,dailyLimit:0,repairFrames:0,targetedLimit:0,tapeGapLimit:0,latestCheckLimit:0,flowLimit:0,originalSampleLimit:0,wait:async()=>{}};
const raw=(market,u,b)=>({market,unit:u,candle_date_time_utc:new Date(b.time).toISOString().slice(0,19),opening_price:b.open,high_price:b.high,low_price:b.low,trade_price:b.close,candle_acc_trade_volume:b.volume,candle_acc_trade_price:b.turnover});
export function frozenApi(markets,source,deps,slot,{ticker=null}={}){
 const {units,boundary}=deps,stat={requests:0,candles:0,rows:0,jsonBytes:0,unsupported:0};
 const api=async(p,a)=>{
  stat.requests++;
  if(p==='v1/market/all')return markets;
  if(p==='v1/ticker')return ticker?ticker(a.markets.split(',')):[];
  const u=Number(p.split('/').at(-1)),tf=Object.keys(units).find(k=>units[k]===u),to=Date.parse(a.to+'+09:00');
  if(!tf||!p.startsWith('v1/candles/minutes/')||to!==boundary(slot,u)||!Number.isInteger(a.count)||a.count<1||a.count>200){stat.unsupported++;throw Error('UNRECORDED_FROZEN_REQUEST')}
  const bs=(source[a.market]?.[tf]??[]).filter(b=>b.end<=to).slice(-a.count).reverse().map(b=>raw(a.market,u,b));
  stat.candles++;stat.rows+=bs.length;stat.jsonBytes+=Buffer.byteLength(JSON.stringify(bs));return bs;
 };
 return {api,stat};
}
export async function runScan({scan,slot,market,source,deps,prior=null,upgrade=false,ticker=null,forceAudit=false,upgradePolicy='v1'}){
 const frozen=frozenApi(market,source,deps,slot,{ticker}),archive=prior?structuredClone(prior.archive):{},verified=prior?structuredClone(prior.verified):{};
 const cache=prior?structuredClone(prior.archive):{},control=upgrade?createPrimaryProvider(deps,{slot,priorAsOf:prior?.asOf??null,priorProof:prior?.proof??null,forceAudit,policy:upgradePolicy}):null;
 const result=await scan({...baseOptions,api:frozen.api,now:()=>slot+60000,archive,verified,cache,operations:prior?structuredClone(prior.result.operations):{},...(upgrade?{primaryFrameProvider:control.provider}:{})});
 if(!result.metrics.fullCoverage||result.total!==market.length||frozen.stat.unsupported||!['OK','PARTIAL'].includes(result.status))throw Error('FROZEN_SCOPE_FAILED '+result.status);
 const output=control?control.finalize(result,archive,verified):null;
 return {asOf:slot,result,archive,verified,proof:output?.proof??null,provider:output?.summary??null,stat:frozen.stat,hash:fullWindowFingerprint(archive)};
}
