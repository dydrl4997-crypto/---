// Low-cost public ticker observation. No candle/flow claims, grades or entry signals.
const sym=s=>typeof s==='string'&&/^KRW-[A-Z0-9]+$/.test(s);
const goodNum=n=>typeof n==='number'&&Number.isFinite(n);
export async function lightWatch(api,clock=Date.now){
 const startedAt=clock(),list=await api('v1/market/all',{isDetails:'true'});
 if(!Array.isArray(list))throw Error('MARKET_LIST_INVALID');
 const markets=list.filter(r=>sym(r.market)).map(r=>r.market);
 if(!markets.length||new Set(markets).size!==markets.length)throw Error('MARKET_LIST_DUPLICATE_OR_EMPTY');
 let requests=1;const fresh=[],unverified=[],failedBatches=[];
 for(let i=0;i<markets.length;i+=45){
  const asked=markets.slice(i,i+45);let data=[];
  try{requests++;data=await api('v1/ticker',{markets:asked.join(',')});if(!Array.isArray(data)||data.some(r=>!asked.includes(r.market)))throw Error('UNEXPECTED_TICKER_RESPONSE')}
  catch{failedBatches.push(i/45);data=[];}
  const at=clock();
  for(const market of asked){
   const rows=data.filter(r=>r.market===market),r=rows[0];
   if(rows.length!==1||!goodNum(r.trade_price)||r.trade_price<=0||!goodNum(r.acc_trade_price_24h)||r.acc_trade_price_24h<0||!goodNum(r.signed_change_rate)||!Number.isSafeInteger(r.trade_timestamp)||r.trade_timestamp>at||at-r.trade_timestamp>60000){unverified.push(market);continue}
   fresh.push({symbol:market,observedAt:at,tradeAt:r.trade_timestamp,turnover24h:r.acc_trade_price_24h,reportedChangeRate:r.signed_change_rate});
  }
 }
 const finishedAt=clock(),current=fresh.filter(r=>finishedAt-r.tradeAt<=60000);
 unverified.push(...fresh.filter(r=>finishedAt-r.tradeAt>60000).map(r=>r.symbol));
 const eligible=current.filter(r=>r.turnover24h>=300000000);
 const watch=eligible.filter(r=>r.reportedChangeRate>=.07).sort((a,b)=>b.turnover24h-a.turnover24h);
 // Neither ticker rate nor turnover verifies the existing day7 candle strategy.
 return {schema:'dark-light-watch-v1',source:'BITHUMB_PUBLIC_TICKER_ONLY',status:unverified.length?'PARTIAL':'OK',startedAt,finishedAt,universe:markets.length,fresh:current.length,unverified:unverified.length,eligible:eligible.length,watchCount:watch.length,watch:watch.map(r=>({...r,grade:null,entryAllowed:false,reason:'TICKER_ONLY_7PCT_REVIEW'})),failedBatches:failedBatches.length,requests,fullMarketAnalysis:false,entryAllowed:false,ordersEnabled:false,alertsEnabled:false};
}
