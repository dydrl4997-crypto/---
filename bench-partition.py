"""Offline synthetic regression; actual frozen research engine, no live data."""
import copy, hashlib, importlib.util, json, pathlib, subprocess, sys, tempfile
HERE=pathlib.Path(__file__).resolve().parent
OP=HERE/'frozen-operational'; ROOT=HERE/'frozen-r14/scanner'
sys.argv.insert(1,str(ROOT))
spec=importlib.util.spec_from_file_location('fixture',OP/'test-current-v108-research.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def data(n,t,prior=False):
 rows=[]
 for i in range(n):
  b,s,p=m.Test().fixture()
  b.update(symbol='KRW-BTC' if i==n//2 else f'KRW-T{i}',koreanName=f'시험{i}',turnover24h=1e9+i*1e6)
  delta=t-m.T
  for tf,arr in s.items():
   unit=arr[0]['end']-arr[0]['time'];d=(t//unit-m.T//unit)*unit
   for bar in arr:bar['time']+=d;bar['end']+=d
   b['candleEnds'][tf]+=d
   for h in b['dataHealth']:
    if h['tf']==tf:h['expected']+=d
  b['initialTicker']['tradeAt']+=delta;b['initialTicker']['observedAt']+=delta
  if i%7==0:m.Test().tape(b,.6);b['flow']['tape']['rows'][0]['end']=t
  if i%7==1:m.Test().tape(b,.4);b['flow']['tape']['rows'][0]['end']=t
  if i%7==2:p['PULLBACK']['balanced']['evidence']['trigger15']=False
  if i%7==3:s['15m'].pop(-5)
  if i%7==4:b['marketWarning']=None
  if i%7==5:b['initialTicker']['status']='UNVERIFIED'
  if i%7==6:b['turnover24h']=1e7
  rows.append(dict(source=b,sets=s,branches=p))
 return dict(asOf=t,finishedAt=t+3000,rows=rows,ordersEnabled=False,alertsEnabled=False,legacyScannerUsed=False,fullMarketCoverage=n==492,market={'context':'GLOBAL_FIXED'},marketState={'observed':t})
def run(n,d,prior=None,slot=m.T):
 b=data(n,slot);full=d/'input.json';full.write_text(json.dumps(b,separators=(',',':')))
 spool=d/'spool';nodefull=d/'node.json';ser=[]
 for mode,path in [('full',nodefull),('stream',spool)]:
  r=subprocess.check_output(['node',str(HERE/'bench-partition-serializer.mjs'),mode,str(full),str(path)],cwd=HERE,text=True);ser.append(json.loads(r))
 full=nodefull
 del b
 res=[]
 for mode,inp in [('full',full),('stream',spool)]:
  out=d/(mode+'.json');cmd=[sys.executable,str(HERE/'partition-shadow.py'),str(OP/'current-v108-research.py'),str(ROOT),str(inp),str(out),'--mode',mode]+(['--previous',str(prior)] if prior else [])
  r=subprocess.run(cmd,check=True,capture_output=True,text=True);res.append(json.loads(r.stdout))
 a=(d/'full.json').read_bytes();c=(d/'stream.json').read_bytes()
 assert a==c, 'OUTPUT_DIVERGED'
 # Run five-strategy approved grade adapter on both identical Python outputs.
 js="""import {approvedGrades} from './frozen-operational/approved-grades-v108.mjs';import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';const [i,a,b]=process.argv.slice(1);const get=async p=>JSON.parse(await readFile(p,'utf8'));const batch=await get(i),x=approvedGrades(batch,await get(a)),y=approvedGrades(batch,await get(b));assert.deepEqual(x,y);console.log(JSON.stringify(x.report.approvedCounts));"""
 grades=json.loads(subprocess.check_output(['node','--input-type=module','-e',js,str(full),str(d/'full.json'),str(d/'stream.json')],cwd=HERE,text=True))
 return dict(scope=n,slot=slot,runs=res,serializer=ser,fullSha256=hashlib.sha256(a).hexdigest(),streamSha256=hashlib.sha256(c).hexdigest(),fiveApprovedCounts=grades,parsedOutputEqual=True,byteIdentical=a==c),d/'full.json'
if __name__=='__main__':
 results=[]
 with tempfile.TemporaryDirectory(prefix='dark-partition-') as tmp:
  p=pathlib.Path(tmp)
  for n in (60,492):
   d=p/str(n);d.mkdir();r,out=run(n,d);results.append(r);print(json.dumps(r),flush=True)
   if n==60:
    prev=p/'prior.json';prev.write_text(json.dumps(json.loads(out.read_text())['tracking']))
    d2=p/'next';d2.mkdir();r2,_=run(60,d2,prev,m.T+900000);results.append(r2);print(json.dumps(r2),flush=True)
  # Tamper, prove no partial output.
  d=p/'60';f=d/'spool'/'rows.jsonl';f.write_bytes(f.read_bytes().replace(b'KRW-T0',b'KRW-X0',1))
  bad=p/'bad.json'
  cmd=[sys.executable,str(HERE/'partition-shadow.py'),str(OP/'current-v108-research.py'),str(ROOT),str(d/'spool'),str(bad),'--mode','stream']
  r=subprocess.run(cmd,capture_output=True);assert r.returncode!=0 and not bad.exists()
  result={'scope':'FROZEN_ENGINE_SYNTHETIC_OFFLINE','results':results,'tamperRejectedNoOutput':True,'productionChanged':False}
  (HERE/'partition-shadow-result.json').write_text(json.dumps(result,indent=2)+'\n')
