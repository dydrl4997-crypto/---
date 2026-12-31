import {readFile,writeFile} from 'node:fs/promises';
import {spool} from './partition-spool.mjs';
const [mode,input,out]=process.argv.slice(2);
const peak=async()=>Number((await readFile('/proc/self/status','utf8')).match(/^VmHWM:\s+(\d+)/m)[1])/1024;
const batch=JSON.parse(await readFile(input,'utf8')),before=await peak(),start=performance.now();
if(mode==='full')await writeFile(out,JSON.stringify(batch),{flag:'wx'});
else if(mode==='stream')await spool(batch,out);
else throw Error('INVALID_MODE');
console.log(JSON.stringify({mode,scope:batch.rows.length,beforePeakMiB:before,peakRssMiB:await peak(),ms:Math.round(performance.now()-start)}));
