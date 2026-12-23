// Bootstrap an ungraded research queue from the verified published baseline,
// without trusting arbitrary prior files or altering historical grade state.
import {readFile} from 'node:fs/promises';import {join,dirname} from 'node:path';import {createHash} from 'node:crypto';import {buildResearchQueue} from './daily-v108-session.mjs';
export async function seedResearch(prior,priorDir,slot){
 if(!prior||Array.isArray(prior.researchQueue))return prior;
 if(slot-prior.baselineAsOf>4*3600000)return {...prior,researchQueue:[]};
 const base=join(dirname(priorDir),'daily-v108'),idx=JSON.parse(await readFile(join(base,'index.json'),'utf8'));
 if(idx.schema!=='dark-v108-daily-index-v1'||idx.asOf!==prior.baselineAsOf||idx.day!==prior.day||idx.fullMarketCoverage!==true||idx.entryAllowed!==false||idx.legacyScannerUsed!==false||!Array.isArray(idx.pages)||idx.pages.length!==Math.ceil(idx.scope/20))throw Error('RESEARCH_SEED_INDEX');
 const rows=[];
 for(const [i,p] of idx.pages.entries()){if(p.file!==String(i+1).padStart(3,'0')+'.json'||p.bytes>240000)throw Error('RESEARCH_SEED_PATH');
 const bytes=await readFile(join(base,'pages',p.file));if(bytes.length!==p.bytes||createHash('sha256').update(bytes).digest('hex')!==p.sha256)throw Error('RESEARCH_SEED_HASH');
 const x=JSON.parse(bytes);if(x.asOf!==idx.asOf||x.runId!==idx.runId||x.rows.length!==p.count||x.rows.some(r=>r.branches.length!==3||r.branches.some(b=>b.entryAllowed!==false)))throw Error('RESEARCH_SEED_PAGE');rows.push(...x.rows);}
 if(rows.length!==idx.scope||new Set(rows.map(r=>r.symbol)).size!==rows.length)throw Error('RESEARCH_SEED_SCOPE');
 return {...prior,researchQueue:buildResearchQueue({...idx,rows},null,idx.candidates)};
}
