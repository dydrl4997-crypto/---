"""V108 candidate: keep public JSON byte-identical; charge standalone Git loose objects.
Local conservative accounting, NOT GitHub's remote pack/billing metric.
Do not invoke production charge without reviewed workflow/policy migration.
"""
import argparse, gzip, hashlib, json, pathlib, re, subprocess, tempfile, zlib
BATCH=500_000
DAY=18_000_000
RAW_GUARD=1_200_000
PAGE_MAX=240_000
META_ALLOWANCE=8192
ACCOUNTING='GIT_LOOSE_ZLIB_V1'
def require(condition,reason):
    if not condition: raise ValueError(reason)
def decode(b): return json.loads(b)
def snapshot(root):
    root=pathlib.Path(root)
    require(root.is_dir() and not root.is_symlink(),'SNAPSHOT_ROOT')
    paths=[p for p in root.rglob('*') if p.is_file() or p.is_symlink()]
    require(all(p.is_file() and not p.is_symlink() for p in paths),'UNEXPECTED_SYMLINK')
    require(sum(p.stat().st_size for p in paths)<=RAW_GUARD,'TRACK_RAW_SAFETY_CAP')
    files={p.relative_to(root).as_posix():p.read_bytes() for p in paths}
    validate(files)
    return files
def validate(files):
    require(set(('index.json','session.json','state.json'))<=files.keys(),'MISSING_METADATA')
    d,s,t=(decode(files[k]) for k in ('index.json','session.json','state.json'))
    require(d['schema']=='dark-v108-daily-index-v1' and d['fullMarketCoverage'] is False,'FOCUS_ONLY')
    require(type(d['scope']) is int and 1<=d['scope']<=60,'SCOPE')
    require(d['asOf']==s['asOf']==t['asOf'] and d['baselineAsOf']==s['baselineAsOf']<d['asOf'],'METADATA_CUTOFF')
    require(not any(d[k] for k in ('ordersEnabled','alertsEnabled','entryAllowed','legacyScannerUsed')),'SAFETY_FLAGS')
    require(isinstance(d['runId'],(str,int)) and isinstance(d['day'],str),'IDENTIFIERS')
    expected={'index.json','session.json','state.json'}
    symbols=set()
    require(len(d['pages'])==(d['scope']+19)//20,'PAGE_COUNT')
    for i,m in enumerate(d['pages'],1):
        name=f'{i:03}.json'; key='pages/'+name
        require(m['file']==name and key in files,'PAGE_PATH')
        expected.add(key)
        p=files[key]
        require(len(p)==m['bytes']<=PAGE_MAX and hashlib.sha256(p).hexdigest()==m['sha256'],'PAGE_HASH_OR_SIZE')
        v=decode(p)
        require(v['asOf']==d['asOf'] and v['runId']==d['runId'] and len(v['rows'])==m['count'],'PAGE_IDENTITY')
        for row in v['rows']:
            sym=row['symbol']; require(sym not in symbols,'DUPLICATE_SYMBOL');symbols.add(sym)
    require(len(symbols)==d['scope'] and expected==set(files),'FILE_OR_MARKET_COVERAGE')
    require(sum(map(len,files.values()))<=RAW_GUARD,'TRACK_RAW_SAFETY_CAP')
    return d
def measure(files):
    """Write actual loose Git objects in isolated disposable repo. Read/decompress and compare every byte.
    Charge all object bytes, even duplicates, plus a fixed metadata allowance; no feed modified.
    """
    raw=sum(map(len,files.values()))
    require(raw<=RAW_GUARD,'TRACK_RAW_SAFETY_CAP')
    objects=0; per_file={}; gzip_bytes=state_gzip=0
    with tempfile.TemporaryDirectory(prefix='dark-loose-') as temp:
        subprocess.run(['git','init','--bare','--object-format=sha1','--quiet',temp],check=True)
        for name,b in sorted(files.items()):
            ident=subprocess.check_output(['git','-c','core.looseCompression=1','--git-dir='+temp,'hash-object','-w','--stdin'],input=b).decode().strip()
            p=pathlib.Path(temp,'objects',ident[:2],ident[2:])
            payload=p.read_bytes()
            header=b'blob '+str(len(b)).encode()+b'\0'
            require(zlib.decompress(payload)==header+b and hashlib.sha1(header+b).hexdigest()==ident,'GIT_ROUNDTRIP')
            gz=gzip.compress(b,compresslevel=6,mtime=0)
            require(gzip.decompress(gz)==b,'GZIP_ROUNDTRIP')
            objects+=len(payload);gzip_bytes+=len(gz)
            if name=='state.json':state_gzip=len(gz)
            per_file[name]={'raw':len(b),'loose':len(payload),'gzip':len(gz),'sha256':hashlib.sha256(b).hexdigest()}
    charged=objects+META_ALLOWANCE+256*len(files)
    return {'rawBytes':raw,'looseBlobBytes':objects,'metadataAllowance':charged-objects,'chargedBytes':charged,'gzipFileBytes':gzip_bytes,'stateOnlyGzipBytes':raw-len(files.get('state.json',b''))+state_gzip,'files':per_file,'roundTrip':True}
def charge(d,m,b):
    n=m['chargedBytes'];raw=m['rawBytes']
    require(type(n) is int and 0<n<=BATCH,'TRACK_BATCH_BYTE_CAP_COMPRESSED')
    require(type(raw) is int and 0<raw<=RAW_GUARD,'TRACK_RAW_SAFETY_CAP')
    require(isinstance(b,dict),'INVALID_BUDGET')
    same=b.get('day')==d['day']
    if same:
        old=b.get('trackBytes')
        require(type(old) is int and 0<=old<=DAY,'INVALID_BUDGET')
        require(str(b.get('lastRun'))!=str(d['runId']),'DUPLICATE_RUN')
        mode=b.get('accounting')
        require(mode in (None,ACCOUNTING),'UNKNOWN_ACCOUNTING')
        oldraw=b.get('rawTrackBytes',old)
        carried=b.get('carriedLegacyRawBytes',old if mode is None else 0)
        require(type(oldraw) is int and oldraw>=0 and type(carried) is int and 0<=carried<=old,'INVALID_BUDGET')
    else: old=oldraw=carried=0
    require(old+n<=DAY,'DAILY_TRACK_STORAGE_BUDGET')
    return {'day':d['day'],'trackBytes':old+n,'rawTrackBytes':oldraw+raw,'carriedLegacyRawBytes':carried,'lastRun':d['runId'],'accounting':ACCOUNTING}
def main():
    p=argparse.ArgumentParser();p.add_argument('root');p.add_argument('--budget');a=p.parse_args()
    f=snapshot(a.root);d=validate(f);m=measure(f)
    require(m['chargedBytes']<=BATCH,'TRACK_BATCH_BYTE_CAP_COMPRESSED')
    if a.budget:
        dst=pathlib.Path(a.budget); b=decode(dst.read_bytes()) if dst.exists() else {}
        n=charge(d,m,b);tmp=dst.with_name(dst.name+'.tmp')
        with tmp.open('x') as out:json.dump(n,out,separators=(',',':'))
        tmp.replace(dst)
        print('DARK_TRACK_BUDGET',n['trackBytes'],'/',DAY)
    print('DARK_STORAGE_MEASURE '+json.dumps({k:v for k,v in m.items() if k!='files'},separators=(',',':')))
if __name__=='__main__':main()
