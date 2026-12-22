"""Causal B- drawdown/reclaim diagnostics; no orders, promotions, or stop changes."""
import importlib.util, pathlib, math
s=importlib.util.spec_from_file_location('reclaim_window',pathlib.Path(__file__).with_name('early-strength-research.py'));E=importlib.util.module_from_spec(s);s.loader.exec_module(E)
Q=900000;H=4*Q;HORIZON=16*Q
SAFE={'status':'RESEARCH_ONLY','entryAllowed':False,'gradeOverride':False,'ordersEnabled':False,'alertsEnabled':False}
def pct(a,b):return 100*(a/b-1)
def ratio(a,key):return a[-1][key]/(sum(b[key] for b in a[-21:-1])/20)
def analyze(base,sets,anchor,t,benchmark=None,geometry=None,flow=None):
    out={'anchorAt':anchor,'asOf':t,**SAFE,'pathStatus':'UNVERIFIED','candidatePrice':False,'candidateActivity':False}
    if type(anchor) is not int or not 0<t-anchor<=HORIZON or (t-anchor)%Q:return out
    n=(t-anchor)//Q
    a=E.window(base,sets,'15m',21+n,t)
    if not a:return out
    ref=a[20]['close'];support=min(b['low'] for b in a[17:21]);f=a[21:];last=f[-1];prev=a[-2];threshold=ref*.98;target=ref*1.03
    down=next((b for b in f if b['low']<=threshold),None);up=next((b for b in f if b['high']>=target),None)
    span=(t//H-anchor//H);h=E.window(base,sets,'1h',24+span,t)
    fixed_h=h[:24] if h else None;floor=min(b['low'] for b in fixed_h[-3:]) if fixed_h else None
    below_hour=any(b['close']<floor for b in h[24:]) if h else None
    htrend=pct(fixed_h[-1]['close'],fixed_h[-5]['close']) if fixed_h else None
    hma=sum(b['close'] for b in h[-20:])/20 if h else None
    rel=E.relative(base,sets,benchmark,t)
    activity={k:ratio(a,k) for k in ('volume','turnover')}
    out.update(pathStatus='NO_DIP' if not down else 'DIP_AFTER_TARGET_OR_AMBIGUOUS' if up and up['end']<=down['end'] else 'DIP_OBSERVED',reference=ref,shortSupport=support,anchorHourSupport=floor,anchorHour4hPct=htrend,anchorHourAboveMA20=(fixed_h[-1]['close']>=sum(b['close'] for b in fixed_h[-20:])/20) if fixed_h else None,hourCloseHeld=not below_hour if h else None,currentHourAboveMA20=h[-1]['close']>=hma if h else None,relative1hPP=rel['relative1hPP'],maxRisePct=pct(max(b['high'] for b in f),ref),maxFallPct=pct(min(b['low'] for b in f),ref),closePct=pct(last['close'],ref),dipAt=down['end'] if down else None,targetAt=up['end'] if up else None,activity=activity,closeAboveShortSupport=last['close']>=support,previousHighBreak=last['close']>prev['high'],currentV108Invalidation=bool((geometry or {}).get('supportLoss') or (flow or {}).get('side')=='SELL' or base.get('marketWarning') not in (None,'NONE')),marketWarningVerified=base.get('marketWarning')=='NONE',tapeVerified=(flow or {}).get('status')=='RECONCILED_SUMMARY')
    if not down:return out
    dipbars=[b for b in f if b['end']<=down['end']]; rng=down['high']-down['low'];out['dip']={'closePct':pct(down['close'],ref),'lowPct':pct(down['low'],ref),'lowerWickFraction':(min(down['open'],down['close'])-down['low'])/rng if rng else None,'closeAboveShortSupport':down['close']>=support,'lowBelowShortSupport':down['low']<support,'volumeRatio':sum(b['volume'] for b in dipbars)/len(dipbars)/(sum(b['volume'] for b in a[:20])/20),'turnoverRatio':sum(b['turnover'] for b in dipbars)/len(dipbars)/(sum(b['turnover'] for b in a[:20])/20)}
    # Only a CLOSED bar strictly after the first dip, strictly before original +3% first contact.
    # The comparison does not claim a fill or enable entries. Current invalidation always suppresses candidates.
    if out['pathStatus']!='DIP_OBSERVED' or last['end']<=down['end'] or up or out['currentV108Invalidation']:return out
    p=last['close']>=threshold and last['close']>=support and last['close']>prev['high']
    out['candidatePrice']=p
    out['candidateActivity']=bool(p and h and not below_hour and activity['volume']>=1.15 and activity['turnover']>=1.15)
    if p:out['pathStatus']='RECLAIM_PRICE_ACTIVITY' if out['candidateActivity'] else 'RECLAIM_PRICE_ONLY'
    return out
def overlays(base,sets,by_branch,t,benchmark,geometry,flow):
    # Existing bounded B- path audit anchors only; no new persistence or API.
    anchors={}
    for kind,audits in by_branch.items():
        for e in audits:
            at=e.get('asOf')
            if e.get('grade')=='BMINUS' and type(at) is int and 0<t-at<=HORIZON:anchors.setdefault(at,set()).add(kind)
    rows=[]
    for at,ks in sorted(anchors.items()):
        a=analyze(base,sets,at,t,benchmark,geometry,flow);a['branches']=sorted(ks);rows.append(a)
    return {'observations':rows,'candidateCount':sum(x['candidatePrice'] for x in rows),'activityCount':sum(x['candidateActivity'] for x in rows),**SAFE}
