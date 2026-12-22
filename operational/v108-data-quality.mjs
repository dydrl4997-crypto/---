// Diagnostic candidate only. Preserves 60s fresh-trade and all execution gates.
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const states=['FRESH','LAST_TRADE_OLD','AGED_DURING_SCAN','MISSING_ROW','DUPLICATE_ROW','INVALID_FIELDS','FUTURE_TRADE_TIMESTAMP','BATCH_ERROR','INVALID_BATCH'];
export function auditBatch(symbols, rows, observedAt, failure=null){
 if(!Array.isArray(symbols)||!symbols.length||new Set(symbols).size!==symbols.length||symbols.some(s=>!/^KRW-[A-Z0-9]+$/.test(s))||!Number.isSafeInteger(observedAt))throw Error('QUALITY_SCOPE_INVALID');
 const expected=new Set(symbols);const invalid=!Array.isArray(rows)||rows.some(r=>!r||!expected.has(r.market));
 return symbols.map(symbol=>{
  const record=(status,extra={})=>({symbol,status,observedAt,...extra});
  if(failure)return record('BATCH_ERROR');
  if(invalid)return record('INVALID_BATCH');
  const hits=rows.filter(r=>r.market===symbol);if(hits.length!==1)return record(hits.length?'DUPLICATE_ROW':'MISSING_ROW');
  const t=hits[0];if(!finite(t.trade_price)||t.trade_price<=0||!finite(t.acc_trade_price_24h)||t.acc_trade_price_24h<0||!finite(t.signed_change_rate)||!Number.isSafeInteger(t.trade_timestamp)||t.trade_timestamp<=0)return record('INVALID_FIELDS');
  const tradeAt=t.trade_timestamp,age=observedAt-tradeAt;if(age<0)return record('FUTURE_TRADE_TIMESTAMP',{tradeAt});
  return record(age<=60000?'FRESH':'LAST_TRADE_OLD',{tradeAt,turnover:t.acc_trade_price_24h,change:t.signed_change_rate});
 });
}
export function summarizeDiscovery(records, completedAt){
 if(!Array.isArray(records)||!Number.isSafeInteger(completedAt)||new Set(records.map(r=>r.symbol)).size!==records.length||records.some(r=>!states.includes(r.status)||!Number.isSafeInteger(r.observedAt)||r.observedAt>completedAt))throw Error('QUALITY_RECORDS_INVALID');
 const counts=Object.fromEntries(states.map(s=>[s,0])),fresh=[];
 for(const r of records){let state=r.status;if(state==='FRESH'&&(!Number.isSafeInteger(r.tradeAt)||r.tradeAt>r.observedAt||r.observedAt-r.tradeAt>60000))throw Error('FRESH_RECORD_INVALID');if(state==='FRESH'&&completedAt-r.tradeAt>60000)state='AGED_DURING_SCAN';counts[state]++;if(state==='FRESH')fresh.push({symbol:r.symbol,tradeAt:r.tradeAt,turnover:r.turnover,change:r.change});}
 return {universe:records.length,fresh,counts,unverified:records.length-fresh.length,policy:'UNCHANGED_60S_LAST_TRADE',entryAllowed:false};
}
export function summarizeFrameQuality(rows){
 if(!Array.isArray(rows))throw Error('FRAME_ROWS_INVALID');const counts={},frameCounts={};
 for(const r of rows){counts[r.dataStatus]=(counts[r.dataStatus]??0)+1;for(const tf of ['15m','30m','1h','4h']){const h=r.context?.dataHealth?.[tf],p=frameCounts[tf]??={complete:0,gapped:0,latestMissing:0,unverified:0,gapCount:0};if(!h||h.sourceFresh!==true||!Number.isInteger(h.gaps)||h.gaps<0){p.unverified++;continue;}if(!h.latest)p.latestMissing++;else if(h.gaps)p.gapped++;else p.complete++;p.gapCount+=h.gaps;}}
 return {scope:rows.length,counts,frameCounts,normalNoTradeConfirmed:false,entryAllowed:false};
}
