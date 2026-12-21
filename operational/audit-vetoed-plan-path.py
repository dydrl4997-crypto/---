"""Read-only retrospective plan-level touches, NOT simulated fills or performance.
No actual position/PNL. All B/B+ branches included, regardless of risk veto.
Uses only complete archived 15m intervals starting after report finishedAt.
"""
import argparse,hashlib,importlib.util,json,math,pathlib
P=pathlib.Path
spec=importlib.util.spec_from_file_location('v',P(__file__).with_name('verify-delivered-state.py'));v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
Q=900000
def numeric(x):return type(x) in (int,float) and math.isfinite(x) and x>0
def analyze(old,new,state):
    start=((old['finishedAt']+Q-1)//Q)*Q
    out=[]
    for row in old['rows']:
        for branch in row['branches']:
            if branch['grade'] not in ('B','BPLUS'):continue
            research=branch.get('research') or {};p=research.get('plan') or {}
            item={'market':row['symbol'],'strategy':branch['kind'],'grade':branch['grade'],'entryAllowed':branch['entryAllowed'],'riskVeto':research.get('riskVeto',[]),'referenceEntry':p.get('referenceEntry'),'stopTrigger':p.get('stopTrigger'),'target1':p.get('target1'),'pathStart':start,'horizons':{}}
            if not all(numeric(p.get(k)) for k in ('referenceEntry','stopTrigger','target1')) or not p['stopTrigger']<p['referenceEntry']<p['target1']:
                item['status']='PLAN_UNAVAILABLE_OR_UNORDERED';out.append(item);continue
            bars=state['candles']['markets'].get(row['symbol'],{}).get('15m',[])
            by={}
            for b in bars:
                t=b['time']
                if t in by:raise ValueError('DUPLICATE_CANDLE_TIME')
                if t%Q==0 and b['end']==t+Q and b['end']<=new['asOf'] and all(numeric(b.get(k)) for k in ('open','high','low','close')) and b['low']<=min(b['open'],b['close'])<=max(b['open'],b['close'])<=b['high']:by[t]=b
            active={x['time'] for x in state['operations']['queue'].values() if x['symbol']==row['symbol'] and x['tf']=='15m'}
            for h in (1,4,13):
                end=start+h*3600000;expected=list(range(start,end,Q))
                missing=[t for t in expected if t not in by or t in active]
                if end>new['asOf'] or missing:
                    item['horizons'][str(h)]={'status':'INCOMPLETE_PATH','expected':len(expected),'missingOrActiveGap':len(missing),'pastStateHorizon':end>new['asOf']};continue
                seq=[by[t] for t in expected];first=None
                for b in seq:
                    hit_stop=b['low']<=p['stopTrigger'];hit_target=b['high']>=p['target1']
                    if hit_stop or hit_target:
                        first={'type':'BOTH_WITHIN_BAR_ORDER_UNKNOWN' if hit_stop and hit_target else 'STOP_LEVEL_TOUCHED' if hit_stop else 'TARGET_LEVEL_TOUCHED','barStart':b['time'],'barEnd':b['end'],'openBeyondStopOrTarget':b['open']<=p['stopTrigger'] or b['open']>=p['target1']};break
                item['horizons'][str(h)]={'status':'COMPLETE_STORED_CANDLE_PATH','bars':len(seq),'firstLevelTouch':first or {'type':'NEITHER_LEVEL_TOUCHED'},'maxHighRelativeToReferencePct':round((max(b['high'] for b in seq)/p['referenceEntry']-1)*100,6),'minLowRelativeToReferencePct':round((min(b['low'] for b in seq)/p['referenceEntry']-1)*100,6)}
            out.append(item)
    return {'schema':'dark-nonexecution-plan-path-audit-v1','sourceRun':old['runId'],'sourceSlot':old['asOf'],'sourceFinishedAt':old['finishedAt'],'futureStateRun':new['runId'],'futureStateSlot':new['asOf'],'sourceGradeCohort':'ALL_B_AND_BPLUS_BRANCHES','branchCount':len(out),'actualTradeExecuted':False,'pnlVerified':False,'referenceFillAssumed':False,'sameBarOrderUnknown':True,'rows':out}
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('old_report');a.add_argument('new_directory');a.add_argument('--expected-old-sha',required=True);x=a.parse_args()
    oldbytes=P(x.old_report).read_bytes()
    if hashlib.sha256(oldbytes).hexdigest()!=x.expected_old_sha:raise ValueError('OLD_REPORT_SHA')
    old=json.loads(oldbytes);new=json.loads((P(x.new_directory)/'latest.json').read_bytes());state=v.read_state(new,P(x.new_directory))
    if old['asOf']>=new['asOf'] or old['entryAllowed'] or old['ordersEnabled'] or old['alertsEnabled']:raise ValueError('UNSAFE_OR_OUT_OF_ORDER_REPORT')
    result=analyze(old,new,state);print(json.dumps(result,separators=(',',':')))
