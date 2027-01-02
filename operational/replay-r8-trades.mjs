import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {analyzeCommonTrade,attachCommonFlowDiagnostics} from './common-trade-shadow-v108.mjs';
const {reconcileTape,normalizeTick}=await import(pathToFileURL(resolve(process.argv[2],'server/flow-v84.mjs')).href);
const inputs=JSON.parse(readFileSync(0,'utf8')),counts={legacyVerified:0,commonVerified:0,commonUnverified:0,priorVerified:0,cvdVerified:0,segmentsChecked:0,minuteChecked:0,disagreements:[],reasons:{},cvdFinalMutationChecks:0,cvdFinalMutationMissed:0};
const near=(a,b,scale=0)=>a===null&&b===null||typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),scale,1e-12)*1e-7;
const compare=(a,b)=>a&&b&&Object.keys(b).every(k=>near(a[k],b[k],k==='netVolume'?b.volume:k==='netTurnover'?b.turnover:0));
for(const input of inputs){
 const {market,bars,ticks,asOf,oracle:o}=input,tape=reconcileTape(bars,ticks,market),v=analyzeCommonTrade({market,bars,ticks,tape,asOf,normalizeTick}),pass=v.status==='VERIFIED_SHADOW';
 if(tape.status==='VERIFIED')counts.legacyVerified++;
 if(pass)counts.commonVerified++;else{counts.commonUnverified++;counts.reasons[v.reason]=(counts.reasons[v.reason]??0)+1;}
 const errors=[];
 if(pass!==o.verified)errors.push('VERIFICATION');
 if(pass&&o.verified){
  if(!compare(v.latest,o.stats))errors.push('AMOUNTS');
  if(v.persistence!==o.persistence)errors.push('PERSISTENCE');
  if(!v.segments.every((s,i)=>compare(s,o.segments[i])))errors.push('SEGMENTS');else counts.segmentsChecked+=3;
  if(!compare(v.comparison.minute,o.minute))errors.push('MINUTE');else counts.minuteChecked++;
  if(Boolean(v.comparison.previous)!==Boolean(o.previous)||o.previous&&!compare(v.comparison.previous,o.previous))errors.push('PREVIOUS');else if(o.previous)counts.priorVerified++;
  if(Boolean(v.cvd1h)!==Boolean(o.cvd)||o.cvd&&!v.cvd1h.every((c,i)=>near(c,o.cvd[i],bars.slice(0,i+1).reduce((s,b)=>s+b.volume,0))))errors.push('CVD');else if(o.cvd)counts.cvdVerified++;
  if(v.cvd1h){
   // Controlled mutation of historical bars, NOT another observed market event.
   const archive={markets:{[market]:{'15m':structuredClone(bars)}}};
   archive.markets[market]['15m'][0].volume*=1.01;
   const source={analysisAsOf:asOf,results:[{symbol:market,dataHealth:[{tf:'15m',sourceFresh:true,latest:true}],flow:{tape,common:v}}]};
   const result={report:{rows:[{symbol:market}]}};
   attachCommonFlowDiagnostics(result,source,archive);
   counts.cvdFinalMutationChecks++;
   if(result.report.rows[0].commonTradeShadow.cvd1h!==null)counts.cvdFinalMutationMissed++;
  }
 }
 if(errors.length)counts.disagreements.push({market,asOf,errors});
}
console.log(JSON.stringify(counts));
