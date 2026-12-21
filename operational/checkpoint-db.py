"""Stage a verified history import as a new immutable SQLite checkpoint.
The original DB remains read-only. No overwrite, no public upload.
"""
import argparse, importlib.util, json, os, pathlib, sqlite3, tempfile
P=pathlib.Path
spec=importlib.util.spec_from_file_location('legacy_import',P(__file__).with_name('import-history-r7.py'))
legacy=importlib.util.module_from_spec(spec);spec.loader.exec_module(legacy)
def check(ok,code):
    if not ok: raise ValueError(code)
def checkpoint(original,state,report,out):
    original,state,report,out=map(P,(original,state,report,out))
    check(original.resolve()!=out.resolve() and not out.exists(),'OUTPUT_EXISTS')
    origin_sha=legacy.digest(original)
    s,rc=legacy.load_state(state,report)
    with sqlite3.connect(original.resolve().as_uri()+'?mode=ro&immutable=1',uri=True) as c:
        check(c.execute('pragma integrity_check').fetchone()==('ok',),'BASE_DB_CORRUPT')
        prior=c.execute('select run_id,as_of,sha256 from live_runs order by as_of desc limit 1').fetchone()
        known=c.execute('select as_of,sha256 from live_runs where run_id=?',(s['runId'],)).fetchone()
        if known: check(known==(s['asOf'],rc['sha256']),'RUN_ID_CONFLICT')
        elif prior:
            check(s['asOf']>prior[1],'OUT_OF_ORDER_SNAPSHOT')
            for k,first,record in c.execute('select gap_key,first_seen,record_json from live_gap_archive where active=1'):
                v=s['operations']['queue'].get(k)
                if v is not None:
                    old=json.loads(record)
                    check(v['firstSeen']==old['firstSeen'] and v['attempts']>=old['attempts'],'GAP_HISTORY_REGRESSION')
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.checkpoint-',dir=out.parent) as td:
        staged=P(td)/'state.sqlite'
        result=legacy.merge(original,state,report,staged)
        with sqlite3.connect(staged.resolve().as_uri()+'?mode=ro&immutable=1',uri=True) as c:
            check(c.execute('pragma integrity_check').fetchone()==('ok',),'CHECKPOINT_DB_CORRUPT')
            check(c.execute('select as_of,sha256 from live_runs where run_id=?',(s['runId'],)).fetchone()==(s['asOf'],rc['sha256']),'READBACK_RUN_MISSING')
            counts={'commonCandles':c.execute('select count(*) from common_candles').fetchone()[0],'liveTradePages':c.execute('select count(*) from live_trade_pages').fetchone()[0],'allGaps':c.execute('select count(*) from live_gap_archive').fetchone()[0]}
        check(legacy.digest(original)==origin_sha,'ORIGINAL_CHANGED')
        # Same filesystem hard-link creates an immutable name only after the stage is complete; never replaces an existing path.
        os.link(staged,out)
    return {**result,'originUnchanged':True,'stateSha256':rc['sha256'],'checkpointSha256':legacy.digest(out),'checkpointBytes':out.stat().st_size,**counts}
if __name__=='__main__':
    p=argparse.ArgumentParser()
    for x in ('original','state','report','out'):p.add_argument(x)
    a=p.parse_args();print(json.dumps(checkpoint(a.original,a.state,a.report,a.out),ensure_ascii=False))
