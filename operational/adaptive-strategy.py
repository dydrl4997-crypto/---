"""r9 adaptive strategy *research overlay*. Never changes operational score, grade or entry.
All structure arguments must come from the same closed 15m cutoff. No price-based orders.
"""
import argparse, collections, datetime, json, math, pathlib
Q=900000
SCHEMA='dark-adaptive-research-v1'
SAFE=dict(ordersEnabled=False,alertsEnabled=False,entryOverride=False,gradeOverride=False)
GOOD={'OK','QUALIFIED','RECOVERED'}
ACTIVE={'DISCOVERED','PREPARING','WATCH_RISK','WATCH_RECLAIM','REVIEW_SHADOW'}
KINDS={'PULLBACK':'pullback-v901','REBOUND':'rebound-v911','MOMENTUM':'momentum-v92'}
ROUTES={'PULLBACK','REBOUND','MOMENTUM','BREAKOUT'}
STEPS={'15m':Q,'30m':2*Q,'1h':4*Q,'4h':16*Q}
KST=datetime.timezone(datetime.timedelta(hours=9))
def num(x):return type(x) in (int,float) and math.isfinite(x)
def pos(x):return num(x) and x>0
def strict_idx(r,symbols,t):
    assert r['asOf']==t and r['ordersEnabled'] is False and r['alertsEnabled'] is False
    a={x['symbol']:x for x in r['rows']};assert len(a)==len(r['rows'])==len(symbols) and set(a)==symbols
    return a
def frames(ctx,t):
    out={}
    for k,step in STEPS.items():
        f=ctx.get('frames',{}).get(k,{})
        if f.get('status')=='HEURISTIC_ONLY' and f.get('end')==(t+9*3600000)//step*step-9*3600000 and pos(f.get('lastClose')):
            out[k]=f
    return out
def level(g,k,t):
    x=g.get(k)
    return x['level'] if isinstance(x,dict) and pos(x.get('level')) and type(x.get('confirmedAt')) is int and x['confirmedAt']<=t-Q else None
def classify(base,ctx,w,records,t):
    fs=frames(w,t);g=ctx.get('geometry') or {};m=fs.get('15m',{});h=fs.get('1h',{});q=fs.get('4h',{});th=fs.get('30m',{})
    support=level(g,'support',t);res=level(g,'resistance',t);price=m.get('lastClose')
    f=ctx.get('flow') or {}
    sell=f.get('status')=='RECONCILED_SUMMARY' and f.get('side')=='SELL'
    weak=num(m.get('volumeRatio')) and num(m.get('turnoverRatio')) and m['volumeRatio']<.8 and m['turnoverRatio']<.8
    warning=base.get('marketWarning') not in ('NONE',None)
    valid=base.get('dataStatus') in GOOD and bool(m) and bool(h) and ctx.get('structureStatus')=='RESEARCH_GEOMETRY' and ctx.get('asOf')==t
    loss=valid and support is not None and g.get('supportLoss') is True and price<support
    rejection=valid and res is not None and g.get('resistanceFailure') is True and price<res
    retest=valid and res is not None and g.get('retest') is True and price>=res
    breakout=valid and res is not None and g.get('breakout') is True and price>res
    defense=valid and support is not None and (g.get('defended') is True or g.get('reclaim') is True) and price>=support
    obs=[];qualified={};opposition={}
    for kind,(p,v) in records.items():
        assert p['entryAllowed'] is False and v['entryAllowed'] is False
        if p.get('state') in ACTIVE:obs.append(kind)
        e=p.get('evidence') or {};c=p.get('context') or {};tr=p.get('trend') or {}
        reasons=[];against=[]
        windows=v.get('coreWindows') or {};complete=all(windows.get(k)=='OK' for k in (('1h','15m','4h') if kind=='REBOUND' else ('1h','15m'))) and all(x=='OK' for x in windows.values())
        independent={'PRICE_STRUCTURE_AND_TRIGGER','VOLUME_AND_TURNOVER'}<=set(v.get('evidenceFamilies') or [])
        if not(valid and complete and independent and p.get('state') in ACTIVE and p.get('signals') and e.get('volumeRecovery') is True):against.append('CORE_OR_INDEPENDENT_ACTIVITY_INCOMPLETE')
        if warning or loss or sell or p.get('state')=='BLOCKED':against.append('WARNING_SUPPORT_LOSS_OR_VERIFIED_SELL')
        if kind=='PULLBACK':
            if not (tr.get('up') is True and h.get('trend')=='UP' and m.get('trend')=='UP' and (defense or retest) and e.get('trigger15') is True and any(x.get('defended') is True and x.get('continuous') is True for x in p.get('signals',[]))):against.append('PULLBACK_INDEPENDENT_STRUCTURE_UNCONFIRMED')
            reasons=['1H_STRICT_UPTREND','15M_CLOSED_DEFENSE_TRIGGER','VOLUME_RECOVERY','POST_BREAKOUT_RETEST' if retest else 'SUPPORT_DEFENSE_RECLAIM']
            route='PULLBACK'
        elif kind=='REBOUND':
            if not (q and c.get('hadDecline') is True and c.get('defended') is True and c.get('fourHourRecovery') is True and c.get('fourHourCollapse') is False and c.get('fourHourHeavy') is False and e.get('trigger15') is True and m.get('trend')=='UP'):against.append('REBOUND_1H_4H_RECOVERY_UNCONFIRMED')
            reasons=['PRIOR_DECLINE','1H_DEFENSE_4H_RECOVERY','15M_CLOSED_REBOUND_TRIGGER','VOLUME_RECOVERY']
            route='REBOUND'
        else:
            if not (h.get('trend')!='DOWN' and m.get('trend')=='UP' and c.get('hourBearish') is False and e.get('breakout15') is True):against.append('INDEPENDENT_MOMENTUM_BREAK_UNCONFIRMED')
            route='BREAKOUT' if breakout else 'MOMENTUM'
            reasons=['INDEPENDENT_MOMENTUM_PATTERN','15M_CLOSED_BREAK','VOLUME_RECOVERY']+(['PRETRIGGER_HOUR_RESISTANCE_CROSSED'] if breakout else [])
        if th.get('trend')=='DOWN':against.append('30M_CONFLICT')
        if q.get('trend')=='DOWN' and kind!='REBOUND':against.append('4H_DOWN_CONTEXT')
        # 30m/4h context is not a hard gate for all routes; explicit opposing signals are retained.
        blocking=[x for x in against if x not in ('30M_CONFLICT','4H_DOWN_CONTEXT')]
        opposition[kind]=against
        if not blocking:
            risk=list(dict.fromkeys(list(v.get('hard',[]))+list(v.get('executionGates',[]))))
            if not v.get('corePass'):risk.append('ORIGINAL_CORE_NOT_PASSED')
            if not v.get('plan'):risk.append('ORIGINAL_PLAN_MISSING')
            if not v.get('quoteFreshAtReport'):risk.append('QUOTE_NOT_FRESH')
            if '30M_CONFLICT' in against:risk.append('30M_CONFLICT')
            if '4H_DOWN_CONTEXT' in against:risk.append('4H_DOWN_CONTEXT')
            # grade, score and entry are intentionally unchanged, no qualification from another branch.
            qualified[route]={'branch':kind,'evidence':reasons,'opposition':against,'riskVeto':list(dict.fromkeys(risk)),'grade':v.get('grade'),'score':v.get('score'),'planRecheckRequired':True,'invalidation':{'support':support,'resistance':res,'originalStop':(v.get('plan') or {}).get('stopTrigger')}}
    # Original price-level and volume evidence is descriptive, not an additional score.
    return {'valid':valid,'warning':warning,'supportLoss':loss,'resistanceFailure':rejection,'retest':retest,'breakout':breakout,'defense':defense,'sellPressure':sell,'weakActivity':weak,'trends':{k:v.get('trend') for k,v in fs.items()},'support':support,'resistance':res,'price':price,'observed':obs,'qualified':qualified,'opposition':opposition}
def decide(old,signal,t):
    old=old or {};last=old.get('lastConfirmed');last_route=old.get('activeRoute') or old.get('current')
    # Retain prior *observation hypothesis*, never a current confirmed signal,
    # over contiguous valid closed bars. Bound at 4h as a research-only expiry.
    # A missing observation, verified sell pressure or broken anchor cuts continuity.
    active_since=old.get('activeSince',old.get('lastConfirmedAt'))
    continuous=old.get('asOf')==t-Q and last_route in ROUTES and type(active_since) is int and 0<=t-active_since<=16*Q
    prior=last_route if continuous else None
    anchor=old.get('anchor') if continuous else None
    anchor_lost=signal['valid'] and pos(anchor) and pos(signal.get('price')) and signal['price']<anchor
    candidates=sorted(signal['qualified']);chosen=None;event='NO_SETUP';retained=None
    if signal['warning'] or signal['supportLoss'] or anchor_lost:
        event='INVALIDATED' if prior else 'RISK_BLOCKED'
    elif not signal['valid']:event='UNVERIFIED'
    elif signal['sellPressure']:event='SELL_PRESSURE_HOLD_REVIEW'
    elif len(candidates)>1:event='AMBIGUOUS_HOLD';retained=prior
    elif not candidates:
        event='CONTINUITY_OBSERVE' if prior else 'OBSERVE_ONLY' if signal['observed'] else 'NO_SETUP';retained=prior
    else:
        candidate=candidates[0]
        if prior and candidate!=prior:
            # A new independent pattern alone is insufficient for a route change.
            proof=(candidate=='PULLBACK' and (signal['defense'] or signal['retest']) and signal['trends'].get('1h')=='UP') or (candidate=='BREAKOUT' and signal['breakout'])
            if proof:
                chosen=candidate;event='SWITCH_RESEARCH'
            else:event='TRANSITION_UNPROVEN';retained=prior
        else:
            chosen=candidate
            event='UNCHANGED' if prior==chosen else 'FIRST' if last is None else 'REOBSERVED'
    first=old.get('first') or chosen
    active=chosen or retained
    if chosen and chosen!=prior:
        inv=signal['qualified'][chosen].get('invalidation') or {}
        anchor=inv.get('resistance') if chosen=='BREAKOUT' else inv.get('support')
        active_since=t
    elif not active:
        anchor=None;active_since=None
    current={'asOf':t,'first':first,'current':chosen,'activeRoute':active,'activeSince':active_since,'anchor':anchor,'lastConfirmed':chosen or last,'lastConfirmedAt':t if chosen else old.get('lastConfirmedAt'),'previous':prior,'status':event,'candidates':candidates,'transitionConfirmed':event=='SWITCH_RESEARCH'}
    history=list(old.get('history') or [])
    if event in ('FIRST','SWITCH_RESEARCH','INVALIDATED','REOBSERVED'):
        history.append({'at':t,'event':event,'from':prior,'to':chosen,'evidence':signal['qualified'].get(chosen,{}).get('evidence',[]) if chosen else ['MARKET_WARNING' if signal['warning'] else 'PRIOR_ANCHOR_LOST' if anchor_lost else 'SUPPORT_LOSS']})
    current['history']=history[-32:];current['historyPruned']=old.get('historyPruned',0)+max(0,len(history)-32)
    return current
def exit_style(s,d):
    if s['warning'] or s['supportLoss']:return 'PROTECT_STRUCTURE_FAILURE'
    if not s['valid']:return 'UNVERIFIED'
    if s['sellPressure'] and s['trends'].get('1h')=='DOWN' and s['trends'].get('15m')=='DOWN':return 'PROTECT_MULTIFRAME_WEAKNESS'
    if s['resistanceFailure'] and (s['weakActivity'] or s['sellPressure']):return 'SHORT_PROFIT_REVIEW_CONTEXT'
    route=d['current'] or d.get('activeRoute')
    if route=='REBOUND':return 'FIRST_RESISTANCE_TIME_REVIEW'
    if route=='PULLBACK':return 'STRUCTURE_TRAIL_REVIEW'
    if route in ('MOMENTUM','BREAKOUT'):return 'BREAKOUT_TRAIL_REVIEW'
    return 'NO_POSITION_ACTION'
def checkpoint(bars,base,t):
    # User correction: KST TODAY, not previous-day cohort.
    # At 00:15 only the first current-day closed 15m bar may qualify.
    # Later current-day high-watermark tracking remains original engine V67/P1.
    now=datetime.datetime.fromtimestamp(t/1000,KST)
    if (now.hour,now.minute)!=(0,15):return None
    cur=[b for b in bars if b.get('end')==t];h=[x for x in base.get('dataHealth',[]) if x.get('tf')=='15m']
    unknown={'status':'UNVERIFIED_TODAY_FIRST_BAR','basis':'KST_CURRENT_DAY'}
    if len(h)!=1 or h[0].get('sourceFresh') is not True or h[0].get('latest') is not True or h[0].get('error') or h[0].get('expected')!=t or base.get('candleEnds',{}).get('15m')!=t or len(cur)!=1:
        return unknown
    b=cur[0]
    if b.get('time')!=t-Q or not all(pos(b.get(k)) for k in ('open','high','low','close','volume','turnover')) or not b['low']<=min(b['open'],b['close'])<=max(b['open'],b['close'])<=b['high'] or ('observedAt' in b and (not num(b['observedAt']) or b['observedAt']>t)):
        return unknown
    peak=(b['high']/b['open']-1)*100
    qualifies=peak>=7-1e-10
    # Original same-day V67 evidence, when available, may only corroborate this reading.
    old=base.get('dailyMover') or {}
    if old.get('verified') is True and (old.get('currentKey')!=now.date().isoformat() or old.get('qualified') is not qualifies or not num(old.get('peakPct')) or not math.isclose(old['peakPct'],peak,rel_tol=1e-9,abs_tol=1e-9)):
        return {**unknown,'reason':'TODAY_ORIGINAL_CROSSCHECK_MISMATCH'}
    return {'status':'TODAY_7PCT_COHORT' if qualifies else 'NOT_IN_TODAY_COHORT','basis':'KST_CURRENT_DAY','peakPct':round(peak,6),'exactLegacyPredicateVerified':False}
def build(source,cache,reports,prior=None):
    t=source['analysisAsOf'];assert type(t) is int and t%Q==0 and source['metrics']['fullCoverage'] is True
    assert cache['savedAt']>=t
    base={x['symbol']:x for x in source['results']};syms=set(base);assert len(base)==len(source['results'])
    v=strict_idx(reports['strategy-v108'],syms,t);ctx=strict_idx(reports['context-v113'],syms,t);w=strict_idx(reports['exit-wave-v93'],syms,t)
    p={k:strict_idx({**reports[stem], 'rows':reports[stem]['profiles']['balanced']['rows']},syms,t) for k,stem in KINDS.items()}
    prior=prior or {};assert not prior or prior['schema']==SCHEMA and prior['asOf']<t
    old=prior.get('symbols',{});state={};out={};counts=collections.Counter();cohorts=collections.Counter();switches=[]
    for sym in sorted(syms):
        b=base[sym];s=classify(b,ctx[sym],w[sym],{k:(p[k][sym],v[sym]['branches'][k]) for k in KINDS},t)
        d=decide(old.get(sym),s,t)
        if d['first'] is not None:state[sym]=d
        counts[d['status']]+=1
        style=exit_style(s,d)
        ck=checkpoint(cache['markets'].get(sym,{}).get('15m',[]),b,t)
        if ck:
            if ck['status']=='TODAY_7PCT_COHORT':ck['pullbackConfirmedResearch']='PULLBACK' in s['qualified']
            cohorts[ck['status']]+=1
        if d['transitionConfirmed']:switches.append({'symbol':sym,'from':d['previous'],'to':d['current'],'at':t})
        # Comparison baselines are research only, not historical strategy changes.
        # Fixed order and pullback-first are compared on identical qualified candidates.
        cands=d['candidates'];fixed=next((x for x in ('REBOUND','MOMENTUM','BREAKOUT','PULLBACK') if x in cands),None)
        pbfirst='PULLBACK' if 'PULLBACK' in cands else fixed
        if cands:counts['FIXED_ROUTE_AVAILABLE']+=1
        if fixed!=d['current']:counts['DYNAMIC_VS_FIXED_DIFFERENT']+=1
        if pbfirst!=d['current']:counts['DYNAMIC_VS_PULLBACK_FIRST_DIFFERENT']+=1
        out[sym]={'route':{k:x for k,x in d.items() if k not in ('history','historyPruned')},'context':{k:s[k] for k in ('valid','warning','supportLoss','resistanceFailure','retest','breakout','defense','sellPressure','weakActivity','trends','support','resistance','price')},'observed':s['observed'],'qualified':s['qualified'],'opposition':s['opposition'],'exitStyle':style,'positionAction':'NO_POSITION_INPUT','checkpoint0015':ck,'comparison':{'fixed':fixed,'pullbackFirst':pbfirst,'dynamic':d['current']}}
    for sym,d in old.items():
        if sym not in syms:state[sym]={**d,'asOf':t,'current':None,'activeRoute':None,'anchor':None,'status':'MARKET_NOT_PRESENT'}
    return {'schema':SCHEMA,'asOf':t,'scope':len(syms),'mode':'RESEARCH_ONLY','counts':dict(counts),'cohorts':dict(cohorts),'switches':switches,'positionInputStatus':'NO_POSITION_INPUT','performanceVerified':False,'rows':out,**SAFE},{'schema':SCHEMA,'asOf':t,'symbols':state}
def write(path,val):
    temp=path.with_suffix('.adaptive.tmp');temp.write_text(json.dumps(val,ensure_ascii=False,separators=(',',':'),allow_nan=False));temp.replace(path)
def main():
    p=argparse.ArgumentParser();p.add_argument('source',type=pathlib.Path);p.add_argument('reports',type=pathlib.Path);p.add_argument('--previous',type=pathlib.Path);p.add_argument('--dry-run',action='store_true');a=p.parse_args()
    rd=lambda path:json.loads(path.read_text())
    data=rd(a.source/'latest.json');cache=rd(a.source/'candles.json')
    names=['strategy-v108','context-v113','exit-wave-v93',*KINDS.values()]
    reports={n:rd(a.reports/(n+'-shadow.json')) for n in names}
    prior=rd(a.previous).get('p1',{}).get('adaptive') if a.previous and a.previous.exists() else None
    result,state=build(data,cache,reports,prior)
    write(a.reports/'adaptive-research.json',result)
    if not a.dry_run:
        target=a.reports/'tracking-state.json';tr=rd(target);assert tr.get('p1',{}).get('asOf')==result['asOf'];tr['p1']['adaptive']=state;write(target,tr)
    print('DARK_ADAPTIVE '+json.dumps({k:result[k] for k in ('asOf','scope','counts','cohorts','switches','positionInputStatus','performanceVerified')},ensure_ascii=False))
if __name__=='__main__':main()
