"""Run actual V108 shadow adapter on fixed real candle/verified tape samples.
All source metadata is an offline carrier, no live market warning/ticker or source authority is inferred.
"""
import collections as C, hashlib, json, pathlib, sqlite3, subprocess, sys
SHA='51de4f99112bc33b00a5e74ee65af8d31174889f27a2c8851d7fe56fcfdbc0db'
def main():
    db,root,obs,trade,out=sys.argv[1:]
    p=pathlib.Path(db).resolve();assert hashlib.file_digest(p.open('rb'),'sha256').hexdigest()==SHA
    con=sqlite3.connect(p.as_uri()+'?mode=ro&immutable=1',uri=True)
    flow={(x['market'],x['asOf']):x for x in json.load(open(trade))}
    selected={};cases=C.defaultdict(list)
    for line in open(obs):
        a=json.loads(line);m,t,k=a['market'],a['t'],a['k']
        if a['ready'] and a['detected'] and a['confirmed']:
            cases['15m|'+k].append((t,m))
            if (m,t) in flow:cases['15m_with_tape'].append((t,m))
        if a['ready'] and a['detected'] and not a['confirmed'] and a['hourTrigger'] and a['volume']:cases['hour_only|'+k].append((t,m))
    for reason,keys in cases.items():
        for t,m in sorted(set(keys))[:2 if reason=='15m_with_tape' else 1]:
            selected.setdefault((t,m),[]).append(reason)
    by=C.defaultdict(list)
    for (t,m),reasons in selected.items():by[t].append((m,reasons))
    batches=[]
    for t,ms in sorted(by.items()):
        revision='ARCHIVE_REPLAY_'+str(t)
        results=[];markets={};labels={}
        for m,reasons in sorted(ms):
            sets={};health=[]
            for tf,u in [('15m',15),('30m',30),('1h',60),('4h',240)]:
                e=((t+32400000)//(u*60000))*(u*60000)-32400000
                a=[dict(zip(('time','end','open','high','low','close','volume','turnover'),r)) for r in con.execute('select start_ms,end_ms,open,high,low,close,volume,turnover from live_candle_variants where market=? and unit=? and end_ms<=? order by start_ms desc limit 200',(m,u,e))][::-1]
                assert all(x['end']<=e for x in a)
                gaps=[{'time':x['end'],'end':y['time'],'kind':'UNKNOWN','large':y['time']-x['end']!=u*60000} for x,y in zip(a,a[1:]) if x['end']<y['time']]
                sets[tf]=a;health.append(dict(tf=tf,sourceFresh=bool(a),error=None,count=len(a),expected=e,latest=bool(a) and a[-1]['end']==e,gaps=gaps))
            x=flow.get((m,t));tape={'tape':x['tape'],'common':x['common']} if x else {'tape':{'status':'UNVERIFIED'}}
            results.append(dict(symbol=m,koreanName=m,dataStatus='PARTIAL',marketWarning=None,initialTicker={'status':'UNVERIFIED'},turnover24h=None,flow=tape,dataHealth=health,candleEnds={k:v[-1]['end'] for k,v in sets.items() if v},gapPolicy={'entryExcluded':True},historicalCarrier=True))
            markets[m]=sets;labels[m]=reasons
        source=dict(version='8.9',analysisAsOf=t,slot=t,startedAt=t,finishedAt=t,status='PARTIAL',total=len(results),results=results,dataRevision=revision,qualityPolicy='V108_RECENT_CORE_V1',metrics={'fullCoverage':False},historicalCarrier=True)
        archive=dict(schema=1,dataRevision=revision,savedAt=t,markets=markets)
        batches.append(dict(source=source,archive=archive,labels=labels))
    ret=subprocess.run(['node',str(pathlib.Path(__file__).with_name('replay-r8-snapshot.mjs')),root],input=json.dumps(batches),text=True,capture_output=True)
    if ret.returncode:print(ret.stderr,file=sys.stderr);raise SystemExit(ret.returncode)
    start=ret.stdout.rfind('\n{\n')+1
    if start:print(ret.stdout[:start],file=sys.stderr)
    data=json.loads(ret.stdout[start:]); serialized=json.dumps(data,ensure_ascii=False,indent=2)+'\n'
    pathlib.Path(out).write_text(serialized);print(serialized)
if __name__=='__main__':main()
