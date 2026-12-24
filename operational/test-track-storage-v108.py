"""Historical published payload replay plus explicitly synthetic failure injection."""
import collections,copy,hashlib,importlib.util,json,pathlib,subprocess,sys,tempfile
P=pathlib.Path(__file__).with_name('track-storage-v108.py')
spec=importlib.util.spec_from_file_location('storage',P);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def enc(x): return json.dumps(x,separators=(',',':'),ensure_ascii=False).encode()
def tiny():
 d={'schema':'dark-v108-daily-index-v1','fullMarketCoverage':False,'scope':1,'asOf':900000,'baselineAsOf':0,'runId':'test','day':'2026-12-24','ordersEnabled':False,'alertsEnabled':False,'entryAllowed':False,'legacyScannerUsed':False}
 p=enc({'asOf':d['asOf'],'runId':d['runId'],'rows':[{'symbol':'KRW-BTC'}]})
 d['pages']=[{'file':'001.json','bytes':len(p),'sha256':hashlib.sha256(p).hexdigest(),'count':1}]
 return {'index.json':enc(d),'session.json':enc({'asOf':d['asOf'],'baselineAsOf':0}),'state.json':enc({'asOf':d['asOf']}),'pages/001.json':p}
def fails(f,reason):
 try:f()
 except (ValueError,KeyError) as e:
  assert reason in str(e),(reason,str(e));return
 raise AssertionError('expected '+reason)
def tests():
 f=tiny();d=m.validate(f);a=m.measure(f);assert a['roundTrip'] and a['rawBytes']==sum(map(len,f.values()))
 for change,reason in [
  (lambda g:g.update({'pages/001.json':b'bad'}),'PAGE_HASH_OR_SIZE'),
  (lambda g:g.pop('state.json'),'MISSING_METADATA'),
  (lambda g:g.update({'raw-tape.json':b'{}'}),'FILE_OR_MARKET_COVERAGE'),
  (lambda g:g.update({'session.json':enc({'asOf':1,'baselineAsOf':0})}),'METADATA_CUTOFF')]:
  g=dict(f);change(g);fails(lambda:m.validate(g),reason)
 v=m.charge(d,a,{});assert v['trackBytes']==a['chargedBytes'] and v['rawTrackBytes']==a['rawBytes']
 fails(lambda:m.charge(d,a,v),'DUPLICATE_RUN')
 old={'day':d['day'],'trackBytes':100000,'lastRun':'old'};z=m.charge(d,a,old);assert z['carriedLegacyRawBytes']==100000 and z['trackBytes']==100000+a['chargedBytes']
 fails(lambda:m.charge(d,a,{'day':d['day'],'trackBytes':m.DAY,'lastRun':'old'}),'DAILY_TRACK_STORAGE_BUDGET')
 fails(lambda:m.charge(d,{**a,'chargedBytes':m.BATCH+1},{}),'TRACK_BATCH_BYTE_CAP_COMPRESSED')
 fails(lambda:m.charge(d,{**a,'rawBytes':m.RAW_GUARD+1},{}),'TRACK_RAW_SAFETY_CAP')
 fails(lambda:m.charge(d,a,{'day':d['day'],'trackBytes':-1}),'INVALID_BUDGET')
 fails(lambda:m.charge(d,a,{'day':d['day'],'trackBytes':1,'accounting':'other'}),'UNKNOWN_ACCOUNTING')
 assert m.charge({**d,'day':'2026-12-25'},a,z)['trackBytes']==a['chargedBytes']
 assert m.charge(d,{**a,'chargedBytes':m.BATCH},{'day':d['day'],'trackBytes':m.DAY-m.BATCH,'lastRun':'old'})['trackBytes']==m.DAY
 with tempfile.TemporaryDirectory() as td:
  root=pathlib.Path(td)
  for k,b in f.items(): p=root/k;p.parent.mkdir(exist_ok=True,parents=True);p.write_bytes(b)
  assert m.snapshot(root)==f
  (root/'link').symlink_to(root/'index.json');fails(lambda:m.snapshot(root),'UNEXPECTED_SYMLINK')
 print('DARK_STORAGE_TESTS 16 checks PASS (synthetic)')
def history(repo):
 def git(*a):return subprocess.check_output(['git','-C',repo,*a])
 def files(ref,prefix):
  names=git('ls-tree','-r','--name-only',ref,'--',prefix).decode().splitlines()
  return {n.removeprefix(prefix+'/'):git('show',ref+':'+n) for n in names}
 refs=git('log','-n','40','--format=%H','--','daily-v108-track/index.json').decode().splitlines()
 results=[];skipped=[];largest=None
 for ref in reversed(refs):
  try:
   f=files(ref,'daily-v108-track');d=m.validate(f);a=m.measure(f)
   assert a['roundTrip']; assert a['chargedBytes']<=m.BATCH
   row={'commit':ref,'run':d['runId'],'asOf':d['asOf'],'day':d['day'],'scope':d['scope'],**{k:v for k,v in a.items() if k!='files'}}
   results.append(row)
   if largest is None or a['rawBytes']>largest[0]:largest=(a['rawBytes'],f)
  except (ValueError,KeyError,AssertionError,subprocess.CalledProcessError) as e:skipped.append({'commit':ref,'reason':str(e)})
 assert len(results)>=8,('published sample too small',len(results),skipped)
 # Stress test: use largest actual row objects from latest full snapshot, not a live failed run.
 full=files('HEAD','daily-v108');idx=m.decode(full['index.json'])
 rows=[]
 for p in idx['pages']:
  blob=full['pages/'+p['file']];assert len(blob)==p['bytes'] and hashlib.sha256(blob).hexdigest()==p['sha256']
  rows.extend(m.decode(blob)['rows'])
 assert len(rows)==idx['scope']
 rows.sort(key=lambda x:len(enc(x)),reverse=True)
 stress=[]
 for count in [59,60]:
  old=largest[1];d=m.decode(old['index.json']);d['scope']=count;d['pages']=[]
  f={k:v for k,v in old.items() if not k.startswith('pages/')}
  for i,start in enumerate(range(0,count,20),1):
   name=f'{i:03}.json';part=rows[start:min(start+20,count)]
   b=enc({'asOf':d['asOf'],'runId':d['runId'],'rows':part})
   d['pages'].append({'file':name,'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest(),'count':len(part)})
   f['pages/'+name]=b
  f['index.json']=enc(d)
  m.validate(f);a=m.measure(f);assert a['chargedBytes']<=m.BATCH
  stress.append({'syntheticSizeOnly':True,'sourceFullRun':idx['runId'],'scope':count,**{k:v for k,v in a.items() if k!='files'}})
 sums={}
 for day in sorted(set(x['day'] for x in results)):
  r=[x for x in results if x['day']==day];sums[day]={'count':len(r),'rawBytes':sum(i['rawBytes'] for i in r),'chargedBytes':sum(i['chargedBytes'] for i in r)}
 max_charge=max(x['chargedBytes'] for x in results+stress)
 result={'actualPublished':len(results),'skipped':skipped,'rows':results,'stress':stress,'daily':sums,'worst64FocusProjection':max_charge*64,'maximumCharge':max_charge,'guard':m.BATCH,'dailyGuard':m.DAY,'sourceHead':git('rev-parse','HEAD').decode().strip(),'productionWrites':0,'apiCalls':0}
 print('DARK_STORAGE_REPLAY '+json.dumps(result,separators=(',',':')))
 assert max_charge*64<=m.DAY,'64 FOCUS PROJECTION DAILY CAP'
if __name__=='__main__':
 tests()
 if len(sys.argv)>1:history(sys.argv[1])
