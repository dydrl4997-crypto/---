"""Read-only R8 replay; independent parent OHLCV corroboration, not a 1m exchange proof.
python3 replay-r8-gap-parent.py R8.sqlite report.json
"""
import collections, decimal, hashlib, json, pathlib, sqlite3, sys
D=decimal.Decimal
Q=900000;KST=32400000
DB_SHA='51de4f99112bc33b00a5e74ee65af8d31174889f27a2c8851d7fe56fcfdbc0db'
FIELDS=('open','high','low','close','volume','turnover')
def near(x,y):
    a,b=D(str(x)),D(str(y))
    return abs(a-b)<=max(abs(a),abs(b),D('1e-12'))*D('1e-9')
def aggregate(bars):
    return dict(open=bars[0]['open'],close=bars[-1]['close'],high=max(b['high'] for b in bars),low=min(b['low'] for b in bars),volume=sum(D(str(b['volume'])) for b in bars),turnover=sum(D(str(b['turnover'])) for b in bars))
def diff(a,b):return [k for k in FIELDS if not near(a[k],b[k])]
def tick_bar(rows):
    a=sorted(rows,key=lambda x:(x['timestamp'],int(x['sequential_id'])))
    return dict(open=a[0]['trade_price'],close=a[-1]['trade_price'],high=max(x['trade_price'] for x in a),low=min(x['trade_price'] for x in a),volume=sum(x['trade_volume'] for x in a),turnover=sum(x['trade_price']*x['trade_volume'] for x in a))
def main():
    db,out=sys.argv[1:];p=pathlib.Path(db).resolve()
    assert hashlib.file_digest(p.open('rb'),'sha256').hexdigest()==DB_SHA
    c=sqlite3.connect(p.as_uri()+'?mode=ro&immutable=1',uri=True);assert c.execute('pragma quick_check').fetchone()==('ok',)
    cutoff=c.execute('select max(as_of) from live_runs').fetchone()[0]
    pages=collections.defaultdict(list)
    for m,h,raw in c.execute('select market,sha256,raw_json from live_trade_pages order by market,sha256'):
        assert hashlib.sha256(raw.encode()).hexdigest()==h
        a=json.loads(raw,parse_float=D);assert len({r['sequential_id'] for r in a})==len(a)
        assert all(r['market']==m and r['ask_bid'] in ('ASK','BID') and r['trade_volume']>0 and r['trade_price']>0 for r in a)
        assert all(a[i]['timestamp']>=a[i+1]['timestamp'] for i in range(len(a)-1))
        pages[m].append((min(r['timestamp'] for r in a),max(r['timestamp'] for r in a),h,a))
    history={k:json.loads(v)['reason'] for k,v in c.execute('select gap_key,record_json from live_gap_archive')}
    counts=collections.Counter();parents=collections.Counter();logged=collections.Counter();by_market={};issues=[]
    for m,ps in sorted(pages.items()):
        frames=collections.defaultdict(dict)
        for u,s,e,*values in c.execute('select unit,start_ms,end_ms,open,high,low,close,volume,turnover from live_candle_variants where market=? and end_ms<=? order by unit,start_ms',(m,cutoff)):
            assert e==s+u*60000 and (s+KST)%(u*60000)==0 and s not in frames[u]
            assert all(v>0 for v in values)
            frames[u][s]=dict(zip(FIELDS,values))
        b=frames[15]
        if not b:continue
        mcount=collections.Counter()
        slots=set()
        for lo,hi,h,a in ps:slots.update(range((lo//Q+1)*Q,min(hi,cutoff)//Q*Q,Q))
        for s in sorted(slots):
            e=s+Q;selected=min((p for p in ps if p[0]<s and p[1]>=e),key=lambda p:(p[1],p[2]))
            a=[r for r in selected[3] if s<=r['timestamp']<e]
            # For real 15m, replay actual trades grouped by minute. Not independently received 1m bars.
            if s in b:
                mcount['real_15m_tested']+=1
                buckets=collections.defaultdict(list)
                for r in a:buckets[r['timestamp']//60000*60000].append(r)
                mcount['positive_trade_minute_slots']+=len(buckets)
                mcount['empty_trade_minute_slots']+=15-len(buckets)
                if not buckets:mcount['minute_reaggregation_mismatch']+=1;continue
                agg=aggregate([tick_bar(buckets[x]) for x in sorted(buckets)])
                mismatch=diff(agg,b[s])
                # Timestamp tie at first/last trade may have ambiguous exchange ordering.
                for k,ts in [('open',min(r['timestamp'] for r in a)),('close',max(r['timestamp'] for r in a))]:
                    if k in mismatch and any(r['timestamp']==ts and near(r['trade_price'],b[s][k]) for r in a):mismatch.remove(k);mcount['tie_order_ambiguous']+=1
                if mismatch:
                    mcount['minute_reaggregation_mismatch']+=1;issues.append(dict(market=m,time=s,type='TICK_MINUTE_TO_15M_MISMATCH',fields=mismatch))
                else:mcount['minute_reaggregation_match']+=1
                continue
            if not min(b)<s<max(b):continue
            mcount['gap_candidates']+=1
            log=history.get(f'{m}|15m|{s}')
            if any(s<=r['timestamp']<e for p in ps for r in p[3]):
                outcome='TRADE_PRESENT_UNRESOLVED'
            else:
                outcome='PARENT_NOT_AVAILABLE'
                # Nearest saved closed parent only. Do not let bigger candle override mismatch.
                for u in (30,60,240):
                    step=u*60000;start=(s+KST)//step*step-KST;end=start+step
                    if end>cutoff or start not in frames[u]:continue
                    parent=frames[u][start]
                    if start<min(b) or end-Q>max(b):outcome='PARENT_CHILD_RANGE_UNAVAILABLE';break
                    children=[b[i] for i in range(start,end,Q) if i in b]
                    if not children:outcome='PARENT_WITHOUT_REAL_CHILD';break
                    missing=diff(aggregate(children),parent)
                    if missing:
                        outcome='PARENT_MISMATCH_UNRESOLVED';issues.append(dict(market=m,time=s,type=outcome,parent=u,fields=missing))
                    else:
                        outcome='PARENT_AND_TAPE_CORROBORATED';parents[str(u)]+=1
                    break
            mcount[outcome]+=1
            if log:logged[f'{log}|{outcome}']+=1
        counts.update(mcount);by_market[m]=dict(mcount)
    result=dict(source='R8_ACTUAL_ARCHIVE',cutoff=cutoff,archive_sha256=DB_SHA,counts=dict(counts),parent_units=dict(parents),historic_gap_log=dict(logged),by_market=by_market,issues=issues,independent_exchange_1m=0,operational_no_trade_promotions=0)
    pathlib.Path(out).write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({k:v for k,v in result.items() if k not in ('by_market','issues')},ensure_ascii=False))
if __name__=='__main__':main()
