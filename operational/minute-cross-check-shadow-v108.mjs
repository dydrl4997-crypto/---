// Private diagnostic only. Keep approvedMinute, official grades and feed untouched.
import {createHash} from 'node:crypto';
import {barProof} from './common-trade-shadow-v108.mjs';
const M=60000,Q=900000,SAFE={entryAllowed:false,gradeOverride:false,ordersEnabled:false,alertsEnabled:false};
const fields=['open','high','low','close','volume','turnover'];
const pos=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const valid=(b,d)=>b&&Number.isSafeInteger(b.time)&&b.time%d===0&&b.end===b.time+d&&fields.every(k=>pos(b[k]))&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
const eq=(a,b)=>pos(a)&&pos(b)&&Math.abs(a-b)<=1e-7*Math.max(Math.abs(a),Math.abs(b),1e-12);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const marketValid=m=>typeof m==='string'&&/^KRW-[A-Z0-9]+$/.test(m);
export function captureMinuteProof(market,bars,parent,t){
 const base={policy:'V108_MINUTE_PROVENANCE_SHADOW_V1',market,asOf:t,...SAFE};
 const no=reason=>({...base,status:'UNVERIFIED',reason});
 if(!marketValid(market)||!Number.isSafeInteger(t)||t%Q||!valid(parent,Q)||parent.end!==t)return no('PARENT_IDENTITY');
 if(!Array.isArray(bars)||!bars.length||bars.length>15||bars.some(b=>!valid(b,M)||b.time<t-Q||b.end>t)||new Set(bars.map(b=>b.time)).size!==bars.length)return no('MINUTE_SHAPE_OR_RANGE');
 const a=[...bars].sort((x,y)=>x.time-y.time),last=a.at(-1),agg={open:a[0].open,close:last.close,high:Math.max(...a.map(b=>b.high)),low:Math.min(...a.map(b=>b.low)),volume:a.reduce((n,b)=>n+b.volume,0),turnover:a.reduce((n,b)=>n+b.turnover,0)};
 if(!fields.every(k=>eq(agg[k],parent[k])))return no('STRICT_AGGREGATE_MISMATCH');
 if(last.end!==t)return {...base,status:'OBSERVATION_ONLY',reason:'FINAL_MINUTE_MISSING',realMinutes:a.length,parentProof:barProof(parent)};
 const finalBar=Object.fromEntries(['time','end',...fields].map(k=>[k,last[k]])),parentProof=barProof(parent);
 return {...base,status:'RECONCILED',reason:'CAPTURED_SEPARATE_1M',realMinutes:a.length,parentProof,seriesProof:hash(a.map(barProof)),finalBar,finalProof:barProof(finalBar)};
}
export function crossCheckMinute(common,summary,proof,t){
 const no=reason=>({status:'UNVERIFIED',reason,...SAFE});
 if(common?.status!=='VERIFIED_SHADOW'||common.asOf!==t)return no('COMMON_UNVERIFIED');
 const m=common.comparison?.minute,b=proof?.finalBar;
 if(summary?.status!=='RECONCILED'||summary.asOf!==t||summary.lastEnd!==t)return no('LEGACY_MINUTE_NOT_RECONCILED');
 if(proof?.policy!=='V108_MINUTE_PROVENANCE_SHADOW_V1'||proof.status!=='RECONCILED'||proof.market!==common.market||proof.asOf!==t||proof.parentProof!==common.barProof||proof.realMinutes!==summary.realMinutes||!valid(b,M)||b.end!==t||proof.finalProof!==barProof(b)||!/^[a-f0-9]{64}$/.test(proof.seriesProof??''))return no('MINUTE_OR_PARENT_PROVENANCE_MISMATCH');
 if(!m||m.start!==t-M||m.end!==t||m.trades<=0||!m.ohlc)return no('FINAL_MINUTE_TAPE_UNAVAILABLE');
 if(!m.ohlc.openOrderUnambiguous||!m.ohlc.closeOrderUnambiguous)return no('TRADE_TIMESTAMP_TIE_ORDER_UNVERIFIED');
 if(!eq(m.volume,b.volume)||!eq(m.turnover,b.turnover)||!['open','close','high','low'].every(k=>eq(m.ohlc[k],b[k])))return no('FINAL_MINUTE_TAPE_OHLCV_TURNOVER_MISMATCH');
 return {status:'SEPARATE_1M_AGGREGATE_RECONCILED',reason:'FINAL_MINUTE_TAPE_AND_PARENT_RECONCILED',asOf:t,realMinutes:proof.realMinutes,evidenceId:hash([common.evidenceId,proof.parentProof,proof.seriesProof,proof.finalProof]),...SAFE};
}
