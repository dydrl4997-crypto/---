"""Read-only independent replay outcome and indicative entry geometry audit.
Usage: DB grid.json observations.jsonl trade-evidence.json output.json
No actual order, entry grade, market warning, live quote or fill is inferred.
"""
import collections as C, datetime as D, hashlib, json, math, pathlib, sqlite3, sys
Q=900000
SHA='51de4f99112bc33b00a5e74ee65af8d31174889f27a2c8851d7fe56fcfdbc0db'
def positive(v):return isinstance(v,(int,float)) and math.isfinite(v) and v>0
def price_path(bars,t,target=None,stop=None):
    seq=[bars.get(t+i*Q) for i in range(4)]
    if None in seq:return 'MISSING'
    ref=seq[0][0]
    hi,lo=target or ref*1.02,stop or ref*.99
    for o,h,l,c in seq:
        if o>=hi:return 'TARGET'
        if o<=lo:return 'STOP'
        if l<=lo and h>=hi:return 'AMBIGUOUS'
        if h>=hi:return 'TARGET'
        if l<=lo:return 'STOP'
    return 'NO_BARRIER'
def main():
    db,result,obs,evidence,out=sys.argv[1:]
    p=pathlib.Path(db).resolve();assert hashlib.file_digest(p.open('rb'),'sha256').hexdigest()==SHA
    c=sqlite3.connect(p.as_uri()+'?mode=ro&immutable=1',uri=True)
    assert c.execute('pragma quick_check').fetchone()==('ok',)
    r=json.load(open(result)); assert r['global']['errors']==0
    flow={(x['market'],x['asOf']):x for x in json.load(open(evidence))}
    bars={}; prev=None; by=C.defaultdict(C.Counter); reasons=C.defaultdict(C.Counter); misses=C.defaultdict(C.Counter); examples=C.defaultdict(dict); path_checks=0; discrepancies=[]; seen=set()
    for line in open(obs):
        a=json.loads(line);m,t,k=a['market'],a['t'],a['k'];key=m,t,k
        assert key not in seen;seen.add(key)
        if m!=prev:
            bars={s:(o,h,l,z) for s,o,h,l,z in c.execute('select start_ms,open,high,low,close from live_candle_variants where market=? and unit=15',(m,))};prev=m
        path=price_path(bars,t);path_checks+=1
        if path!=a['path']:discrepancies.append([m,t,k,path,a['path']])
        s=by[k];s['all_liquid']+=1
        tape=flow.get((m,t))
        if tape:s['actual_tape_overlap']+=1
        if tape and tape['pair']:s['actual_pair_overlap']+=1
        if not a['ready']:
            s['unverified']+=1
            continue
        s['eligible']+=1
        if a['sensitive'] and not a['detected']:s['sensitive_only']+=1;s['sensitive_only_target']+=path=='TARGET'
        if a['detected']:
            s['detected']+=1
            if tape:s['detected_actual_tape']+=1
            if tape and k in tape['thresholds']:s['detected_actual_flow_hypothesis']+=1
            if a['priceTrigger']:s['detected_price_trigger']+=1
            if a['volume']:s['detected_volume']+=1
            if a['hourTrigger'] and a['volume']:s['detected_hour_plus_volume']+=1
            if not a['confirmed'] and a['hourTrigger'] and a['volume']:s['hour_only_price_volume_observation']+=1
            if a['confirmed']:
                s['confirmed15']+=1
                if tape:s['confirmed_actual_tape']+=1
                if tape and tape['pair']:s['confirmed_actual_pair']+=1
                if tape and k in tape['thresholds']:s['confirmed_actual_flow_hypothesis']+=1
                s['confirmed_proxy_'+path]+=1
                # This checks only the existing profile's indicative geometry; not full approved plan.
                # Surge uses the preceding peak as a research ceiling, not a fixed/approved target.
                plan=a['plan'] or {};price=plan.get('price');stop=plan.get('stop');target=plan.get('target')
                reason='LEVEL_MISSING_OR_INVALID'
                if all(map(positive,[price,stop,target])) and stop<price<target:
                    rr=(target-price)/(price-stop)
                    minloss,maxloss=(.004,.04) if k in ['BREAKOUT','MOMENTUM'] else (.006,.05)
                    if rr<1.5:reason='RR_BELOW_1_5'
                    elif not minloss<=(price-stop)/price<=maxloss:reason='STOP_DISTANCE_OUTSIDE_PROFILE_PROXY'
                    else:
                        s['close_plan_geometry_ok']+=1
                        op=bars.get(t,(None,))[0]
                        if not positive(op):reason='NEXT_OPEN_MISSING'
                        elif not stop<op<target:reason='NEXT_OPEN_OUTSIDE_PLAN'
                        elif (target-op)/(op-stop)<1.5:reason='NEXT_OPEN_RR_BELOW_1_5'
                        elif not minloss<=(op-stop)/op<=maxloss:reason='NEXT_OPEN_STOP_DISTANCE'
                        else:
                            reason='NEXT_OPEN_GEOMETRY_OK';s['next_open_geometry_ok']+=1
                            s['level_path_'+price_path(bars,t,target,stop)]+=1
                reasons[k][reason]+=1
                examples[k].setdefault(reason,dict(market=m,t=t,price=price,stop=stop,target=target,nextOpen=a['nextOpen'],outcome=path))
        elif path=='TARGET':
            # Outcome-selected for root-cause audit only; not a labelled strategy-positive.
            misses[k][a['profile']+'|'+str(a['reason'])]+=1
    assert not discrepancies,discrepancies[:10]
    for k,v in by.items():
        assert v['eligible']==r['byStrategy'][k]['eligible'] and v['detected']==r['byStrategy'][k]['detected'] and v['confirmed15']==r['byStrategy'][k]['confirmed15']
        assert sum(reasons[k].values())==v['confirmed15']
        assert sum(misses[k].values())==r['byStrategy'][k]['positiveNotDetected']
    data=dict(db_sha=SHA,path_checks=path_checks,discrepancies=discrepancies,actual_tape_records=len(flow),byStrategy={k:dict(v) for k,v in by.items()},entryGeometryReasons={k:dict(v) for k,v in reasons.items()},notDetectedTargetReasons={k:dict(v.most_common()) for k,v in misses.items()},examples=examples,entryAllowed=False,liveQuotesVerified=False,marketWarningsVerified=False)
    pathlib.Path(out).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({k:v for k,v in data.items() if k!='examples'},ensure_ascii=False))
if __name__=='__main__':main()
