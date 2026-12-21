"""Monotonic status-only candidate publishing; caller supplies branch CAS.
No latest report writes, market data, credentials, deployment or network I/O.
"""
import argparse,json,os,pathlib,re,tempfile,importlib.util
P=pathlib.Path
spec=importlib.util.spec_from_file_location('status',P(__file__).with_name('build-attempt-status.py'));mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
def validated(a):
    expected=mod.build(a['runId'],a['slot'],a['observedAt'],a['code'],a['stage'])
    if a!=expected: raise ValueError('INVALID_ATTEMPT_DOCUMENT')
    return a
def publish(source,report_path,target,expected_run):
    source,report_path,target=map(P,(source,report_path,target))
    if target.resolve()==report_path.resolve() or source.stat().st_size>4096:raise ValueError('INVALID_STATUS_TARGET')
    a=validated(json.loads(source.read_text()))
    if a['runId']!=str(expected_run):raise ValueError('ATTEMPT_RUN_MISMATCH')
    if report_path.exists():
        r=json.loads(report_path.read_text())
        if r['asOf']>a['slot'] or str(r['runId'])==a['runId'] or r['finishedAt']>=a['observedAt']:return 'STALE_OR_ALREADY_PUBLISHED'
    if target.exists():
        old=validated(json.loads(target.read_text()))
        if (a['slot'],a['observedAt'],int(a['runId']))<=(old['slot'],old['observedAt'],int(old['runId'])):return 'STALE_ATTEMPT'
    target.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w',dir=target.parent,delete=False) as f:
        tmp=P(f.name);json.dump(a,f,separators=(',',':'));f.flush();os.fsync(f.fileno())
    try:os.replace(tmp,target)
    finally:tmp.unlink(missing_ok=True)
    return 'STATUS_UPDATED'
if __name__=='__main__':
    p=argparse.ArgumentParser()
    for x in ('source','report','target','expected_run'):p.add_argument(x)
    a=p.parse_args();print(publish(a.source,a.report,a.target,a.expected_run))
