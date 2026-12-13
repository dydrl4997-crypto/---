async function check(fetcher, now) {
  const interval=900000, boundary=Math.floor(now/interval)*interval;
  const res=await fetcher("https://api.bithumb.com/v1/candles/minutes/15?market=KRW-BTC&count=4");
  if(!res.ok) throw new Error("BITHUMB_HTTP_"+res.status);
  const rows=await res.json();
  if(!Array.isArray(rows)||rows.length>4||!rows.length) throw new Error("BAD_CANDLE_RESPONSE");
  const seen=new Set(), closed=[];
  for(const r of rows){
    if(r.market!=="KRW-BTC"||r.unit!==15||typeof r.candle_date_time_utc!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(r.candle_date_time_utc)) throw new Error("BAD_CANDLE_IDENTITY");
    const t=Date.parse(r.candle_date_time_utc+"Z");
    if(!Number.isFinite(t)||t%interval!==0||t>boundary||seen.has(t)) throw new Error("BAD_CANDLE_TIME");
    seen.add(t);
    const {opening_price:o,high_price:h,low_price:l,trade_price:c,candle_acc_trade_volume:v,candle_acc_trade_price:a}=r;
    if(![o,h,l,c,v,a].every(x=>typeof x==="number"&&Number.isFinite(x)&&x>0)||l>Math.min(o,c)||h<Math.max(o,c))throw new Error("BAD_CANDLE_VALUES");
    if(t+interval<=now)closed.push(t);
  }
  const latest=closed.length?Math.max(...closed):null;
  return {status:latest===boundary-interval?"OK":"STALE_OR_MISSING",checkedAt:new Date(now).toISOString(),latestClosedEnd:latest===null?null:new Date(latest+interval).toISOString(),expectedClosedEnd:new Date(boundary).toISOString(),market:"KRW-BTC",mode:"CONNECTION_TEST_ONLY",orders:false,signals:false};
}
exports.check=check;
exports.handler=async(event)=>{
 const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
 if(event.httpMethod!=="GET")return {statusCode:405,headers,body:JSON.stringify({status:"METHOD_NOT_ALLOWED"})};
 try{const data=await check(u=>fetch(u,{signal:AbortSignal.timeout(8000),redirect:"error",headers:{accept:"application/json"}}),Date.now());return {statusCode:data.status==="OK"?200:503,headers,body:JSON.stringify(data)};}
 catch(e){return {statusCode:502,headers,body:JSON.stringify({status:"UNVERIFIED",reason:String(e.message).slice(0,160),checkedAt:new Date().toISOString(),mode:"CONNECTION_TEST_ONLY",signals:false,orders:false})};}
};
