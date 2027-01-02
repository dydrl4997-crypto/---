"""Offline historical validation. No network, orders, raw export to repository.
Usage: python3 replay-r8-trades.py DB /path/to/r14/scanner output.json
"""
import collections, decimal, hashlib, json, pathlib, sqlite3, subprocess, sys
D=decimal.Decimal
Q=900000
EXPECTED_DB='51de4f99112bc33b00a5e74ee65af8d31174889f27a2c8851d7fe56fcfdbc0db'
def near(a,b):
    a,b=D(str(a)),D(str(b))
    return abs(a-b)<=max(abs(a),abs(b),D('1e-12'))*D('1e-7')
def stats(rows):
    buy=[r for r in rows if r['ask_bid']=='BID'];sell=[r for r in rows if r['ask_bid']=='ASK']
    amount=lambda a:sum((r['trade_price']*r['trade_volume'] for r in a),D(0))
    qty=lambda a:sum((r['trade_volume'] for r in a),D(0))
    b,s=amount(buy),amount(sell)
    return dict(buyTurnover=b,sellTurnover=s,buyVolume=qty(buy),sellVolume=qty(sell),buyTrades=len(buy),sellTrades=len(sell),trades=len(rows),turnover=b+s,volume=qty(rows),netVolume=qty(buy)-qty(sell),netTurnover=b-s,buyShare=b/(b+s) if b+s else None)
def check(b,rows):
    if not rows:return ['NO_TICKS']
    a=sorted(rows,key=lambda r:(r['timestamp'],int(r['sequential_id'])))
    totals=stats(a)
    checks={'volume':near(totals['volume'],b['volume']),'turnover':near(totals['turnover'],b['turnover']),'high':near(max(r['trade_price'] for r in a),b['high']),'low':near(min(r['trade_price'] for r in a),b['low']),'open':any(r['timestamp']==a[0]['timestamp'] and near(r['trade_price'],b['open']) for r in a),'close':any(r['timestamp']==a[-1]['timestamp'] and near(r['trade_price'],b['close']) for r in a)}
    return [k for k,v in checks.items() if not v]
def main():
    db,root,out=sys.argv[1:];p=pathlib.Path(db).resolve()
    digest=hashlib.file_digest(p.open('rb'),'sha256').hexdigest()
    assert digest==EXPECTED_DB
    con=sqlite3.connect(p.as_uri()+'?mode=ro&immutable=1',uri=True)
    assert con.execute('pragma quick_check').fetchone()==('ok',)
    cutoff=con.execute('select max(as_of) from live_runs').fetchone()[0]
    pages=collections.defaultdict(list);raw_count=0
    for market,h,raw in con.execute('select market,sha256,raw_json from live_trade_pages order by market,sha256'):
        assert hashlib.sha256(raw.encode()).hexdigest()==h
        rows=json.loads(raw,parse_float=D)
        assert len({r['sequential_id'] for r in rows})==len(rows)
        assert all(r['market']==market and r['ask_bid'] in ('BID','ASK') and r['trade_price']>0 and r['trade_volume']>0 for r in rows)
        raw_count+=len(rows)
        lo=min(r['timestamp'] for r in rows);hi=max(r['timestamp'] for r in rows)
        pages[market].append((lo,hi,h,rows))
    inputs=[];gaps=[];by_market={};failures=[]
    for market,ps in sorted(pages.items()):
        bars={r[0]:dict(zip(('time','end','open','high','low','close','volume','turnover'),r)) for r in con.execute('select start_ms,end_ms,open,high,low,close,volume,turnover from live_candle_variants where market=? and unit=15 and end_ms<=? order by start_ms',(market,cutoff))}
        if not bars:continue
        counts=collections.Counter()
        # Only slots bracketed by one original page; deterministic selection without merging.
        candidates=set()
        for lo,hi,h,rows in ps:
            candidates.update(range((lo//Q+1)*Q,min(hi,cutoff)//Q*Q,Q))
        for start in sorted(candidates):
            end=start+Q
            selected=min((p for p in ps if p[0]<start and p[1]>=end),key=lambda p:(p[1],p[2]))
            lo,hi,h,rows=selected
            a=[r for r in rows if start<=r['timestamp']<end]
            if start not in bars:
                if min(bars)<start<max(bars):
                    kind='TRADE_PRESENT_UNRESOLVED' if a else 'NO_TRADE_BRACKETED_HINT'
                    gaps.append(dict(market=market,start=start,kind=kind,trades=len(a),page=h));counts[kind]+=1
                continue
            b=bars[start];prior=[bars[s] for s in range(start-3*Q,start+1,Q) if s in bars]
            ticks=[r for r in rows if r['timestamp']<end]
            reasons=check(b,a);oracle=not reasons
            if reasons:failures.append(dict(market=market,start=start,reasons=reasons,page=h))
            s=stats(a);segments=[stats([r for r in a if start+i*300000<=r['timestamp']<start+(i+1)*300000]) for i in range(3)]
            active=[v for v in segments if v['trades']]
            states=['BUY' if v['buyShare']>=D('.55') else 'SELL' if v['buyShare']<D('.45') else 'NEUTRAL' for v in active]
            persistence='INSUFFICIENT_ACTIVE_WINDOWS' if len(states)<3 else 'CONSISTENT_BUY' if states==['BUY']*3 else 'CONSISTENT_SELL' if states==['SELL']*3 else 'MIXED'
            prev=prior[-2] if len(prior)>=2 and prior[-2]['end']==start else None
            prev_ticks=[r for r in ticks if prev and prev['time']<=r['timestamp']<prev['end']]
            previous=stats(prev_ticks) if prev and not check(prev,prev_ticks) else None
            cvd=None
            if len(prior)==4:
                groups=[[r for r in ticks if v['time']<=r['timestamp']<v['end']] for v in prior]
                if all(not check(v,a) for v,a in zip(prior,groups)):
                    cvd=[];total=D(0)
                    for x in groups:total+=stats(x)['netVolume'];cvd.append(total)
            inp=dict(market=market,asOf=end,bars=prior,ticks=ticks,oracle=dict(verified=oracle,stats=s,segments=segments,persistence=persistence,previous=previous,minute=stats([r for r in a if r['timestamp']>=end-60000]),cvd=cvd),page=h)
            inputs.append(inp);counts['eligible']+=1;counts['oracle_verified']+=oracle
        by_market[market]=dict(counts)
    gap_log={k:json.loads(v) for k,v in con.execute('select gap_key,record_json from live_gap_archive')}
    matched=collections.Counter(gap_log[k]['reason'] for g in gaps if (k:=f"{g['market']}|15m|{g['start']}") in gap_log)
    assert inputs,'No eligible historical candles'
    # JSON contains only ephemeral replay input sent through stdin; Decimal output converted
    # to JS numbers, independent oracle calculations above retain decimal arithmetic.
    result=subprocess.run(['node',str(pathlib.Path(__file__).with_name('replay-r8-trades-join.mjs')),root],input=json.dumps(inputs,default=float),text=True,capture_output=True,check=True)
    engine=json.loads(result.stdout)
    summary=dict(archive_sha256=digest,cutoff=cutoff,pages=sum(map(len,pages.values())),markets=len(pages),raw_records=raw_count,eligible=len(inputs),eligible_markets=len({x['market'] for x in inputs}),oracle_verified=sum(x['oracle']['verified'] for x in inputs),historical_candle_mismatches=failures,gap_candidates=gaps,gap_log_matches=dict(matched),by_market=by_market,engine=engine)
    pathlib.Path(out).write_text(json.dumps(summary,indent=2,ensure_ascii=False)+'\n')
    print(json.dumps({k:v for k,v in summary.items() if k not in ('by_market','historical_candle_mismatches','gap_candidates')}|{'mismatches':len(failures),'gaps':dict(collections.Counter(x['kind'] for x in gaps))},ensure_ascii=False))
    if engine['disagreements'] or engine['cvdFinalMutationMissed']:sys.exit(1)
if __name__=='__main__':main()
