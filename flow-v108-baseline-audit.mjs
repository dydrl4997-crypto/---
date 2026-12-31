// Extract only the requested market from an existing locally verified result.
// No scans, archive writes/decompression, credentials or production changes.
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {verify} from './web2.mjs';
import {hash,SAFE} from './trade-flow-research.mjs';
const kinds=['PULLBACK','SURGE_PULLBACK','REBOUND','BREAKOUT','MOMENTUM'];
export async function auditPublished(out,market){
 if(!/^KRW-[A-Z0-9]+$/.test(market))throw Error('MARKET_SCOPE');
 const {d,b}=await verify(out);if(d.approvedPolicy!=='V108_APPROVED_FIVE_20261223')throw Error('APPROVED_POLICY_MISSING');
 let found=null,pageHash=null;
 for(const p of d.pages){
  const raw=await readFile(join(out,'pages',p.file));if(raw.length!==p.bytes||hash(raw)!==p.sha256)throw Error('PAGE_CHANGED');
  const x=JSON.parse(raw);if(x.asOf!==d.asOf||x.runId!==d.runId)throw Error('PAGE_IDENTITY');
  for(const r of x.rows)if(r.symbol===market){if(found)throw Error('DUPLICATE_MARKET');found=r;pageHash=p.sha256;}
 }
 const bs=found?.approvedBranches;
 if(found&&(!Array.isArray(bs)||bs.length!==5||new Set(bs.map(x=>x.kind)).size!==5||bs.some(x=>!kinds.includes(x.kind)||![null,'A','B','BMINUS'].includes(x.grade)||x.validGrade!==x.grade||x.entryAllowed!==false)))throw Error('APPROVED_BRANCH_UNVERIFIED');
 return {schema:'V108_PUBLISHED_BASELINE_AUDIT_V1',source:'VERIFIED_LOCAL_RESULT_PAGE',market,asOf:d.asOf,finishedAt:d.finishedAt,fullMarketCoverage:d.fullMarketCoverage,scope:d.scope,runId:d.runId,indexSha256:hash(b),pageSha256:pageHash,status:found?'FOUND':'NOT_IN_THIS_SCOPE',row:found?{symbol:found.symbol,marketWarning:found.marketWarning??null,dataStatus:found.dataStatus??null,turnover24h:found.turnover24h??null,approvedBranches:bs.map(x=>({kind:x.kind,grade:x.grade,validGrade:x.validGrade,firstGrade:x.firstGrade??null,status:x.status??null,evidenceCandidate:typeof x.evidenceCandidate==='boolean'?x.evidenceCandidate:null,facts:x.facts??null,plan:x.plan??null,coreQuality:x.coreQuality??null,entryAllowed:false}))}:null,fullSourceArchiveVerified:false,rawTapeVerified:false,overlayStatus:'UNVERIFIED_FULL_SOURCE_REQUIRED',...SAFE};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [dir,market,path]=process.argv.slice(2);if(!dir||!market||!path)throw Error('usage: node flow-v108-baseline-audit.mjs VERIFIED_OUT_DIR MARKET OUTPUT');
 const r=await auditPublished(dir,market);await writeFile(path,JSON.stringify(r)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({market,asOf:r.asOf,status:r.status,productionChanged:false}));
}
