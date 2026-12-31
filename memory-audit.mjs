// Read-only NCP memory diagnostic; no scanner start/stop, no configuration writes,
// no external network, no raw journal payload in output. Run outside scan if possible.
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const MiB=1048576;
const mib=k=>Number.isFinite(k)?Math.round(k/1024*10)/10:null;
const bytesMiB=v=>typeof v==='string'&&/^\d+$/.test(v)&&Number(v)<Number.MAX_SAFE_INTEGER?Math.round(Number(v)/MiB*10)/10:null;
export function memInfo(s){
 const keys=['MemTotal','MemAvailable','SwapTotal','SwapFree','SwapCached','Dirty','Writeback'];
 const x=Object.fromEntries(keys.map(k=>[k,mib(Number(s.match(new RegExp('^'+k+':\\s+(\\d+)\\s+kB','m'))?.[1]))]));
 return {...x,swapUsedMiB:x.SwapTotal===null||x.SwapFree===null?null:Math.round((x.SwapTotal-x.SwapFree)*10)/10};
}
const command=(bin,args)=>{const r=spawnSync(bin,args,{encoding:'utf8',timeout:8000,maxBuffer:4*MiB,env:{...process.env,LC_ALL:'C'}});return r.status===0?{ok:true,text:r.stdout}:{ok:false,text:''};};
const safeNum=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
export function parseJournal(lines){
 const runs=[];let run=null,unpaired=0;const trackedStages=new Set(['COLLECT','BASE','OPTIONAL']);
 for(const line of lines.split('\n')){
  const m=line.match(/\bDARK_(LIVE_(?:RESOURCES|START|VERIFIED|FAILED|SKIP)|SPEED_PHASE) (\{.*\})\s*$/);if(!m)continue;
  let d;try{d=JSON.parse(m[2]);}catch{continue;}
  if(m[1]==='LIVE_RESOURCES'){run={resources:{freeMiB:safeNum(d.freeMiB),memAvailableMiB:safeNum(d.memAvailableMiB),swapTotalMiB:safeNum(d.swapTotalMiB)},phases:[],outcome:'INCOMPLETE_IN_LOG_WINDOW'};runs.push(run);continue;}
  if(!run){unpaired++;continue;}
  if(m[1]==='LIVE_START'){run.kind=['FULL','TRACK'].includes(d.kind)?d.kind:'UNKNOWN';run.slot=safeNum(d.slot);}
  if(m[1]==='SPEED_PHASE'&&trackedStages.has(d.stage))run.phases.push({stage:d.stage,rssMiB:safeNum(d.rssMiB),ms:safeNum(d.ms),optionalStatus:typeof d.status==='string'&&/^[A-Z_]+$/.test(d.status)?d.status:null});
  if(m[1]==='LIVE_VERIFIED'){run.outcome='VERIFIED';run.scope=safeNum(d.scope);run=null;}
  if(m[1]==='LIVE_FAILED'){run.outcome='FAILED';run.failure=typeof d.error==='string'&&/^[A-Z0-9_]+$/.test(d.error)?d.error:'UNCLASSIFIED';run=null;}
  if(m[1]==='LIVE_SKIP'){run.outcome='SKIPPED';run=null;}
 }
 const phaseMax={};for(const r of runs)for(const p of r.phases)if(p.rssMiB!==null)phaseMax[p.stage]=Math.max(phaseMax[p.stage]??0,p.rssMiB);
 return {runs: runs.slice(-12),observedRuns:runs.length,unpairedEvents:unpaired,phaseMaxNodeRssMiB:phaseMax,phaseMetric:'NODE_RSS_AT_PHASE_END_NOT_WHOLE_CGROUP_PEAK'};
}
export function unitSummary(s){
 const a=Object.fromEntries(s.split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
 return {activeState:a.ActiveState??null,subState:a.SubState??null,result:a.Result??null,memoryCurrentMiB:bytesMiB(a.MemoryCurrent),memoryPeakMiB:bytesMiB(a.MemoryPeak),memorySwapCurrentMiB:bytesMiB(a.MemorySwapCurrent),memoryMaxMiB:bytesMiB(a.MemoryMax),controlGroup:typeof a.ControlGroup==='string'&&/^\/[a-zA-Z0-9_.@/-]+$/.test(a.ControlGroup)&&!a.ControlGroup.split('/').includes('..')?a.ControlGroup:null};
}
export function oomSummary(s){
 const events=s.split('\n').filter(x=>/out of memory|oom-kill|oom_kill|killed process.*total-vm/i.test(x));
 return {matchingLogLines:events.length,notCountOfUniqueIncidents:true};
}
async function main(){
 const units=['dark-live-scan.service','dark-live-web.service','dark-web-unified.service'];
 const report={schema:'dark-memory-audit-v1',observedAt:new Date().toISOString(),host:memInfo(await readFile('/proc/meminfo','utf8')),units:{},readOnly:true};
 for(const u of units){
  const r=command('systemctl',['show',u,'--property=ActiveState,SubState,Result,MemoryCurrent,MemoryPeak,MemorySwapCurrent,MemoryMax,ControlGroup']);
  report.units[u]=r.ok?unitSummary(r.text):{status:'UNAVAILABLE'};
  const c=report.units[u].controlGroup;if(c){try{const s=await readFile('/sys/fs/cgroup'+c+'/memory.events','utf8');report.units[u].cgroupEvents=Object.fromEntries(s.split('\n').map(x=>x.trim().split(/\s+/)).filter(([k,v])=>['low','high','max','oom','oom_kill','oom_group_kill'].includes(k)&&/^\d+$/.test(v)).map(([k,v])=>[k,Number(v)]));}catch{report.units[u].cgroupEvents=null;}}
 }
 const scan=command('journalctl',['-u','dark-live-scan.service','-n','1500','-o','cat','--no-pager']);
 report.scan=scan.ok?parseJournal(scan.text):{status:'UNAVAILABLE'};
 const oom=command('journalctl',['-k','--since','24 hours ago','-n','2000','-o','cat','--no-pager']);
 report.kernel=oom.ok?{status:'AVAILABLE_LIMITED_WINDOW',...oomSummary(oom.text)}:{status:'UNAVAILABLE'};
 console.log(JSON.stringify(report,null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('DARK_MEMORY_AUDIT_STOP '+e.message);process.exitCode=1;});
