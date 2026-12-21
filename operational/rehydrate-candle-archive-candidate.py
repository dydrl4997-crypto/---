"""Private candidate: separate candle archive from state using exact verified journal.
No remote I/O, no history pruning or inferred gaps. Fail closed unless reconstructed
Node JSON.stringify bytes equal original raw state SHA. Not a runtime replacement.
"""
import gzip,hashlib,importlib.util,itertools,json,pathlib,sqlite3,subprocess,sys
P=pathlib.Path
def load(n,f):
 s=importlib.util.spec_from_file_location(n,P(__file__).with_name(f));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
j=load('journal','observation-journal-candidate.py')
def require(v,e):
 if not v:raise ValueError(e)
def sha(b):return hashlib.sha256(b).hexdigest()
def split(delivery,journal_path,journal_sha,out):
 d=P(delivery);reportbytes=(d/'latest.json').read_bytes();r=json.loads(reportbytes);state=j.v.read_state(r,d)
 rc=r['stateReceipt'];raw=gzip.decompress((d/'state.json.gz').read_bytes()) if rc['schema']=='dark-continuity-v1' else j.v.unpack(d/'state.bundle',rc)
 jr=j.load_record(journal_path,journal_sha)
 require((jr['runId'],jr['slot'],jr['stateSha256'],jr['reportSha256'])==(r['runId'],r['asOf'],rc['sha256'],sha(reportbytes)),'JOURNAL_RECEIPT_IDENTITY')
 markets=state['candles']['markets'];roster=[];order=None;count=0
 for market,frames in markets.items():
  roster.append([market,list(frames)])
  for tf,bars in frames.items():
   require(tf in ('15m','30m','1h','4h'),'UNEXPECTED_FRAME')
   times=[b['time'] for b in bars];require(times==sorted(set(times)),'UNSORTED_OR_DUPLICATE')
   for b in bars:
    if order is None:order=list(b)
    require(list(b)==order and set(b)=={'time','end','open','high','low','close','volume','turnover'},'MIXED_OR_EXTRA_CANDLE_FIELDS')
    count+=1
 require(count==jr['observed'],'JOURNAL_COUNT')
 state['candles']['markets']=None
 meta={'schema':'dark-private-split-candles-v1','rawSha256':sha(raw),'rawBytes':len(raw),'runId':r['runId'],'slot':r['asOf'],'stateSha256':rc['sha256'],'reportSha256':sha(reportbytes),'journalSha256':journal_sha,'roster':roster,'barKeys':order,'count':count,'template':state}
 packed=gzip.compress(json.dumps(meta,separators=(',',':'),ensure_ascii=False).encode(),compresslevel=6,mtime=0)
 with P(out).open('xb') as f:f.write(packed)
 return {'runId':r['runId'],'count':count,'rawSha256':meta['rawSha256'],'rawBytes':meta['rawBytes'],'metadataBytes':len(packed),'metadataSha256':sha(packed),'journalSha256':journal_sha}
def restore(db,journal_path,journal_sha,meta_path,meta_sha,out):
 before=j.digest(db);b=P(meta_path).read_bytes();require(sha(b)==meta_sha,'METADATA_SHA')
 with gzip.GzipFile(fileobj=__import__('io').BytesIO(b)) as f:raw=f.read(150*1024*1024+1)
 require(len(raw)<=150*1024*1024,'METADATA_RAW_LIMIT')
 m=json.loads(raw);require(m['schema']=='dark-private-split-candles-v1' and m['journalSha256']==journal_sha,'METADATA_SCHEMA')
 jr=j.load_record(journal_path,journal_sha)
 require((m['runId'],m['slot'],m['stateSha256'],m['reportSha256'],m['count'])==(jr['runId'],jr['slot'],jr['stateSha256'],jr['reportSha256'],jr['observed']),'IDENTITY_MISMATCH')
 frames={market:{tf:[] for tf in tfs} for market,tfs in m['roster']};units={15:'15m',30:'30m',60:'1h',240:'4h'};count=0;seen=set()
 with j.ro(db) as c:
  rs=j.receipts(c);require((jr['runId'],jr['slot'],jr['stateSha256'],jr['reportSha256']) in rs,'DB_RECEIPT_MISSING')
  slots={r[0]:r[1] for r in rs};require(set(jr['groups'])=={run for run,slot in slots.items() if slot<=jr['slot'] and c.execute('select 1 from live_candle_variants where first_run=? limit 1',(run,)).fetchone()},'DB_GROUP_COVERAGE')
  for group,rows in itertools.groupby(c.execute('select '+j.KEY+',first_run from live_candle_variants order by '+j.ORDER),lambda x:x[10]):
   if group not in jr['groups']:
    require(group in slots and slots[group]>jr['slot'],'UNATTESTED_GROUP');continue
   g=jr['groups'][group];h=hashlib.sha256();n=0;seen.add(group)
   for row in rows:
    h.update(j.byteskey(row));i=n;n+=1
    if i>=g['count'] or not (g['bits'][i//8]>>(i%8))&1:continue
    market,unit,t,e,o,hi,lo,cl,vol,turn=row[:10]
    tf=units[unit];require(market in frames and tf in frames[market],'ROSTER_MISMATCH')
    fields={'time':t,'end':e,'open':o,'high':hi,'low':lo,'close':cl,'volume':vol,'turnover':turn}
    frames[market][tf].append({k:fields[k] for k in m['barKeys']});count+=1
   require(n==g['count'] and h.hexdigest()==g['rosterSha256'],'ROSTER_HASH_MISMATCH')
 require(seen==set(jr['groups']) and count==m['count'],'MISSING_MEMBERSHIP')
 for bytf in frames.values():
  for bars in bytf.values():
   bars.sort(key=lambda b:b['time']);require(len({b['time'] for b in bars})==len(bars),'AMBIGUOUS_CANDLE_VARIANT')
 state=m['template'];require(state['candles']['markets'] is None,'TEMPLATE_INVALID');state['candles']['markets']=frames
 # Original state was Node JSON.stringify; use same numeric/object serialization.
 p=subprocess.run(['node','-e',"const fs=require('fs');process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(0,'utf8'))));"],input=json.dumps(state,separators=(',',':'),ensure_ascii=False).encode(),capture_output=True,check=True)
 reconstructed=p.stdout;require(len(reconstructed)==m['rawBytes'] and sha(reconstructed)==m['rawSha256'],'RAW_STATE_BYTES_MISMATCH')
 require(j.digest(db)==before,'DB_CHANGED_DURING_RESTORE')
 with P(out).open('xb') as f:f.write(reconstructed)
 return {'runId':jr['runId'],'count':count,'rawBytes':len(reconstructed),'rawSha256':sha(reconstructed),'exactOriginalBytes':True,'providerVerified':False,'databaseUnchanged':True}
if __name__=='__main__':
 if sys.argv[1]=='split':r=split(*sys.argv[2:])
 elif sys.argv[1]=='restore':r=restore(*sys.argv[2:])
 else:raise ValueError('COMMAND')
 print(json.dumps(r,separators=(',',':')))
