"""Private candidate only: lossless per-run candle membership, no provider writes.
Stable group = immutable first_run; sorted complete variant key ordinal per group.
Requires exact scanner receipts for every imported run in scope, no historical inference.
"""
import base64,gzip,hashlib,importlib.util,itertools,json,pathlib,sqlite3,struct,sys
P=pathlib.Path
spec=importlib.util.spec_from_file_location('v',P(__file__).with_name('verify-delivered-state.py'))
v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
KEY='market,unit,start_ms,end_ms,open,high,low,close,volume,turnover'
ORDER='first_run,'+KEY
def require(ok,msg):
    if not ok: raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def digest(p):
    with P(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ro(p):return sqlite3.connect(P(p).resolve().as_uri()+'?mode=ro',uri=True)
def byteskey(row):
    k=row[0].encode()
    return len(k).to_bytes(4,'big')+k+struct.pack('>qqq6d',*row[1:10])
def encode(x):return json.dumps(x,separators=(',',':'),sort_keys=True).encode()
def receipts(c):
    return c.execute('select a.run_id,a.as_of,a.sha256,b.report_sha256 from live_runs a join scanner_link_receipts b on a.run_id=b.run_id and a.as_of=b.as_of and a.sha256=b.state_sha256 order by a.as_of').fetchall()
def record(db,directory,out):
    before=digest(db);p=P(directory);raw=(p/'latest.json').read_bytes();r=json.loads(raw);s=v.read_state(r,p)
    run,slot,hs,rh=r['runId'],r['asOf'],r['stateReceipt']['sha256'],sha(raw)
    keys=set();n=0;units={'15m':15,'30m':30,'1h':60,'4h':240}
    for market,frames in s['candles']['markets'].items():
        for tf,bars in frames.items():
            for b in bars:
                k=(market,units[tf],b['time'],b['end'],*(b[x] for x in ('open','high','low','close','volume','turnover')))
                require(k not in keys,'DUPLICATE_INPUT_VARIANT');keys.add(k);n+=1
    result={'schema':'dark-private-variant-membership-v1','runId':run,'slot':slot,'stateSha256':hs,'reportSha256':rh,'observed':n,'groups':{}}
    with ro(db) as c:
        rs=receipts(c);require(rs and rs[-1]==(run,slot,hs,rh),'CURRENT_RECEIPT_REQUIRED')
        require(c.execute('select count(*) from live_runs').fetchone()[0]==len(rs),'RECEIPT_COVERAGE')
        for group,rows in itertools.groupby(c.execute('select '+KEY+',first_run from live_candle_variants order by '+ORDER),lambda x:x[10]):
            require(group in {x[0] for x in rs},'UNATTESTED_ROSTER_GROUP')
            bits=bytearray();h=hashlib.sha256();count=selected=0
            for row in rows:
                h.update(byteskey(row));index=count;count+=1
                if index%8==0:bits.append(0)
                k=row[:10]
                if k in keys:
                    bits[index//8]|=1<<(index%8);keys.remove(k);selected+=1
            result['groups'][group]={'count':count,'rosterSha256':h.hexdigest(),'observed':selected,'bitmap':base64.b64encode(bits).decode()}
    require(not keys and sum(x['observed'] for x in result['groups'].values())==n,'MISSING_VARIANT_MEMBERSHIP')
    require(digest(db)==before,'DB_CHANGED_DURING_JOURNAL')
    blob=gzip.compress(encode(result),compresslevel=6,mtime=0)
    with P(out).open('xb') as f:f.write(blob)
    return {'runId':run,'slot':slot,'recordSha256':sha(blob),'recordBytes':len(blob),'observed':n,'groups':len(result['groups']),'stateSha256':hs,'reportSha256':rh}
def load_record(path,expected):
    b=P(path).read_bytes();require(sha(b)==expected,'JOURNAL_SHA')
    with gzip.GzipFile(fileobj=__import__('io').BytesIO(b)) as f:raw=f.read(32*1024*1024+1)
    require(len(raw)<=32*1024*1024,'JOURNAL_RAW_CAP')
    r=json.loads(raw);require(r['schema']=='dark-private-variant-membership-v1','JOURNAL_SCHEMA')
    for g in r['groups'].values():
        bits=base64.b64decode(g['bitmap'],validate=True);n=g['count']
        require(type(n)==int and n>0 and len(bits)==(n+7)//8 and (n%8==0 or bits[-1]>>(n%8)==0),'JOURNAL_BITMAP')
        require(sum(x.bit_count() for x in bits)==g['observed'],'JOURNAL_BIT_COUNT');g['bits']=bits
    require(sum(x['observed'] for x in r['groups'].values())==r['observed'],'JOURNAL_COUNT')
    return r
def compare(db,legacy,pairs):
    before=(digest(db),digest(legacy))
    records=sorted((load_record(p,h) for p,h in pairs),key=lambda x:x['slot'])
    computed=[(r['runId'],r['slot'],r['stateSha256'],r['reportSha256']) for r in records];checked=0;observations=0;reobserved=0
    with ro(db) as c,ro(legacy) as l:
        require(receipts(c)==computed and len(computed)==c.execute('select count(*) from live_runs').fetchone()[0],'JOURNAL_RUN_COVERAGE')
        require(l.execute('select run_id,as_of,sha256 from live_runs order by as_of').fetchall()==[x[:3] for x in computed],'LEGACY_RUN_COVERAGE')
        groups_seen=set()
        original=iter(l.execute('select '+KEY+',first_run,last_run,observations from live_candle_variants order by '+ORDER))
        for group,rows in itertools.groupby(c.execute('select '+KEY+',first_run from live_candle_variants order by '+ORDER),lambda x:x[10]):
            groups_seen.add(group);first_slot=next((x[1] for x in computed if x[0]==group),None)
            require(first_slot is not None,'UNKNOWN_FIRST_RUN')
            available=[(r,r['groups'][group]) for r in records if group in r['groups']]
            require([r['slot'] for r,g in available]==[r['slot'] for r in records if r['slot']>=first_slot],'JOURNAL_GROUP_COVERAGE')
            h=hashlib.sha256();count=0
            for row in rows:
                h.update(byteskey(row));i=count;count+=1
                memberships=[r['runId'] for r,g in available if i<g['count'] and (g['bits'][i//8]>>(i%8))&1]
                require(memberships and memberships[0]==group,'JOURNAL_FIRST_RUN')
                expect=(*row,memberships[-1],len(memberships))
                require(next(original,None)==expect,'LEGACY_METADATA_MISMATCH')
                checked+=1;observations+=len(memberships);reobserved+=len(memberships)>1
            require(all(g['count']==count and g['rosterSha256']==h.hexdigest() for r,g in available),'ROSTER_HASH_MISMATCH')
        require(next(original,None) is None and all(set(r['groups'])<=groups_seen for r in records),'LEGACY_VARIANT_COUNT')
    require((digest(db),digest(legacy))==before,'COMPARE_CHANGED_DB')
    return {'journalRecords':len(records),'variantsCompared':checked,'observationsReconstructed':observations,'reobservedVariants':reobserved,'legacyMetadataEquivalentForExactInputs':True,'rawVariantKeysEquivalent':True,'historicalMissingMembershipReconstructed':False,'providerVerified':False}
if __name__=='__main__':
    if sys.argv[1]=='record': result=record(*sys.argv[2:])
    elif sys.argv[1]=='compare':
        args=sys.argv[4:];require(len(args)%2==0,'JOURNAL_ARGS');result=compare(sys.argv[2],sys.argv[3],list(zip(args[::2],args[1::2])))
    else:raise ValueError('UNKNOWN_COMMAND')
    print(json.dumps(result,separators=(',',':')))
