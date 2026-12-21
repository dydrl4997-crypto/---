"""One-time/repeat read-only R7 migration + verified live continuity snapshot.
Never overwrite the original DB; preserve quality/variant conflicts, never synthesize.
Usage: import-history-r7.py ORIGINAL_OR_PREVIOUS.sqlite STATE.json.gz RECEIPT_REPORT.json NEW.sqlite
"""
import argparse, base64, gzip, hashlib, json, math, pathlib, re, sqlite3, shutil, os, sys
P=pathlib.Path
def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def load_state(path,report):
    r=json.loads(report.read_text());rc=r['stateReceipt']
    if rc['schema']=='dark-continuity-v1':
        assert digest(path)==rc['sha256'] and path.stat().st_size==rc['bytes']<=18*1024*1024
        with gzip.open(path,'rb') as f: b=f.read(150*1024*1024+1)
        assert len(b)<=150*1024*1024
    else:
        # Experimental only; no provider or production schedule is activated.
        from continuity_bundle import unpack,SCHEMA
        if rc['schema']!=SCHEMA: raise ValueError('UNKNOWN_STATE_RECEIPT')
        b=unpack(path,rc)
    s=json.loads(b)
    assert s['runId']==rc['runId']==r['runId'] and s['asOf']==rc['asOf']==r['asOf'] and s['schema']=='dark-continuity-v1'
    assert r['source']=='BITHUMB_PUBLIC_REST' and all(r[k] is False for k in ('ordersEnabled','alertsEnabled','entryAllowed','scanner_ready'))
    return s,rc
SCHEMA="""
CREATE TABLE IF NOT EXISTS live_runs(run_id TEXT PRIMARY KEY,as_of INTEGER UNIQUE,sha256 TEXT NOT NULL,previous_run TEXT,imported_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS live_candle_variants(market TEXT,unit INTEGER,start_ms INTEGER,end_ms INTEGER,open REAL,high REAL,low REAL,close REAL,volume REAL,turnover REAL,first_run TEXT,last_run TEXT,observations INTEGER,PRIMARY KEY(market,unit,start_ms,end_ms,open,high,low,close,volume,turnover)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS live_trade_pages(market TEXT,sha256 TEXT,raw_json TEXT,first_run TEXT,cursor TEXT,PRIMARY KEY(market,sha256)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS live_gap_archive(gap_key TEXT PRIMARY KEY,first_seen INTEGER,last_seen INTEGER,last_run TEXT,active INTEGER,record_json TEXT NOT NULL);
CREATE VIEW IF NOT EXISTS common_candle_variants AS
SELECT market,unit,start_ms,end_ms,open,high,low,close,volume,turnover,max(original_direct) original_direct,max(original_snapshot) original_snapshot,max(live_snapshot) live_snapshot
FROM (
SELECT market,unit,start_ms,end_ms,open,high,low,close,volume,turnover,(source_mask&1)!=0 original_direct,(source_mask&~1)!=0 original_snapshot,0 live_snapshot FROM candle_variants
UNION ALL SELECT market,unit,start_ms,end_ms,open,high,low,close,volume,turnover,0,0,1 FROM live_candle_variants
) GROUP BY market,unit,start_ms,end_ms,open,high,low,close,volume,turnover;
CREATE VIEW IF NOT EXISTS common_candle_key_status AS SELECT market,unit,start_ms,count(*) variants FROM common_candle_variants GROUP BY market,unit,start_ms;
CREATE VIEW IF NOT EXISTS common_candles AS SELECT v.*,CASE WHEN original_direct THEN 'DIRECT_HISTORY' WHEN live_snapshot THEN 'LIVE_SCANNER_SNAPSHOT' ELSE 'SCANNER_SNAPSHOT_UNVERIFIED' END quality FROM common_candle_variants v JOIN common_candle_key_status k USING(market,unit,start_ms) WHERE k.variants=1;
CREATE VIEW IF NOT EXISTS common_conflicts AS SELECT v.* FROM common_candle_variants v JOIN common_candle_key_status k USING(market,unit,start_ms) WHERE k.variants>1;
"""
def merge(original,state_file,report_file,out,seed_file=None):
    if out.exists():raise FileExistsError(out)
    original_hash=digest(original);s,rc=load_state(state_file,report_file)
    run=s['runId'];asof=s['asOf'];c=None
    try:
        shutil.copyfile(original,out)
        c=sqlite3.connect(out);assert c.execute('pragma integrity_check').fetchone()==('ok',)
        c.executescript(SCHEMA)
        old=c.execute('select sha256,as_of from live_runs where run_id=?',(run,)).fetchone()
        if old:
            assert old==(rc['sha256'],asof),'RUN_ID_CONFLICT'
            c.close();c=None;assert digest(original)==original_hash
            return {'status':'ALREADY_IMPORTED','runId':run}
        c.execute('BEGIN IMMEDIATE')
        c.execute('insert into live_runs(run_id,as_of,sha256,previous_run) values(?,?,?,?)',(run,asof,rc['sha256'],json.loads(report_file.read_text()).get('continuity',{}).get('priorRunId')))
        units={'15m':15,'30m':30,'1h':60,'4h':240};count=0
        for market,frames in s['candles']['markets'].items():
            assert re.fullmatch(r'KRW-[A-Z0-9]+',market)
            for tf,bars in frames.items():
                unit=units[tf];step=unit*60000;prev=-1;batch=[]
                for b in bars:
                    t,end=b['time'],b['end'];assert type(t)==int and type(end)==int and prev<t and (t+9*3600000)%step==0 and end==t+step and end<=asof
                    vals=tuple(b[k] for k in ('open','high','low','close','volume','turnover'))
                    assert all(type(v) in (int,float) and math.isfinite(v) for v in vals) and 0<vals[2]<=min(vals[0],vals[3])<=max(vals[0],vals[3])<=vals[1] and vals[4]>=0 and vals[5]>=0
                    batch.append((market,unit,t,end,*vals,run,run,1));prev=t
                c.executemany('insert into live_candle_variants values(?,?,?,?,?,?,?,?,?,?,?,?,?) on conflict do update set last_run=excluded.last_run,observations=observations+1',batch);count+=len(batch)
        for page in s['rawSamples']:
            raw=page['raw'];assert hashlib.sha256(raw.encode()).hexdigest()==page['sha256'];assert re.fullmatch(r'KRW-[A-Z0-9]+',page['market'])
            # Same returned page only once; raw text preserves exact int64 and same-ID multiplicity.
            c.execute('insert or ignore into live_trade_pages values(?,?,?,?,?)',(page['market'],page['sha256'],raw,run,page.get('cursor')))
            assert c.execute('select raw_json from live_trade_pages where market=? and sha256=?',(page['market'],page['sha256'])).fetchone()[0]==raw
        # Preserve the original recovery queue as historical evidence. A key not
        # present in the current live queue is inactive, not proven resolved.
        if seed_file is not None:
            seed=json.loads(seed_file.read_text())
            raw=gzip.decompress(base64.b64decode(seed['payload']))
            assert hashlib.sha256(raw).hexdigest()==seed['sha256']
            old=json.loads(raw)
            assert old['schema']=='dark-operations-bootstrap-v1' and old['asOf']<asof
            for k,v in old['operations']['queue'].items():
                assert k==f"{v['symbol']}|{v['tf']}|{v['time']}"
                c.execute('insert or ignore into live_gap_archive values(?,?,?,?,?,?)',(k,v['firstSeen'],old['asOf'],old['sourceRunId'],0,json.dumps(v,separators=(',',':'),ensure_ascii=False)))
        c.execute('update live_gap_archive set active=0')
        for k,v in s['operations']['queue'].items():
            assert k==f"{v['symbol']}|{v['tf']}|{v['time']}"
            c.execute('insert into live_gap_archive values(?,?,?,?,?,?) on conflict do update set first_seen=min(first_seen,excluded.first_seen),last_seen=excluded.last_seen,last_run=excluded.last_run,active=1,record_json=excluded.record_json',(k,v['firstSeen'],asof,run,1,json.dumps(v,separators=(',',':'),ensure_ascii=False)))
        c.commit()
        assert c.execute('pragma integrity_check').fetchone()==('ok',)
        rows=c.execute('select count(*) from common_candles').fetchone()[0]
        conflict_keys=c.execute('select count(*) from common_candle_key_status where variants>1').fetchone()[0]
        result={'status':'IMPORTED','runId':run,'asOf':asof,'originalSha256':original_hash,'snapshotRows':count,'commonUnconflictedKeys':rows,'conflictingKeysQuarantined':conflict_keys,'originalRows':c.execute('select count(*) from research_candles').fetchone()[0],'tradePages':c.execute('select count(*) from live_trade_pages').fetchone()[0],'activeGapQueue':c.execute('select count(*) from live_gap_archive where active=1').fetchone()[0],'allHistoricalGapKeys':c.execute('select count(*) from live_gap_archive').fetchone()[0]}
        c.close();c=None;assert digest(original)==original_hash
        return result
    except BaseException:
        if c:c.close()
        out.unlink(missing_ok=True)
        raise
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('original',type=P);p.add_argument('state',type=P);p.add_argument('report',type=P);p.add_argument('out',type=P);p.add_argument('--seed',type=P);a=p.parse_args()
    print(json.dumps(merge(a.original,a.state,a.report,a.out,a.seed),ensure_ascii=False))
