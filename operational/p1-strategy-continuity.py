"""P1 research overlay. Grade/entry/report source are immutable. No network or orders."""
import argparse, collections, copy, datetime, json, math, pathlib
STEP=900000
RANK={'C':1,'B':2,'BPLUS':3,'A':4}
KINDS={'PULLBACK':'pullback-v901','REBOUND':'rebound-v911','MOMENTUM':'momentum-v92'}
DISC={'DISCOVERED','PREPARING','WATCH_RECLAIM','WATCH_RISK','REVIEW_SHADOW','READY','WATCH'}
GOOD={'OK','QUALIFIED','RECOVERED'}
SCHEMA='dark-p1-research-v1'
def finite(x):return type(x) in (float,int) and math.isfinite(x)
def grade_ok(g,s):return finite(s) and g in RANK and {'C':50<=s<65,'B':65<=s<75,'BPLUS':75<=s<80,'A':80<=s<=100}[g]
def checked(report,slot):
    assert report['asOf']==slot and report['ordersEnabled'] is False and report['alertsEnabled'] is False
    return report
def index(rows,symbols):
    out={r['symbol']:r for r in rows};assert len(out)==len(rows)==len(symbols) and set(out)==symbols
    return out
def signal_ids(row):return sorted({str(s['id']) for s in row.get('signals',[]) if isinstance(s,dict) and isinstance(s.get('id'),str)})[:12]
def safe_plan(p):
    if not isinstance(p,dict):return None
    keys=('referenceEntry','stopTrigger','stopLimit','target1','netRR','plannedLossPct','plannedGainPct')
    if not all(finite(p.get(k)) for k in keys) or not 0<p['stopLimit']<p['stopTrigger']<p['referenceEntry']<p['target1'] or p.get('stopQuantityPct')!=100:return None
    return {**{k:p[k] for k in keys},'stopQuantityPct':100}
def branch_grade(b,base):
    # Preserve V108's research scores, but don't label incomplete evidence as current valid.
    g=b.get('grade');score=b.get('score')
    windows=b.get('coreWindows') or {}
    if base.get('dataStatus')=='INVALID' or not windows or any(x!='OK' for x in windows.values()) or not grade_ok(g,score) or len(set(b.get('evidenceFamilies') or []))<2:return None
    return g
def lifecycle(old,g,verified_no_setup,slot,hard,observed):
    old=old or {};first=old.get('firstGrade');last=old.get('lastConfirmedGrade');lastat=old.get('lastConfirmedAt')
    current=copy.deepcopy(old);event='UNVERIFIED'
    if g in RANK:
        if first is None:first=g;current['firstAt']=slot
        if old.get('lastObservationAt')==slot-STEP and old.get('currentGrade') in RANK:
            prev=old['currentGrade'];event='UPGRADE' if RANK[g]>RANK[prev] else 'DOWNGRADE' if RANK[g]<RANK[prev] else 'UNCHANGED'
        else:event='FIRST' if last is None else 'REOBSERVED'
        last=g;lastat=slot
    elif verified_no_setup:
        event='INVALIDATED' if old.get('currentGrade') in RANK else 'NO_SETUP'
    elif observed:event='OBSERVATION_UNRATED'
    current.update(firstGrade=first,lastConfirmedGrade=last,lastConfirmedAt=lastat,currentGrade=g,lastObservationAt=slot,status=event,hard=hard)
    if event in ('FIRST','UPGRADE','DOWNGRADE','INVALIDATED','REOBSERVED'):
        history=list(old.get('history',[]));history.append({'at':slot,'event':event,'from':old.get('currentGrade'),'to':g})
        current['history']=history[-32:];current['historyPruned']=old.get('historyPruned',0)+max(0,len(history)-32)
    return current,event
def current_special(base,slot):
    good=base.get('dataStatus') in GOOD
    surge=base.get('surge') or {};day=base.get('dailyMover') or {};vol=base.get('volatility') or {}
    div=[]
    if good:
        for x in base.get('divergences') or []:
            if x.get('confirmed') is True and x.get('tf') in ('15m','1h','4h') and x.get('side') in ('bull','bear') and type(x.get('time')) is int and x['time']<slot:
                div.append({k:x.get(k) for k in ('tf','side','kind','macdAgree','time')})
    # Source flags are not new recommendations. 00:15 is a checkpoint, not a new unapproved predicate.
    special={'day7':'UNVERIFIED','surgeStage':None,'volatility':'UNVERIFIED','divergences':div[-6:]}
    if good and day.get('verified') is True:
        special['day7']='OBSERVED' if base.get('day7History') is True and day.get('qualified') is True else 'NOT_OBSERVED'
        if special['day7']=='OBSERVED':
            special.update(day7State=base.get('day7PatternState'),surgeStage=surge.get('stage'),surgeTrigger=surge.get('trigger') is True,surgeChasing=surge.get('chasing') is True)
    if good and vol.get('verified') is True:
        special['volatility']=vol['direction'] if vol.get('expanded') is True and vol.get('direction') in ('UP','DOWN') else 'NOT_EXPANDED'
        special['volatilityMethod']='ORIGINAL_INTRADAY_VS_PRIOR_FULL_DAY'
    return special
def build(source,reports,previous=None):
    slot=source['analysisAsOf'];assert type(slot) is int and slot%STEP==0 and source['status'] in ('OK','PARTIAL') and source['metrics']['fullCoverage'] is True
    base={r['symbol']:r for r in source['results']};symbols=set(base);assert len(base)==len(source['results'])
    strat=index(checked(reports['strategy-v108-shadow.json'],slot)['rows'],symbols)
    profiles={}
    for kind,stem in KINDS.items():
        p=checked(reports[stem+'-shadow.json'],slot)['profiles']
        profiles[kind]={name:index(p[name]['rows'],symbols) for name in ('sensitive','balanced')}
    ctx=index(checked(reports['context-v113-shadow.json'],slot)['rows'],symbols)
    wave=index(checked(reports['wave-watch-v114-shadow.json'],slot)['rows'],symbols)
    previous=previous or {};assert not previous or previous.get('schema')==SCHEMA
    if previous and previous['asOf']>=slot:raise ValueError('duplicate or older P1 cutoff')
    old=previous.get('branches',{});state={};rows={};counts=collections.Counter();watch={};promotions=[];status_changes=[];primary={}
    for sym in sorted(symbols):
        r=base[sym];branches={};eligible=[];special=current_special(r,slot)
        for k in KINDS:
            b=strat[sym]['branches'][k];assert b['entryAllowed'] is False
            a=profiles[k]['sensitive'][sym];c=profiles[k]['balanced'][sym];assert a['entryAllowed'] is False and c['entryAllowed'] is False
            gs=branch_grade(b,r)
            key=sym+'|'+k
            observed=a['state'] in DISC or c['state'] in DISC
            # Balanced-only candidates must never be excluded by the earlier sensitive pass.
            phase='BALANCED_OBSERVED' if c['state'] in DISC else 'SENSITIVE_ONLY' if a['state'] in DISC else 'NO_OBSERVATION'
            if r.get('dataStatus')=='INVALID':phase='DATA_UNVERIFIED'
            hard=[str(x) for x in b.get('hard',[])][:12]
            # No downgrade inferred merely from missing data, stale quotes, or a missing grade.
            verified_no_setup=r.get('dataStatus') in GOOD and c['state']=='NO_SETUP' and all(v.get('reason')=='OK' for v in c.get('frameDiagnostics',{}).values()) and bool(c.get('frameDiagnostics'))
            rec,event=lifecycle(old.get(key),gs,verified_no_setup,slot,hard,observed)
            if rec.get('firstGrade') is not None:state[key]=rec
            if event in ('UPGRADE','DOWNGRADE','INVALIDATED'):status_changes.append({'symbol':sym,'kind':k,'event':event,'from':old.get(key,{}).get('currentGrade'),'to':gs})
            if event=='UPGRADE':promotions.append({'symbol':sym,'kind':k,'from':old[key]['currentGrade'],'to':gs})
            counts[phase]+=1
            if gs in ('B','BPLUS'):
                counts['TRACK_'+gs]+=1
                # B+ first, B only when unresolved evidence warrants observation. Cap is previous pilot budget.
                if gs=='BPLUS' or hard or b.get('executionGates') or 'FLOW_UNVERIFIED' in b.get('soft',[]):
                    t=watch.setdefault(sym,{'symbol':sym,'grade':gs,'strategies':[],'turnover24h':r.get('turnover24h')})
                    if RANK[gs]>RANK[t['grade']]:t['grade']=gs
                    t['strategies'].append(k)
            # Demonstrate independent risk review without modifying the original score/grade.
            fam=list(dict.fromkeys(b.get('evidenceFamilies',[])));plan=safe_plan(b.get('plan'))
            veto=list(dict.fromkeys(hard+list(b.get('executionGates',[]))))
            if gs and len(fam)<(3 if gs=='A' else 2):veto.append('INDEPENDENT_EVIDENCE_INSUFFICIENT')
            if gs and not plan:veto.append('PLAN_MISSING_OR_INVALID')
            if gs and b.get('corePass') is not True:veto.append('CORE_NOT_PASSED')
            if gs and not b.get('quoteFreshAtReport'):veto.append('QUOTE_NOT_FRESH')
            if gs and not veto and gs in ('A','BPLUS') and phase=='BALANCED_OBSERVED':eligible.append(k)
            branches[k]={'sensitive':a['state'],'balanced':c['state'],'phase':phase,'sensitiveSignals':signal_ids(a),'balancedSignals':signal_ids(c),'firstGrade':rec.get('firstGrade'),'currentGrade':gs,'lastConfirmedGrade':rec.get('lastConfirmedGrade'),'lastConfirmedAt':rec.get('lastConfirmedAt'),'transition':event,'families':fam,'riskVeto':veto[:8],'plan':plan if gs else None,'entryAllowed':False}
        # Latest r9: don't assign primary by grade alone or invent a transition. Preserve both when ambiguous.
        prior=(previous.get('primary') or {}).get(sym,{})
        chosen=eligible[0] if len(eligible)==1 else None
        cur={'current':chosen,'candidates':eligible,'status':'RESEARCH_SINGLE' if chosen else 'AMBIGUOUS' if eligible else 'NO_ELIGIBLE_RESEARCH_BRANCH','previous':prior.get('current'),'changedAt':slot if chosen and chosen!=prior.get('current') else prior.get('changedAt'),'transitionConfirmed':False}
        if chosen or prior.get('current') or eligible:primary[sym]=cur
        x=ctx[sym];g=x.get('geometry') or {};w=wave[sym]
        rows[sym]={'branches':branches,'special':special,'primary':cur,'context':{'structureStatus':x.get('structureStatus'),'support':g.get('support'),'resistance':g.get('resistance'),'retest':g.get('retest'),'reclaim':g.get('reclaim'),'supportLoss':g.get('supportLoss'),'breakout':g.get('breakout'),'wave1h':(w.get('frames') or {}).get('1h',{}).get('status'),'wave4h':(w.get('frames') or {}).get('4h',{}).get('status')}}
    # Retain previous keys even if listing disappears; current grade must be unknown.
    for k,v in old.items():
        if k not in state and k.split('|')[0] not in symbols:state[k]={**v,'currentGrade':None,'status':'MARKET_NOT_PRESENT','lastObservationAt':slot}
    watchlist=sorted(watch.values(),key=lambda x:(-RANK[x['grade']],-(x['turnover24h'] if finite(x['turnover24h']) else -1),x['symbol']))
    # One user-specified 3억 priority and prior pilot max 10. No arbitrary filling, no separate grade.
    selected=[x for x in watchlist if finite(x['turnover24h']) and x['turnover24h']>=300000000][:10]
    kst=datetime.datetime.fromtimestamp(slot/1000,datetime.timezone(datetime.timedelta(hours=9)))
    result={'schema':SCHEMA,'asOf':slot,'mode':'RESEARCH_ONLY','ordersEnabled':False,'alertsEnabled':False,'entryOverride':False,'gradeOverride':False,'scope':len(symbols),'counts':dict(counts),'watchCandidates':watchlist,'watchSelected':selected,'promotions':promotions,'statusChanges':status_changes,'checkpoint0015':'DEFINITION_UNVERIFIED_REVIEW' if (kst.hour,kst.minute)==(0,15) else 'NOT_SLOT','rows':rows,'externalSkills':{'tradingAgents':'LOCAL_SEPARATE_RISK_CHECK','tradingView':'LOCAL_CONFIRMED_BAR_AND_LEVELS_EXTERNAL_NOT_CONNECTED','dayTrader':'LOCAL_PLAN_AND_PATH_AUDIT_NO_BROKER'},'fullStrategySwitchVerified':False}
    return result,{'schema':SCHEMA,'asOf':slot,'branches':state,'primary':primary,'observationHistory':previous.get('observationHistory',[])[-32:]}
def main():
    p=argparse.ArgumentParser();p.add_argument('source',type=pathlib.Path);p.add_argument('reports',type=pathlib.Path);p.add_argument('--previous',type=pathlib.Path);a=p.parse_args()
    data=json.loads((a.source/'latest.json').read_text());names=['strategy-v108','context-v113','wave-watch-v114',*KINDS.values()]
    reports={n+'-shadow.json':json.loads((a.reports/(n+'-shadow.json')).read_text()) for n in names}
    prior=json.loads(a.previous.read_text()).get('p1') if a.previous and a.previous.exists() else None
    report,state=build(data,reports,prior);tracking=a.reports/'tracking-state.json';t=json.loads(tracking.read_text());assert t['asOf']==report['asOf'];t['p1']=state
    for path,val in [(a.reports/'p1-strategy-research.json',report),(tracking,t)]:
        temp=path.with_suffix('.p1.tmp');temp.write_text(json.dumps(val,ensure_ascii=False,allow_nan=False,separators=(',',':')));temp.replace(path)
    print(json.dumps({'scope':report['scope'],'counts':report['counts'],'watch':len(report['watchCandidates']),'selected':len(report['watchSelected']),'promotions':len(report['promotions'])},ensure_ascii=False))
if __name__=='__main__':main()
