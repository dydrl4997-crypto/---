"""Experimental incremental SQLite archive on a persistent filesystem.
Never point at the immutable historical original. No remote adapter or scheduler.
Initial database clone once; transactionally add each verified snapshot.
"""
import argparse,hashlib,importlib.util,json,math,os,pathlib,re,shutil,sqlite3,tempfile
P=pathlib.Path
spec=importlib.util.spec_from_file_location('legacy',P(__file__).with_name('import-history-r7.py'));legacy=importlib.util.module_from_spec(spec);spec.loader.exec_module(legacy)
MARKER='dark-active-research-v1'
def check(ok,code):
    if not ok:raise ValueError(code)
def init(original,active,expected_sha):
    original,active=map(P,(original,active))
    check(original.resolve()!=active.resolve() and not active.exists(),'ACTIVE_TARGET_EXISTS')
    check(legacy.digest(original)==expected_sha,'ORIGINAL_SHA_MISMATCH')
    active.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.active-init-',dir=active.parent) as td:
        p=P(td)/'active.sqlite';shutil.copyfile(original,p)
        c=sqlite3.connect(p)
        try:
            check(c.execute('pragma integrity_check').fetchone()==('ok',),'BASE_CORRUPT')
            c.executescript(legacy.SCHEMA)
            c.execute('create table dark_active_store(schema text primary key, source_sha256 text not null)')
            c.execute('insert into dark_active_store values(?,?)',(MARKER,expected_sha))
            c.execute('create table incremental_run_summary(run_id text primary key, state_sha256 text not null, new_variants integer not null, reused_variants integer not null, new_trade_pages integer not null, active_gap_keys integer not null, observation_mode text not null)')
            c.commit()
        finally:c.close()
        check(legacy.digest(original)==expected_sha,'ORIGINAL_CHANGED')
        os.link(p,active)
def append(active,state,report):
    active,state,report=map(P,(active,state,report))
    check(active.is_file(),'ACTIVE_DB_MISSING')
    s,rc=legacy.load_state(state,report);run=s['runId'];asof=s['asOf']
    c=sqlite3.connect(active,timeout=20)
    try:
        check(c.execute('select schema from dark_active_store').fetchone()==(MARKER,),'NOT_ACTIVE_DB')
        c.execute('BEGIN IMMEDIATE')
        known=c.execute('select as_of,sha256 from live_runs where run_id=?',(run,)).fetchone()
        if known:
            check(known==(asof,rc['sha256']),'RUN_ID_CONFLICT');c.rollback();return {'status':'ALREADY_IMPORTED','runId':run}
        prior=c.execute('select run_id,as_of from live_runs order by as_of desc limit 1').fetchone()
        if prior:check(asof>prior[1],'OUT_OF_ORDER_SNAPSHOT')
        # A missing queue key is inactive, not proven resolved. If the same
        # key returns, reject lost history instead of silently restarting it.
        for k,first_seen,record in c.execute('select gap_key,first_seen,record_json from live_gap_archive'):
            v=s['operations']['queue'].get(k)
            if v is not None:
                old=json.loads(record)
                check(first_seen==old['firstSeen'],'GAP_ARCHIVE_HISTORY_INCONSISTENT')
                check(v['firstSeen']==first_seen and v['attempts']>=old['attempts'],'GAP_HISTORY_REGRESSION')
        c.execute('insert into live_runs(run_id,as_of,sha256,previous_run) values(?,?,?,?)',(run,asof,rc['sha256'],json.loads(report.read_text()).get('continuity',{}).get('priorRunId')))
        units={'15m':15,'30m':30,'1h':60,'4h':240};inserted=0;reused=0;pages=0
        for market,frames in s['candles']['markets'].items():
            check(re.fullmatch(r'KRW-[A-Z0-9]+',market),'BAD_MARKET')
            for tf,bars in frames.items():
                unit=units[tf];step=unit*60000;prev=-1
                for b in bars:
                    t,end=b['time'],b['end'];check(type(t)==int and type(end)==int and prev<t and (t+9*3600000)%step==0 and end==t+step and end<=asof,'BAD_CANDLE_TIME')
                    vals=tuple(b[k] for k in ('open','high','low','close','volume','turnover'))
                    check(all(type(v) in (int,float) and math.isfinite(v) for v in vals) and 0<vals[2]<=min(vals[0],vals[3])<=max(vals[0],vals[3])<=vals[1] and vals[4]>=0 and vals[5]>=0,'BAD_CANDLE_VALUES')
                    # Existing variant stays immutable: only newly observed variant is inserted.
                    cur=c.execute('insert or ignore into live_candle_variants values(?,?,?,?,?,?,?,?,?,?,?,?,?)',(market,unit,t,end,*vals,run,run,1))
                    if cur.rowcount:inserted+=1
                    else:reused+=1
                    prev=t
        for page in s['rawSamples']:
            raw=page['raw'];check(hashlib.sha256(raw.encode()).hexdigest()==page['sha256'] and re.fullmatch(r'KRW-[A-Z0-9]+',page['market']),'BAD_TRADE_PAGE')
            cur=c.execute('insert or ignore into live_trade_pages values(?,?,?,?,?)',(page['market'],page['sha256'],raw,run,page.get('cursor')))
            pages+=cur.rowcount
            check(c.execute('select raw_json from live_trade_pages where market=? and sha256=?',(page['market'],page['sha256'])).fetchone()[0]==raw,'TRADE_PAGE_CONFLICT')
        active_keys={k for k, in c.execute('select gap_key from live_gap_archive where active=1')}
        next_keys=set(s['operations']['queue'])
        # Only disappearing active keys are set inactive; not marked resolved.
        c.executemany('update live_gap_archive set active=0 where gap_key=?',[(k,) for k in active_keys-next_keys])
        for k,v in s['operations']['queue'].items():
            check(k==f"{v['symbol']}|{v['tf']}|{v['time']}",'BAD_GAP_KEY')
            c.execute('insert into live_gap_archive values(?,?,?,?,?,?) on conflict do update set first_seen=min(first_seen,excluded.first_seen),last_seen=excluded.last_seen,last_run=excluded.last_run,active=1,record_json=excluded.record_json',(k,v['firstSeen'],asof,run,1,json.dumps(v,separators=(',',':'),ensure_ascii=False)))
        check(c.execute('select as_of,sha256 from live_runs where run_id=?',(run,)).fetchone()==(asof,rc['sha256']),'RUN_READBACK')
        check(c.execute('select count(*) from live_gap_archive where active=1').fetchone()[0]==len(next_keys),'QUEUE_READBACK')
        c.execute('insert into incremental_run_summary values(?,?,?,?,?,?,?)',(run,rc['sha256'],inserted,reused,pages,len(next_keys),'DEDUPLICATED_VARIANTS_NO_REOBSERVATION_COUNTERS'))
        c.commit()
        return {'status':'IMPORTED_INCREMENTALLY','runId':run,'newCandleVariants':inserted,'unchangedCandleVariants':reused,'newTradePages':pages,'activeGapKeys':len(next_keys),'scope':'unique variants; observers use live_runs; last_run/observations not incremented for reused candles by design'}
    except BaseException:c.rollback();raise
    finally:c.close()
if __name__=='__main__':
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest='cmd',required=True)
    a=sub.add_parser('init');a.add_argument('original');a.add_argument('active');a.add_argument('sha256')
    a=sub.add_parser('append');a.add_argument('active');a.add_argument('state');a.add_argument('report');a=p.parse_args()
    if a.cmd=='init':init(a.original,a.active,a.sha256);print('ACTIVE_DB_INITIALIZED')
    else:print(json.dumps(append(a.active,a.state,a.report),separators=(',',':')))

