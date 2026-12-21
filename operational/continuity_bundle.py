"""Experimental immutable chunk transport for continuity JSON.
The 36 MiB aggregate cap is a TEST budget, not approved for production.
No new market data, network/storage calls, truncation or state mutation.
"""
import gzip, hashlib, io, json, os, pathlib, re, shutil, tempfile
P=pathlib.Path
SCHEMA='dark-continuity-bundle-v2'
STATE_SCHEMA='dark-continuity-v1'
RAW_LIMIT=150*1024*1024
PART_RAW=8*1024*1024
PART_ZIP=18*1024*1024
TOTAL_ZIP=36*1024*1024
MANIFEST_LIMIT=128*1024
def sha(b): return hashlib.sha256(b).hexdigest()
def check(ok,code):
    if not ok: raise ValueError(code)
def validate_raw(raw):
    check(len(raw)<=RAW_LIMIT,'STATE_RAW_LIMIT')
    s=json.loads(raw)
    check(isinstance(s,dict) and s.get('schema')==STATE_SCHEMA and re.fullmatch(r'[0-9]+',str(s.get('runId',''))) and type(s.get('asOf')) is int and s['asOf']%900000==0,'STATE_SCHEMA')
    check(all(isinstance(s.get(k),dict) for k in ('candles','operations','tradePages')) and all(isinstance(s.get(k),list) for k in ('rawSamples','quarantined')),'STATE_SCHEMA')
    return s
def pack(raw, target):
    state=validate_raw(raw); target=P(target); target.parent.mkdir(parents=True,exist_ok=True)
    check(not target.exists(),'BUNDLE_EXISTS')
    tmp=P(tempfile.mkdtemp(prefix='.bundle-',dir=target.parent))
    try:
        chunks=[]; total=0
        for index,offset in enumerate(range(0,len(raw),PART_RAW)):
            part=raw[offset:offset+PART_RAW]; compressed=gzip.compress(part,compresslevel=6,mtime=0)
            total+=len(compressed)
            check(len(compressed)<=PART_ZIP and total<=TOTAL_ZIP,'BUNDLE_TEST_BUDGET_EXCEEDED')
            name=f'part-{index:03d}.gz'; (tmp/name).write_bytes(compressed)
            chunks.append({'index':index,'file':name,'rawBytes':len(part),'bytes':len(compressed),'sha256':sha(compressed),'rawSha256':sha(part)})
        m={'schema':SCHEMA,'stateSchema':STATE_SCHEMA,'runId':state['runId'],'asOf':state['asOf'],'rawBytes':len(raw),'bytes':total,'rawSha256':sha(raw),'chunks':chunks}
        b=json.dumps(m,separators=(',',':'),sort_keys=True).encode()
        check(len(b)<=MANIFEST_LIMIT,'MANIFEST_LIMIT'); (tmp/'manifest.json').write_bytes(b)
        receipt={'schema':SCHEMA,'stateSchema':STATE_SCHEMA,'runId':state['runId'],'asOf':state['asOf'],'bytes':total,'sha256':sha(b),'rawSha256':sha(raw)}
        check(unpack(tmp,receipt)==raw,'BUNDLE_READBACK')
        check(not target.exists(),'BUNDLE_EXISTS')
        os.rename(tmp,target); return receipt
    finally:
        if tmp.exists(): shutil.rmtree(tmp)
def unpack(directory,receipt):
    directory=P(directory); f=directory/'manifest.json'; check(f.is_file() and not f.is_symlink() and f.stat().st_size<=MANIFEST_LIMIT,'MANIFEST_SIZE')
    b=f.read_bytes(); check(receipt.get('schema')==SCHEMA and sha(b)==receipt.get('sha256'),'MANIFEST_SHA')
    m=json.loads(b)
    check(all(m.get(k)==receipt.get(k) for k in ('schema','stateSchema','runId','asOf','bytes','rawSha256')) and m['stateSchema']==STATE_SCHEMA,'RECEIPT_MISMATCH')
    check(type(m['rawBytes']) is int and 0<m['rawBytes']<=RAW_LIMIT and type(m['bytes']) is int and 0<m['bytes']<=TOTAL_ZIP,'BUNDLE_BOUNDS')
    chunks=m['chunks']; check(isinstance(chunks,list) and len(chunks)==(m['rawBytes']+PART_RAW-1)//PART_RAW,'PART_COUNT')
    check(set(p.name for p in directory.iterdir())=={'manifest.json',*(f'part-{i:03d}.gz' for i in range(len(chunks)))},'PART_SET')
    raw=bytearray(); compressed_total=0
    for i,c in enumerate(chunks):
        name=f'part-{i:03d}.gz'; check(c['index']==i and c['file']==name,'PART_ORDER')
        p=directory/name
        check(p.is_file() and not p.is_symlink() and 0<p.stat().st_size==c['bytes']<=PART_ZIP,'PART_SIZE')
        compressed_total+=c['bytes']; check(compressed_total<=TOTAL_ZIP,'BUNDLE_BOUNDS')
        z=p.read_bytes(); check(sha(z)==c['sha256'],'PART_SHA')
        expected=min(PART_RAW,m['rawBytes']-i*PART_RAW); check(c['rawBytes']==expected,'PART_RAW_LENGTH')
        with gzip.GzipFile(fileobj=io.BytesIO(z)) as f: part=f.read(expected+1)
        check(len(part)==expected and sha(part)==c['rawSha256'],'PART_RAW_SHA')
        raw.extend(part)
    result=bytes(raw)
    check(compressed_total==m['bytes'] and len(result)==m['rawBytes'] and sha(result)==m['rawSha256'],'BUNDLE_TOTAL')
    s=validate_raw(result); check(s['runId']==m['runId'] and s['asOf']==m['asOf'],'STATE_IDENTITY')
    return result

if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser()
    sub=p.add_subparsers(dest='command',required=True)
    a=sub.add_parser('pack');a.add_argument('raw',type=P);a.add_argument('bundle',type=P)
    a=sub.add_parser('unpack');a.add_argument('bundle',type=P);a.add_argument('receipt',type=P);a.add_argument('raw',type=P)
    a=p.parse_args()
    if a.command=='pack':
        check(a.raw.stat().st_size<=RAW_LIMIT,'STATE_RAW_LIMIT')
        print(json.dumps(pack(a.raw.read_bytes(),a.bundle),separators=(',',':')))
    else:
        rc=json.loads(a.receipt.read_text())
        raw=unpack(a.bundle,rc)
        with a.raw.open('xb') as f:f.write(raw)
