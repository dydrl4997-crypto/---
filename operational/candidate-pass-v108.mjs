// Optional bounded evidence pass. Baseline is already verified; any optional
// failure preserves it. No new grade rules, no future or synthetic bars.
import {enrichEvidence,compareEvidence} from './candidate-evidence-v108.mjs';
const Q=900000;
export async function candidatePass({root,source,archive,base,api,analyze,limit,priorSymbols=[],alreadyRequested=[],canProbe=()=>true,now=Date.now,enrich=enrichEvidence}){
 const slot=source.analysisAsOf;
 const fallback=(status,info={},why=null)=>({result:base,source,report:{policy:'CURRENT_V108_CANDIDATE_EVIDENCE_V1',status,...info,applied:false,why,gradeOverride:false,entryAllowed:false}});
 if(!canProbe()||now()>=slot+Q-150000)return fallback('SKIPPED_BUDGET_OR_TIME');
 let evidence;
 try{
   evidence=await enrich(root,{source,archive,preliminary:base.report,api,limit,priorSymbols,alreadyRequested,canProbe,now});
   if(!canProbe()||now()>=slot+Q-90000)return fallback('OPTIONAL_STOP_BASE_PRESERVED',evidence.info);
   if(!evidence.info.verified&&!evidence.info.quoteFresh&&!evidence.info.minuteReconciled)return fallback('NO_NEW_VERIFIED_EVIDENCE',evidence.info);
   const result=await analyze(evidence.source);
   if(now()>=slot+Q-15000)throw Error('EVIDENCE_ANALYSIS_TIME_RESERVE');
   const after=result.report,before=base.report;
   if(after.asOf!==before.asOf||after.scope!==before.scope||after.rows.length!==before.rows.length||after.legacyScannerUsed!==false||after.ordersEnabled!==false||after.alertsEnabled!==false||after.entryAllowed!==false||after.rows.some(r=>Object.values(r.branches).some(b=>b.entryAllowed!==false)))throw Error('CANDIDATE_RESULT_SCOPE_OR_SAFETY');
   const delta=compareEvidence(before,after);
   return {result,source:evidence.source,report:{...evidence.info,status:'RECONCILED_SECOND_PASS',applied:true,gradeOverride:false,comparison:{...delta,changeCount:delta.changes.length,changes:delta.changes.slice(0,24)},entryAllowed:false}};
 }catch(e){return fallback('OPTIONAL_ERROR_BASE_PRESERVED',evidence?.info??{},String(e.message).slice(0,120));}
}
