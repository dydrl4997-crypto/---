// Read-only candidate observation. Reuses exact V83 ID parsing / V84 tape reconciliation.
// Five-minute evidence cannot change current or previous V108 grade or entry.
import {readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const M=300000, safe={ordersEnabled:false,alertsEnabled:false,entryOverride:false,gradeOverride:false};
const valid=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
export function decodeFive(rows,market,end){
 if(!Array.isArray(rows)||rows.length>3)throw Error('CANDLE_RESPONSE');
 const a=rows.map(x=>{
  const t=Date.parse(String(x.candle_date_time_utc).replace(' ','T')+'Z');
  const b={time:t,end:t+M,open:x.opening_price,high:x.high_price,low:x.low_price,close:x.trade_price,volume:x.candle_acc_trade_volume,turnover:x.candle_acc_trade_price};
  if(x.market!==market||Number(x.unit)!==5||!Number.isSafeInteger(t)||t%M||t>=end||!['open','high','low','close','volume','turnover'].every(k=>valid(b[k]))||b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close))throw Error('CANDLE_FIELDS');
  return b;
 });
 if(new Set(a.map(b=>b.time)).size!==a.length)throw Error('CANDLE_DUPLICATE');
 return a.find(b=>b.end===end)||null;
}
export async function observe(api,normalizeTick,reconcileTape,symbol,end,{clock=Date.now,deadline=Infinity,maxPages=3}={}){
 const out={symbol,end,observedAt:null,status:'UNKNOWN',reason:null,bar:null,flow:null,pages:0,...safe};
 let cursor;const ids=new Set(),cursors=new Set(),ticks=[];
 const guard=()=>{if(clock()<end||clock()>=deadline)throw Error('BUDGET_OR_FUTURE_SLOT');};
 try{
  guard();const kst=new Date(end+9*3600000).toISOString().slice(0,19);
  const b=decodeFive(await api('v1/candles/minutes/5',{market:symbol,to:kst,count:3}),symbol,end);guard();
  out.bar=b;out.status=b?'BAR_ONLY':'UNKNOWN';out.reason=b?'INCOMPLETE_TAPE':'EXACT_5M_MISSING';
  for(let i=0;i<maxPages;i++){
   guard();const raw=await api('v1/trades/ticks',{market:symbol,count:500,...(cursor?{cursor}:{})});guard();out.pages++;
   if(!Array.isArray(raw)||raw.length>500)throw Error('TAPE_RESPONSE');
   if(!raw.length)break;
   const norm=raw.map(t=>normalizeTick(t,symbol));
   if(norm.some((x,i)=>x.ts>clock()||i&&x.ts>norm[i-1].ts))throw Error('TAPE_TIME');
   if(norm.some(x=>ids.has(x.id))){out.reason='CROSS_PAGE_OVERLAP';break;}
   norm.forEach(x=>ids.add(x.id));ticks.push(...raw);
   if(b){const r=reconcileTape([b],ticks,symbol);if(r.status==='VERIFIED'){out.status='RAW_RECONCILED';out.reason='EXACT_CANDLE_RECONCILED';out.flow={buyTurnover:r.buyTurnover,sellTurnover:r.sellTurnover,buyShare:r.buyShare,trades:r.trades,duplicates:r.duplicates};break;}}
   else{
    const before=ticks.some(x=>Number(x.timestamp)<end-M),after=ticks.some(x=>Number(x.timestamp)>=end),inside=ticks.some(x=>Number(x.timestamp)>=end-M&&Number(x.timestamp)<end);
    if(before&&after&&!inside){out.status='NO_TRADE_BRACKETED';out.reason='NO_INSIDE_TRADE_BRACKETED';break;}
    if(inside){out.reason='TRADE_EXISTS_CANDLE_MISSING';break;}
   }
   if(norm.at(-1).ts<end-M||raw.length<500)break;
   cursor=norm.at(-1).id;if(cursors.has(cursor)){out.reason='CURSOR_REPEAT';break;}cursors.add(cursor);
  }
 }catch(e){out.reason=e.message;if(out.status!=='BAR_ONLY')out.status='UNKNOWN';out.flow=null;}
 out.observedAt=clock();return out;
}
async function main(){
 const [root,dir]=process.argv.slice(2);if(!root||!dir)throw Error('usage: scanner_root reports_dir');
 const p=resolve(dir,'p1-strategy-research.json'),r=JSON.parse(await readFile(p,'utf8'));
 if(r.schema!=='dark-p1-research-v1'||Object.keys(safe).some(k=>r[k]!==false)||r.watchSelected.length>10)throw Error('unsafe watch');
 const load=n=>import(pathToFileURL(resolve(root,'server',n)).href);
 const {makeApiV83}=await load('trade-api-v83.mjs'),{normalizeTick,reconcileTape}=await load('flow-v84.mjs'),{paceApi}=await load('stability-v104.mjs');
 const api=paceApi(makeApiV83(),undefined,150);
 const start=Date.now(),end=Math.floor(start/M)*M, deadline=Math.min(start+45000,r.asOf+900000-100000);
 const results=[];
 for(const x of r.watchSelected){
  if(Date.now()>=deadline){results.push({symbol:x.symbol,end,status:'UNKNOWN',reason:'TIME_BUDGET',...safe});continue;}
  const row=await observe(api,normalizeTick,reconcileTape,x.symbol,end,{deadline});results.push(row);
  if(/HTTP (429|418)|HTTP_(429|418)/.test(row.reason)){for(const y of r.watchSelected.slice(results.length))results.push({symbol:y.symbol,end,status:'UNKNOWN',reason:'RATE_LIMIT_STOP',...safe});break;}
 }
 const obs={schema:'dark-p1-five-minute-v1',primaryAsOf:r.asOf,end,observedAt:Date.now(),scope:'ONE_LATEST_CLOSED_5M_PER_FULL_SCAN',selected:r.watchSelected.length,results,...safe};
 r.fiveMinute=obs;
 const tpath=resolve(dir,'tracking-state.json');const t=JSON.parse(await readFile(tpath,'utf8'));if(t.p1.asOf!==r.asOf)throw Error('p1 state mismatch');const hist=t.p1.observationHistory??[];
 t.p1.observationHistory=[...hist,obs].slice(-32);t.p1.observation=obs;
 for(const [f,v] of [[p,r],[tpath,t]]){await writeFile(f+'.tmp',JSON.stringify(v));await rename(f+'.tmp',f);}
 console.log('P1_FIVE_MINUTE '+JSON.stringify({selected:obs.selected,results:results.map(x=>({symbol:x.symbol,status:x.status,reason:x.reason}))}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
