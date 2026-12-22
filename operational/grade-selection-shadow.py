"""Candidate only. Preserve V108 scores; separate scan grade from independent selection and execution.
No network, orders, alerts, or production writes. Missing evidence never becomes positive.
"""
import argparse, collections, json, math, pathlib
KINDS=('PULLBACK','REBOUND','MOMENTUM')
P='PRICE_STRUCTURE_AND_TRIGGER'; V='VOLUME_AND_TURNOVER'; F='VERIFIED_EXECUTED_BUY_PRESSURE'
FAMILIES={P,V,F}
ACTIVE={'PREPARING','DISCOVERED','WATCH_RISK','WATCH_RECLAIM','REVIEW_SHADOW'}
def finite(x):return type(x) in (int,float) and math.isfinite(x)
def score_grade(s):
    if not finite(s) or not 50<=s<=100:return None
    return 'A' if s>=80 else 'BPLUS' if s>=75 else 'B' if s>=65 else 'C'
def check_plan(plan,kind):
    if not isinstance(plan,dict):return ['PLAN_UNVERIFIED']
    keys=('referenceEntry','stopTrigger','stopLimit','target1','netRR','plannedLossPct','plannedGainPct')
    if not all(finite(plan.get(k)) for k in keys) or not 0<plan['stopLimit']<plan['stopTrigger']<plan['referenceEntry']<plan['target1'] or plan.get('stopQuantityPct')!=100:return ['PLAN_INVALID']
    out=[]
    if plan['netRR']<1.5 or plan['plannedGainPct']<=0:out.append('NET_RR_BELOW_1_5')
    cap=4 if kind=='MOMENTUM' else 5
    lo=.4 if kind=='MOMENTUM' else .6
    # Preserve source price calculation; verify independently when the assumed entry is available.
    e=plan.get('assumedEntryWithSlip'); e=e if finite(e) and e>0 else None
    if not 0<plan['plannedLossPct']<=cap:out.append('NET_LOSS_OUTSIDE_CAP')
    if e is not None and not lo<=100*(e-plan['stopLimit'])/e<=cap:out.append('STOP_DISTANCE_OUTSIDE_EXISTING_RANGE')
    if plan['plannedLossPct']<=0 or not math.isclose(plan['plannedGainPct']/plan['plannedLossPct'],plan['netRR'],rel_tol=1e-7,abs_tol=1e-7):out.append('PLAN_RR_INCONSISTENT')
    return out
def decide(x):
    g=x.get('grade');score=x.get('score');kind=x['kind'];hard=set(x.get('hard') or []);actual=set(x.get('veto') or [])
    families=set(x.get('families') or []) & FAMILIES;why=set();pending=set()
    raw=g if g==score_grade(score) else None
    observed=x.get('phase') in ('BALANCED_OBSERVED','SENSITIVE_ONLY')
    out={'symbol':x['symbol'],'name':x.get('name'), 'kind':kind,'sourceGrade':g,'sourceScore':score,'observationGrade':raw,'firstGrade':x.get('firstGrade'),'lastConfirmedGrade':x.get('lastConfirmedGrade'),'selectionGrade':None,'phase':x.get('phase'),'families':sorted(families),'status':'NO_SETUP','reasons':[],'entryAllowed':False,'ordersEnabled':False,'alertsEnabled':False}
    if x.get('phase')=='DATA_UNVERIFIED' or x.get('coreKnown') is False:
        out.update(status='DATA_UNVERIFIED',reasons=sorted({'CORE_DATA_UNVERIFIED'}|hard|actual));return out
    if not raw:
        status='SEPARATE_MARKET' if x.get('state')=='SEPARATE_MARKET' else 'DATA_UNVERIFIED' if x.get('state')=='UNVERIFIED' else 'RISK_BLOCKED' if x.get('state')=='BLOCKED' else 'OBSERVATION_UNRATED' if observed else 'NO_SETUP'
        out.update(status=status,reasons=sorted(hard|actual) or (['SCORE_OR_EVIDENCE_UNVERIFIED'] if observed or status=='DATA_UNVERIFIED' else []));return out
    if len(families)<2 or raw=='A' and len(families)<3:
        out.update(status='DATA_UNVERIFIED',reasons=['INDEPENDENT_EVIDENCE_INSUFFICIENT']);return out
    # Distinguish actionable risk from temporarily missing execution evidence. Never clear original gates.
    why.update(hard);why.update(check_plan(x.get('plan'),kind))
    why.update(v for v in actual if v not in ('QUOTE_UNVERIFIED_AT_REPORT','QUOTE_NOT_FRESH','FLOW_UNVERIFIED'))
    if x.get('supportLoss') is True:why.add('CONTEXT_SUPPORT_LOSS')
    if x.get('flow')=='SELL':why.add('VERIFIED_SELL_PRESSURE')
    if raw in ('A','BPLUS'):
        if not {P,V}<=families:why.add('PRICE_AND_ACTIVITY_REQUIRED')
        if kind!='PULLBACK' and x.get('fullActivity') is False:why.add('STRICT_ACTIVITY_REQUIRED')
        if raw=='A' and (F not in families or x.get('flow')!='BUY' or x.get('fullActivity') is False):why.add('A_STRICT_EVIDENCE_REQUIRED')
        if x.get('phase')!='BALANCED_OBSERVED':pending.add('BALANCED_CONFIRMATION_REQUIRED')
        if x.get('corePass') is not True:why.add('ORIGINAL_CORE_NOT_PASSED')
        if not finite(x.get('turnover24h')) or x['turnover24h']<300000000:pending.add('ROLLING_24H_LIQUIDITY_BELOW_OR_UNKNOWN')
        if x.get('quoteFresh') is not True or {'QUOTE_NOT_FRESH','QUOTE_UNVERIFIED_AT_REPORT'}&actual:pending.add('FRESH_QUOTE_REQUIRED')
        if x.get('quotePlan') is None:pending.add('QUOTE_PLAN_UNVERIFIED')
        else:why.update('QUOTE_'+r for r in check_plan(x['quotePlan'],kind))
        if x.get('flow') not in ('BUY','NEUTRAL'):pending.add('ACTUAL_FLOW_VERIFICATION_REQUIRED')
        if x.get('fullActivity') is None:pending.add('ACTIVITY_DETAIL_UNVERIFIED')
    if why:status='RISK_BLOCKED'
    elif raw=='C':status='C_OBSERVE'
    elif raw=='B':status='B_WATCH'
    elif pending:status=raw+'_CONFIRMATION_PENDING'
    else:status=raw+'_REVIEW_SHADOW';out['selectionGrade']=raw
    out.update(status=status,reasons=sorted(why|pending))
    return out
def feed_inputs(feed):
    for r in feed['rows']:
        for b in r['branches']:
            q=b.get('research') or {};fam=q.get('families') or [];veto=q.get('riskVeto') or []
            yield dict(symbol=r['symbol'],name=r.get('name'),kind=b['kind'],state=b.get('state'),grade=b.get('grade'),score=b.get('score'),firstGrade=q.get('firstGrade'),lastConfirmedGrade=q.get('lastConfirmedGrade'),phase=q.get('phase'),families=fam,hard=b.get('hard') or [],veto=veto,plan=q.get('plan'),quotePlan=None,corePass=False if 'CORE_NOT_PASSED' in veto or b.get('hard') else None,coreKnown=False if r.get('dataStatus')=='INVALID' else None,flow='SELL' if 'VERIFIED_SELL_PRESSURE' in veto else 'BUY' if F in fam else 'UNKNOWN',fullActivity=None,turnover24h=r.get('turnover24h'),quoteFresh=r.get('quoteStatus')=='FRESH' and 'QUOTE_NOT_FRESH' not in veto,supportLoss=(r.get('structure') or {}).get('supportLoss'))
def full_inputs(source,reports):
    slot=source['analysisAsOf']; strat=reports['strategy-v108-shadow.json'];ctx=reports['context-v113-shadow.json'];p1=reports['p1-strategy-research.json']
    assert strat['asOf']==ctx['asOf']==p1['asOf']==slot and source['metrics']['fullCoverage']
    assert all(z['ordersEnabled'] is False and z['alertsEnabled'] is False for z in (strat,ctx,p1))
    base={r['symbol']:r for r in source['results']}; c={r['symbol']:r for r in ctx['rows']};assert set(base)==set(c)==set(p1['rows'])=={r['symbol'] for r in strat['rows']}
    for r in strat['rows']:
        sym=r['symbol'];a=base[sym]
        for k,b in r['branches'].items():
            q=p1['rows'][sym]['branches'][k];fam=b.get('evidenceFamilies') or [];soft=b.get('soft') or [];hard=b.get('hard') or []
            flow='SELL' if 'VERIFIED_SELL_PRESSURE' in hard else 'BUY' if F in fam else 'NEUTRAL' if 'FLOW_NOT_BUY_DOMINANT' in soft and 'FLOW_UNVERIFIED' not in soft else 'UNKNOWN'
            co=b.get('components',{});full=co.get('activity')==20 if 'activity' in co else None
            core=b.get('coreWindows',{});coreknown=False if a.get('dataStatus')=='INVALID' or core and any(v!='OK' for v in core.values()) else None
            yield dict(symbol=sym,name=r.get('koreanName'),kind=k,state=b.get('state'),grade=b.get('grade'),score=b.get('score'),firstGrade=q.get('firstGrade'),lastConfirmedGrade=q.get('lastConfirmedGrade'),phase=q.get('phase'),families=fam,hard=hard,veto=list(set((q.get('riskVeto') or [])+(b.get('executionGates') or []))),plan=b.get('plan'),quotePlan=b.get('quotePlan'),corePass=b.get('corePass'),coreKnown=coreknown,flow=flow,fullActivity=full,turnover24h=a.get('turnover24h'),quoteFresh=b.get('quoteFreshAtReport'),supportLoss=(c[sym].get('geometry') or {}).get('supportLoss'))
def summarize(rows,meta):
    counts=collections.Counter(r['status'] for r in rows)
    # Retain only compact rated examples; no raw candles or trade records.
    rated=[r for r in rows if r['sourceGrade'] in ('A','BPLUS','B','C')]
    by={}
    for kind in KINDS:
        rs=[r for r in rows if r['kind']==kind]
        by[kind]={'grades':dict(collections.Counter(r['sourceGrade'] or 'UNRATED' for r in rs)),'status':dict(collections.Counter(r['status'] for r in rs)),'phase':dict(collections.Counter(r['phase'] or 'UNKNOWN' for r in rs)),'reasonCounts':dict(collections.Counter(x for r in rs for x in r['reasons']))}
    return {**meta,'schema':'dark-grade-selection-shadow-v1','scope':len({r['symbol'] for r in rows}),'branchRows':len(rows),'statusCounts':dict(counts),'byStrategy':by,'ratedCount':len(rated),'ratedExamples':rated[:40],'selectionGrades':dict(collections.Counter(r['selectionGrade'] for r in rows if r['selectionGrade'])),'ordersEnabled':False,'alertsEnabled':False,'entryAllowed':False,'productionPublished':False}
def main():
    p=argparse.ArgumentParser();p.add_argument('--feed',type=pathlib.Path);p.add_argument('--source',type=pathlib.Path);p.add_argument('--reports',type=pathlib.Path);p.add_argument('--out',type=pathlib.Path,required=True);a=p.parse_args()
    read=lambda f:json.loads(f.read_text())
    if a.feed:
        feed=read(a.feed);assert feed['schema']=='dark-live-operational-v1' and feed['ordersEnabled'] is False and feed['alertsEnabled'] is False
        assert feed['fullMarketAnalysis'] and feed['detailScope']==len(feed['rows'])
        assert len({r['symbol'] for r in feed['rows']})==len(feed['rows'])
        assert all({b['kind'] for b in r['branches']}==set(KINDS) and len(r['branches'])==3 for r in feed['rows'])
        inp=feed_inputs(feed);meta={'provenance':'PUBLISHED_ACTUAL_SEARCH_REPORT_NOT_RAW_REPLAY','asOf':feed['asOf'],'priorRunId':feed['runId'],'liveExchangeCalls':0}
    else:
        source=read(a.source/'latest.json');reports={n:read(a.reports/n) for n in ('strategy-v108-shadow.json','context-v113-shadow.json','p1-strategy-research.json')};inp=full_inputs(source,reports);meta={'provenance':'RAW_SCANNER_REPORT_CANDIDATE_OVERLAY','asOf':source['analysisAsOf'],'sourceStatus':source['status'],'scannerRequests':source['metrics']['requests'],'scannerErrors':source['metrics']['requestErrors'],'flowVerified':source['flowVerified'] if 'flowVerified' in source else source['metrics'].get('flowVerified')}
    result=summarize([decide(x) for x in inp],meta);a.out.write_text(json.dumps(result,ensure_ascii=False,indent=2));print('DARK_GRADE_SELECTION '+json.dumps(result,ensure_ascii=False,separators=(',',':')))
if __name__=='__main__':main()
