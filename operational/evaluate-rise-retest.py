"""V108-only historical research audit. Do not calculate legacy grades or fabricate as-of quotes/tape."""
import argparse, collections, importlib.util, json, pathlib, math
def load(path,name):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
KINDS=('PULLBACK','REBOUND','MOMENTUM');STEP=900000;DAY=86400000
RANK={'C':1,'B':2,'BPLUS':3,'A':4}
FAMILIES={'PRICE_STRUCTURE_AND_TRIGGER','VOLUME_AND_TURNOVER'}
HISTORICAL_UNKNOWN={'MARKET_WARNING_OR_UNKNOWN'}
ACT={'DISCOVERED','PREPARING','WATCH_RISK','WATCH_RECLAIM','REVIEW_SHADOW'}
def incr(d,k):d[k]+=1
def contiguous(rows,start,end):return len(rows)==(end-start)//STEP and all(b['time']==start+i*STEP and b['end']==start+(i+1)*STEP for i,b in enumerate(rows))
def future_path(hist,slot,price,plan=None):
    end=slot+4*3600000;a=[b for b in hist if slot<=b['time'] and b['end']<=end]
    if not (price and contiguous(a,slot,end)):return None
    out={'mfePct':100*(max(b['high'] for b in a)/price-1),'maePct':100*(min(b['low'] for b in a)/price-1),'closePct':100*(a[-1]['close']/price-1),'barPath':'NOT_A_FILL'}
    if isinstance(plan,dict) and all(isinstance(plan.get(k),(int,float)) for k in ('stopTrigger','target1')) and 0<plan['stopTrigger']<price<plan['target1']:
        status='NEITHER'
        for b in a:
            stop=b['low']<=plan['stopTrigger'];target=b['high']>=plan['target1']
            if stop or target:status='BOTH_SAME_BAR_UNKNOWN' if stop and target else 'STOP_TOUCH_FIRST' if stop else 'TARGET_TOUCH_FIRST';break
        out['targetStopPath']=status
    return out
def main():
    p=argparse.ArgumentParser();p.add_argument('root',type=pathlib.Path);p.add_argument('input',type=pathlib.Path);p.add_argument('out',type=pathlib.Path);a=p.parse_args()
    v=load(a.root/'server/strategy-research-v108.py','v108');ctx=load(a.root/'server/context-research-v113.py','ctx');g=load(pathlib.Path(__file__).with_name('grade-selection-shadow.py'),'grade')
    data=json.loads(a.input.read_text());s=data['summary'];ix={r['symbol']:r for r in s['cohorts']};outcomes={r['symbol']:r for r in data['outcomes']};start=s['begin'];end=s['dayEnd'];day=s['dayStart'];n=(end-start)//STEP+1
    assert len(data['rows'])==len(ix)*n and data['truncatedChecks']==len(data['rows'])
    grouped={};all_stats={};slotkeys=set()
    for r in data['rows']:
        sym=r['symbol'];slot=r['slot'];assert start<=slot<=end and slot%STEP==0 and (sym,slot) not in slotkeys;slotkeys.add((sym,slot))
        base=r['source'];assert base['marketWarning'] is None and base['initialTicker']['status']=='UNVERIFIED' and base['flow']['tape']['status']=='UNVERIFIED' and 'tier' not in base and 'score' not in base
        sets={}
        for tf,minutes in {'15m':15,'30m':30,'1h':60,'4h':240}.items():
            u=minutes*60000;anchor=(slot+32400000)//u*u-32400000
            sets[tf]=[b for b in data['frames'][sym][tf] if anchor-30*DAY<=b['end']<=anchor][-200:]
            assert not any(b['end']>slot for b in sets[tf])
        h=ctx.window(base,sets,'1h',slot,25);m=ctx.window(base,sets,'15m',slot,9);geom=ctx.geometry(h,m) if h and m else None
        outcome=outcomes[sym];first10=outcome['first10'];before=(first10 is not None and slot<first10) if ix[sym]['cohort']=='WINNER' else slot<end
        ms=grouped.setdefault(sym,{'phases':collections.Counter(),'grades':collections.Counter(),'preGrades':collections.Counter(),'reasons':collections.Counter(),'preReasons':collections.Counter(),'byStrategy':{},'firstSensitive':None,'firstBalanced':None,'firstB':None,'firstBplus':None,'firstPaperReady':None,'firstC':None,'firstRiskPlanNearMiss':None,'transitions':collections.Counter(),'selection':0,'technicalOnly':0,'validDayClose':outcome['dayCloseMatches'],'first10':first10})
        price=sets['15m'][-1]['close'] if sets['15m'] and sets['15m'][-1]['end']==slot else None
        def event(kind,bb,z):
            ev={'slot':slot,'kind':kind,'score':z.get('score'),'grade':z.get('grade'),'price':price,'before10':before,'signals':[x.get('id') for x in bb.get('signals',[])],'hard':z.get('hard',[]),'soft':z.get('soft',[])}
            if price:ev['future4h']=future_path(outcome['history'],slot,price,z.get('plan'))
            return ev
        for k in KINDS:
            prof=r['branches'][k];bb=prof['balanced'];ss=prof['sensitive'];cc=prof['conservative']
            assert all(x['entryAllowed'] is False and x.get('grade') is None and x['legacy'].get('tier') is None and x['legacy'].get('score') is None for x in (bb,ss,cc))
            z=v.evaluate({'globalRisks':[],'legacy':{}},bb,cc,base,sets,k,slot,slot+60000)
            assert z.get('legacyProxy') is None and not z['entryAllowed']
            phase='BALANCED_OBSERVED' if bb['state'] in ACT else 'SENSITIVE_ONLY' if ss['state'] in ACT else 'NO_OBSERVATION'
            hard=set(z.get('hard',[]));soft=set(z.get('soft',[]));families=set(z.get('evidenceFamilies',[]));grade=z.get('grade');core=z.get('coreWindows',{});co=z.get('components',{})
            decision=g.decide(dict(symbol=sym,name=ix[sym]['name'],kind=k,state=bb['state'],grade=grade,score=z.get('score'),phase=phase,families=list(families),hard=list(hard),veto=z.get('executionGates',[]),plan=z.get('plan'),quotePlan=z.get('quotePlan'),corePass=z.get('corePass'),coreKnown=False if core and any(x!='OK' for x in core.values()) else None,flow='UNKNOWN',fullActivity=co.get('activity')==20 if 'activity' in co else None,turnover24h=base['turnover24h'],quoteFresh=False,supportLoss=bool(geom and geom['supportLoss'])))
            assert not decision['entryAllowed'] and not decision['selectionGrade']
            # Diagnostic: isolate unavailable historical market-status evidence. NOT an eligible grade or invented approval.
            technical_reasons=(hard-HISTORICAL_UNKNOWN)|set(g.check_plan(z.get('plan'),k))
            if geom and geom['supportLoss']:technical_reasons.add('CONTEXT_SUPPORT_LOSS')
            if not isinstance(base['turnover24h'],(int,float)) or base['turnover24h']<3e8:technical_reasons.add('ROLLING24H_UNVERIFIED_OR_BELOW')
            if phase!='BALANCED_OBSERVED':technical_reasons.add('BALANCED_NOT_OBSERVED')
            if not FAMILIES<=families:technical_reasons.add('PRICE_AND_ACTIVITY_REQUIRED')
            if grade not in ('BPLUS','A'):technical_reasons.add('GRADE_BELOW_BPLUS')
            tech=not technical_reasons
            diag=ms['byStrategy'].setdefault(k,{'grades':collections.Counter(),'preGrades':collections.Counter(),'phases':collections.Counter(),'reasons':collections.Counter(),'preReasons':collections.Counter(),'preTechnicalOnly':0,'firstB':None,'firstBplus':None,'firstPaperReady':None,'lastGrade':None,'lastSlot':None})
            for d in (ms,diag):
                incr(d['grades'],grade or 'UNRATED');incr(d['phases'],phase)
                if before:incr(d['preGrades'],grade or 'UNRATED')
                if phase=='BALANCED_OBSERVED':
                    d['reasons'].update(hard-HISTORICAL_UNKNOWN)
                    if before:d['preReasons'].update(hard-HISTORICAL_UNKNOWN)
            if diag['lastSlot']==slot-STEP and grade in RANK and diag['lastGrade'] in RANK and RANK[grade]>RANK[diag['lastGrade']]:incr(ms['transitions'],diag['lastGrade']+'->'+grade)
            diag['lastGrade']=grade;diag['lastSlot']=slot
            if tech:
                ms['technicalOnly']+=1
                if before:diag['preTechnicalOnly']+=1
                if ms['firstPaperReady'] is None:ms['firstPaperReady']=event(k,bb,z)
                if diag['firstPaperReady'] is None:diag['firstPaperReady']=event(k,bb,z)
            if phase in ('SENSITIVE_ONLY','BALANCED_OBSERVED') and ms['firstSensitive'] is None and ss['state'] in ACT:ms['firstSensitive']=event(k,bb,z)
            if phase=='BALANCED_OBSERVED' and ms['firstBalanced'] is None:ms['firstBalanced']=event(k,bb,z)
            for key,wanted in [('firstC','C'),('firstB','B'),('firstBplus','BPLUS')]:
                if grade==wanted:
                    if ms[key] is None:ms[key]=event(k,bb,z)
                    if key in diag and diag[key] is None:diag[key]=event(k,bb,z)
            if phase=='BALANCED_OBSERVED' and grade in ('B','BPLUS') and ms['firstRiskPlanNearMiss'] is None and {'NET_RR_BELOW_1_5','NO_STRUCTURAL_PLAN'}&hard:ms['firstRiskPlanNearMiss']=event(k,bb,z)
    # Remove sequential scratch state and aggregate cohort stratified results.
    for sym,m in grouped.items():
        for k,d in m['byStrategy'].items():d.pop('lastGrade');d.pop('lastSlot')
    for cohort in ('WINNER','CONTROL'):
        rs=[m for sym,m in grouped.items() if ix[sym]['cohort']==cohort];co={'markets':len(rs),'dayCloseMatches':sum(m['validDayClose'] for m in rs),'slotsPerMarket':n,'grades':collections.Counter(),'preGrades':collections.Counter(),'phases':collections.Counter(),'preReasons':collections.Counter(),'transitions':collections.Counter(),'technicalOnlyRows':sum(m['technicalOnly'] for m in rs),'selectionRows':0}
        for m in rs:
            for k in ('grades','preGrades','phases','preReasons','transitions'):co[k].update(m[k])
        for k in ('firstSensitive','firstBalanced','firstB','firstBplus','firstPaperReady'):
            co[k+'Markets']=sum(m[k] is not None for m in rs)
            co[k+'Before10Markets']=sum(m[k] is not None and m[k]['before10'] and m['validDayClose'] for m in rs)
        co['BOrBplusBefore10Markets']=sum(m['validDayClose'] and any(m[k] and m[k]['before10'] for k in ('firstB','firstBplus')) for m in rs)
        all_stats[cohort]=co
    result={'schema':'dark-v108-rise-retrospective-v1','dateKst':'2026-12-21','legacyScannerUsed':False,'originalV108Unchanged':True,'scope':len(ix),'observations':len(data['rows']),'branchRows':len(data['rows'])*3,'futureExcludedChecks':data['truncatedChecks'],'cohorts':all_stats,'symbols':[dict(**ix[sym],**m) for sym,m in grouped.items()],'limitations':['Outcome-selected cohort; not prospective precision/recall or strategy profitability.','Historical warnings, ticker and trade tape unavailable: actual A/B+ eligibility cannot be verified.','Technical-only row removes UNKNOWN historical warning from diagnostic reason set only; actual decision always blocked.','Control returns abs<=3% at day close; not false positive label, intraday moves possible.','Future 4h path relative to signal close; not executable fill or PnL.'],'ordersEnabled':False,'alertsEnabled':False,'productionPublished':False}
    a.out.write_text(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False))
    compact={k:v for k,v in result.items() if k!='symbols'}
    compact['symbols']=[{k:x.get(k) for k in ('symbol','name','cohort','pct','turnover','validDayClose','first10','firstSensitive','firstBalanced','firstB','firstBplus','firstPaperReady','technicalOnly','transitions')} for x in result['symbols']]
    print('DARK_RISE_RETEST '+json.dumps(compact,ensure_ascii=False,separators=(',',':'),allow_nan=False))
if __name__=='__main__':main()
