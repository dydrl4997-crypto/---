// Offline only. Run against a separately verified extracted user archive and captured snapshot.
import {readFile,writeFile,rename,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {buildManifest} from './shadow-bridge.mjs';
const [originalArg,sourceArg,outArg,archiveArg]=process.argv.slice(2);
if(!archiveArg||!outArg)throw Error('usage: node run-shadow-replay.mjs EXTRACTED_R14 CAPTURED_SOURCE NEW_OUTPUT ORIGINAL_ZIP');
const original=resolve(originalArg),src=resolve(sourceArg),out=resolve(outArg),archive=resolve(archiveArg);
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const load=async p=>JSON.parse(await readFile(p,'utf8'));
const originalHash=await sha(archive);
if(originalHash!=='13475cbff8f9c6d94d9e1c5ecc661edeb9531b76979dcbb863590387f93a0152')throw Error('archive hash mismatch');
const run=(args)=>{const p=spawnSync('python3',args,{cwd:original,stdio:'inherit'});if(p.status!==0)throw Error('original pipeline failed');};
try{await stat(out);throw Error('output exists');}catch(e){if(e.code!=='ENOENT')throw e;}
run(['verify-r14.py','--verify-only']);
const inputs=['latest.json','candles.json','candidate-evidence-v110.json'];
const hash=async()=>Object.fromEntries(await Promise.all(inputs.map(async n=>[n,await sha(join(src,n))])));
const before=await hash();
run(['scanner/server/sync-pipeline-v112.py',src,out]);
const {buildReport}=await import(pathToFileURL(join(original,'scanner/server/market-v106.mjs')).href);
const source=await load(join(src,'latest.json')),cache=await load(join(src,'candles.json'));
const reports={};
for(const n of ['pullback-v901','rebound-v911','momentum-v92','exit-wave-v93','integrated-v94','sync-v111','risk-v107','strategy-v108','tracking-v109','context-v113','wave-watch-v114','position-review-v115'])reports[n]=await load(join(out,n+'-shadow.json'));
reports['market-v106']=buildReport(source,cache,reports['integrated-v94'],null);
await writeFile(join(out,'market-v106-shadow.json'),JSON.stringify(reports['market-v106']),{flag:'wx'});
const after=await hash();if(JSON.stringify(before)!==JSON.stringify(after))throw Error('input changed during replay');
// Only write the publication-safe manifest after all reports and file fingerprints pass.
const manifest=buildManifest(source,reports,{generatedAt:Date.now(),sourceSha256:before['latest.json'],cacheSha256:before['candles.json'],originalSha256:originalHash});
const tmp=join(out,'integration-manifest.tmp'),dest=join(out,'integration-manifest.json');
await writeFile(tmp,JSON.stringify(manifest,null,2),{flag:'wx'});await rename(tmp,dest);console.log(JSON.stringify(manifest));
