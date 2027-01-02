"""Historical candle-only discovery audit. No fabricated quote, warning or entry data.
python3 replay-r8-grid-entry.py R8.sqlite /path/to/r14/scanner result.json
"""
import collections,hashlib,json,pathlib,sqlite3,subprocess,sys
DB_SHA='51de4f99112bc33b00a5e74ee65af8d31174889f27a2c8851d7fe56fcfdbc0db'
def main():
    db,root,out=sys.argv[1:4]; mode=sys.argv[4] if len(sys.argv)>4 else 'STRICT_COMPLETE';assert mode in ('STRICT_COMPLETE','LOWER_BOUND');p=pathlib.Path(db).resolve()
    assert hashlib.file_digest(p.open('rb'),'sha256').hexdigest()==DB_SHA
    c=sqlite3.connect(p.as_uri()+'?mode=ro&immutable=1',uri=True)
    assert c.execute('pragma quick_check').fetchone()==('ok',)
    cutoff=c.execute('select max(as_of) from live_runs').fetchone()[0]
    # Sample fixed 15-minute cutoffs over 48h; forward 1h outcome windows overlap.
    # 15m discovery uses closed 15m only, no data after each cutoff supplied to profiles.
    end=(cutoff-3600000)//900000*900000+900000;slots=list(range(end-48*3600000,end,900000))
    markets=[r[0] for r in c.execute('select distinct market from live_candle_variants order by market')]
    script=str(pathlib.Path(__file__).with_name('replay-r8-grid-entry.mjs'))
    with pathlib.Path(out).open('w') as f:
        process=subprocess.Popen(['node',script,root],stdin=subprocess.PIPE,stdout=f,text=True)
        process.stdin.write(json.dumps({'cutoff':cutoff,'slots':slots,'dbSha':DB_SHA,'markets':len(markets),'liquidityMode':mode,'gridHours':48,'stepMinutes':15})+'\n')
        for market in markets:
            frames=collections.defaultdict(list);keys=set()
            for u,s,e,*values in c.execute('select unit,start_ms,end_ms,open,high,low,close,volume,turnover from live_candle_variants where market=? and end_ms<=? order by unit,start_ms',(market,cutoff)):
                assert (u,s) not in keys and e==s+u*60000 and (s+32400000)%(u*60000)==0 and all(v>0 for v in values)
                keys.add((u,s));frames[str(u)].append(dict(zip(('time','end','open','high','low','close','volume','turnover'),(s,e,*values))))
            process.stdin.write(json.dumps({'market':market,'frames':frames},separators=(',',':'))+'\n')
        process.stdin.close()
        if process.wait():raise RuntimeError('Node replay failed')
    print(pathlib.Path(out).read_text())
if __name__=='__main__':main()
