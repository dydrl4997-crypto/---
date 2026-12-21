"""Candidate scanner -> persisted snapshot -> exact report receipt. No network/publish.
Only a separate active SQLite store is supported. Historical replay is explicitly
labelled and never eligible for publication. A receipt proves DB membership and
report identity, not market accuracy or strategy profitability.
"""
import argparse, hashlib, importlib.util, json, pathlib, re, sqlite3, sys, tempfile, time
P = pathlib.Path

def load(name, path):
    spec = importlib.util.spec_from_file_location(name, P(__file__).with_name(path))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m

append = load('append_live', 'append-live-db.py')
transport = load('verify_transport', 'verify-delivered-state.py')

def check(ok, code):
    if not ok: raise ValueError(code)

def validate_report(r, expected_run, expected_commit, now, historical):
    check(r['schema']=='dark-live-operational-v1' and r['mode']=='LIVE_FULL_RESEARCH' and r['source']=='BITHUMB_PUBLIC_REST', 'BAD_REPORT_SCHEMA')
    check(r['runId']==expected_run and r['commit']==expected_commit and re.fullmatch(r'[0-9]+',expected_run) and re.fullmatch(r'[a-f0-9]{40}',expected_commit), 'REPORT_PROVENANCE')
    check(r['fullMarketAnalysis'] is True and all(r[k] is False for k in ('ordersEnabled','alertsEnabled','entryAllowed','scanner_ready')), 'UNSAFE_REPORT')
    slot, finished = r['asOf'], r['finishedAt']
    check(type(slot)==int and type(finished)==int and slot%900000==0 and slot<=finished<slot+900000 and finished<=now, 'BAD_REPORT_TIME')
    check(historical or now<slot+900000, 'EXPIRED_REPORT')
    rows=r['rows']; n=r['detailScope']
    check(type(n)==int and 0<n<=2000 and n==len(rows)==r['tickerUniverse']==r['tickerCoverage']==r['primaryCompleted'], 'BAD_REPORT_SCOPE')
    check(all(type(r[k])==int and r[k]>=0 for k in ('valid','partial','invalid')) and r['valid']+r['partial']+r['invalid']==n and r['sourceStatus'] in ('OK','PARTIAL'), 'BAD_QUALITY_COUNTS')
    check(len({x['symbol'] for x in rows})==n and all(re.fullmatch(r'KRW-[A-Z0-9]+',x['symbol']) and isinstance(x['name'],str) and len(x['name'])<=80 and len(x['branches'])==3 and {b['kind'] for b in x['branches']}=={'PULLBACK','REBOUND','MOMENTUM'} and all(b['entryAllowed'] is False and b['mode']=='RESEARCH_ONLY' and b['grade'] in (None,'A','BPLUS','B','C') for b in x['branches']) for x in rows), 'BAD_REPORT_ROWS')
    for key in ('p1','adaptive'):
        if key in r:
            item=r[key]
            check(item['asOf']==slot and item['scope']==n and all(item[k] is False for k in ('ordersEnabled','alertsEnabled','entryOverride','gradeOverride')), 'UNSAFE_RESEARCH_OVERLAY')
    if 'p1' in r:
        check(all(b.get('research',{}).get('currentGrade') in (None,b['grade']) for x in rows for b in x['branches']), 'GRADE_OVERRIDE')
    if 'adaptive' in r:
        check(r['adaptive']['performanceVerified'] is False and r['adaptive']['positionInputStatus']=='NO_POSITION_INPUT' and all(x['adaptive']['positionAction']=='NO_POSITION_INPUT' for x in rows), 'UNSAFE_POSITION_OVERLAY')

def connect(active):
    check(active.is_file() and not active.is_symlink(), 'ACTIVE_DB_MISSING')
    c=sqlite3.connect(active,timeout=20)
    try:
        check(c.execute('select schema from dark_active_store').fetchone()==(append.MARKER,), 'NOT_ACTIVE_DB'); return c
    except BaseException: c.close(); raise

def existing_receipt(c,run):
    if c.execute("select 1 from sqlite_master where type='table' and name='scanner_link_receipts'").fetchone():
        return c.execute('select report_sha256 from scanner_link_receipts where run_id=?',(run,)).fetchone()
    return None

def readback(c,s,r):
    run,slot,sha=r['runId'],r['asOf'],r['stateReceipt']['sha256']
    check(c.execute('select run_id,as_of,sha256 from live_runs order by as_of desc limit 1').fetchone()==(run,slot,sha), 'DB_RUN_NOT_CURRENT')
    units={'15m':15,'30m':30,'1h':60,'4h':240}; bars=0
    for market,frames in s['candles']['markets'].items():
        for tf,rows in frames.items():
            for b in rows:
                key=(market,units[tf],b['time'],b['end'],*(b[k] for k in ('open','high','low','close','volume','turnover')))
                check(c.execute('select 1 from live_candle_variants where market=? and unit=? and start_ms=? and end_ms=? and open=? and high=? and low=? and close=? and volume=? and turnover=?',key).fetchone()==(1,), 'DB_CANDLE_MISSING'); bars+=1
    for p in s['rawSamples']:
        check(c.execute('select raw_json from live_trade_pages where market=? and sha256=?',(p['market'],p['sha256'])).fetchone()==(p['raw'],), 'DB_TRADE_MISSING')
    q={key:json.loads(raw) for key,raw in c.execute('select gap_key,record_json from live_gap_archive where active=1')}
    check(q==s['operations']['queue'],'DB_QUEUE_MISMATCH')
    return {'candleVariantsChecked':bars,'tradePagesChecked':len(s['rawSamples']),'activeGapsChecked':len(q)}

def link(active, directory, expected_run, expected_commit, historical=False, clock=None):
    check(not sys.flags.optimize, 'PYTHON_ASSERTIONS_REQUIRED')
    active,directory=map(P,(active,directory));clock=clock or (lambda:int(time.time()*1000))
    report=directory/'latest.json';check(report.is_file() and not report.is_symlink() and report.stat().st_size<=1500000,'BAD_REPORT_FILE')
    raw=report.read_bytes();r=json.loads(raw);rh=hashlib.sha256(raw).hexdigest()
    validate_report(r,expected_run,expected_commit,clock(),historical)
    s=transport.read_state(r,directory)
    check(s['tracking'].get('asOf',r['asOf'])==r['asOf'],'TRACKING_SLOT_MISMATCH')
    c=connect(active)
    try:
        old=existing_receipt(c,expected_run)
        check(old is None or old==(rh,),'LINK_REPORT_CONFLICT')
        prior=c.execute('select as_of from live_runs order by as_of desc limit 1').fetchone()
        check(prior is None or prior[0]<=r['asOf'],'DB_NEWER_THAN_REPORT')
    finally:c.close()
    path=directory/('state.json.gz' if r['stateReceipt']['schema']=='dark-continuity-v1' else 'state.bundle')
    # Pin the exact bytes passed to append. No overwrite of original database.
    with tempfile.TemporaryDirectory(prefix='dark-link-') as td:
        pinned=P(td)/'latest.json';pinned.write_bytes(raw)
        result=append.append(active,path,pinned)
    c=connect(active)
    try:
        c.execute('BEGIN IMMEDIATE');counts=readback(c,s,r)
        check(report.read_bytes()==raw,'REPORT_CHANGED_DURING_LINK')
        check(historical or clock()<r['asOf']+900000,'EXPIRED_AFTER_DB_COMMIT')
        c.execute('create table if not exists scanner_link_receipts(run_id text primary key, report_sha256 text not null, state_sha256 text not null, as_of integer not null)')
        old=existing_receipt(c,expected_run);check(old is None or old==(rh,),'LINK_REPORT_CONFLICT')
        c.execute('insert or ignore into scanner_link_receipts values(?,?,?,?)',(expected_run,rh,r['stateReceipt']['sha256'],r['asOf']))
        c.commit()
    except BaseException:c.rollback();raise
    finally:c.close()
    return {'schema':'dark-scanner-db-link-v1','mode':'HISTORICAL_REPLAY' if historical else 'LOCAL_DB_LINK','runId':expected_run,'asOf':r['asOf'],'reportSha256':rh,'stateSha256':r['stateReceipt']['sha256'],'marketScope':r['detailScope'],'dbStatus':result['status'],**counts,'remoteDurabilityVerified':False,'publicationAuthorized':False}

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('active_db');p.add_argument('delivery_directory');p.add_argument('--expected-run',required=True);p.add_argument('--expected-commit',required=True);p.add_argument('--historical-replay',action='store_true');a=p.parse_args()
    print(json.dumps(link(a.active_db,a.delivery_directory,a.expected_run,a.expected_commit,a.historical_replay),separators=(',',':')))
