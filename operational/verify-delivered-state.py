"""Fail-closed receipt and state verification for the candidate workflow."""
import gzip,hashlib,json,pathlib,re,sys
from continuity_bundle import SCHEMA,STATE_SCHEMA,RAW_LIMIT,unpack
P=pathlib.Path
def check(ok,code):
    if not ok: raise ValueError(code)
def read_state(report,directory):
    r=report['stateReceipt']; directory=P(directory)
    check(r['runId']==report['runId'] and r['asOf']==report['asOf'] and re.fullmatch(r'[0-9]+',r['runId']) and re.fullmatch(r'[a-f0-9]{64}',r['sha256']),'STATE_IDENTITY')
    if r['schema']==STATE_SCHEMA:
        check(r['cacheKey']=='dark-continuity-v1-'+r['sha256'],'BAD_CACHE_KEY')
        p=directory/'state.json.gz'
        check(p.is_file() and not p.is_symlink() and p.stat().st_size==r['bytes']<=18*1024*1024,'BAD_STATE_SIZE')
        check(not (directory/'state.bundle').exists(),'MIXED_STATE_TRANSPORT')
        check(hashlib.sha256(p.read_bytes()).hexdigest()==r['sha256'],'BAD_STATE_SHA')
        with gzip.open(p,'rb') as f: raw=f.read(RAW_LIMIT+1)
        check(len(raw)<=RAW_LIMIT,'STATE_RAW_LIMIT')
    elif r['schema']==SCHEMA:
        check(r['cacheKey']=='dark-continuity-v2-'+r['sha256'] and not (directory/'state.json.gz').exists(),'MIXED_OR_BAD_BUNDLE_TRANSPORT')
        raw=unpack(directory/'state.bundle',r)
    else: raise ValueError('UNKNOWN_STATE_SCHEMA')
    d=json.loads(raw)
    check(d['runId']==r['runId'] and d['asOf']==r['asOf'] and d['schema']==STATE_SCHEMA,'STATE_IDENTITY')
    if 'p1' in report: check(d['tracking']['p1']['asOf']==r['asOf'],'P1_STATE_MISMATCH')
    if 'adaptive' in report: check(d['tracking']['p1']['adaptive']['asOf']==r['asOf'],'ADAPTIVE_STATE_MISMATCH')
    return d
if __name__=='__main__':
    report=json.loads(P(sys.argv[1]).read_text());read_state(report,sys.argv[2]);print('DARK_TRANSPORT_VERIFIED',report['runId'],report['stateReceipt']['schema'])
