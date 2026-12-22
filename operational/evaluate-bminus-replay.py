"""Fixed 10 winner and 5 control current-strategy retest. B+ retired from new labels; old gate unchanged."""
import argparse,collections,importlib.util,json,pathlib,math
def load(path,name):
    s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
STEP=900000;DAY=86400000;KINDS=('PULLBACK','REBOUND','MOMENTUM');ACT={'DISCOVERED','PREPARING','WATCH_RISK','WATCH_RECLAIM','REVIEW_SHADOW'}
def main():
    p=argparse.ArgumentParser();p.add_argument('root',type=pathlib.Path);p.add_argument('input',type=pathlib.Path);p.add_argument('out',type=pathlib.Path);a=p.parse_args()
    v=load(a.root/'server/strategy-research-v108.py','v108');ctx=load(a.root/'server/context-research-v113.py','ctx');g=load(pathlib.Path(__file__).with_name('grade-selection-shadow.py'),'grade');b=load(pathlib.Path(__file__).with_name('bminus-watch-shadow.py'),'watch')
    data=json.loads(a.input.read_text());s=data['summary'];ix={r['symbol']:r for r in s['cohorts']};outs={r['symbol']:r for r in data['outcomes']}
    n=(s['dayEnd']-s['begin'])//STEP+1;assert len(data['rows'])==len(ix)*n and data['truncatedChecks']==len(data['rows'])
    stats={};seen=set();thresholds=(1.0,1.15)
    for r in data['rows']:
        sym=r['symbol'];slot=r['slot'];assert (sym,slot) not in seen;seen.add((sym,slot));base=r['source'];assert base['marketWarning'] is None and base['initialTicker']['status']=='UNVERIFIED' and base['flow']['tape']['status']=='UNVERIFIED' and 'tier' not in base
        sets={}
        for tf,u in {'15m':STEP,'30m':2*STEP,'1h':4*STEP,'4h':16*STEP}.items():
            end=(slot+32400000)//u*u-32400000;sets[tf]=[x for x in data['frames'][sym][tf] if end-30*DAY<=x['end']<=end][-200:];assert all(x['end']<=slot for x in sets[tf])
        h=ctx.window(base,sets,'1h',slot,25);m=ctx.window(base,sets,'15m',slot,9);geom=ctx.geometry(h,m) if h and m else None;loss=bool(geom and geom['supportLoss'])
        o=outs[sym];before=slot<o['first10'] if ix[sym]['cohort']=='WINNER' and o['first10'] else (slot<s['dayEnd'] if ix[sym]['cohort']=='CONTROL' else False)
        ms=stats.setdefault(sym,{'name':ix[sym]['name'],'cohort':ix[sym]['cohort'],'pct':ix[sym]['pct'],'first10':o['first10'],'validDayClose':o['dayCloseMatches'],'firstFormalB':None,'firstFormalA':None,'policies':{str(t):{'counts':collections.Counter(),'preCounts':collections.Counter(),'firstBminus':None,'firstB':None,'firstA':None,'reviews':0,'preBminusReasons':collections.Counter(),'byStrategy':collections.Counter(),'prior':{},'transitions':collections.Counter()} for t in thresholds}})
        for k in KINDS:
            prof=r['branches'][k];bb=prof['balanced'];ss=prof['sensitive'];cc=prof['conservative']
            assert all(x['entryAllowed'] is False and x['legacy'].get('tier') is None for x in (bb,ss,cc))
            z=v.evaluate({'globalRisks':[],'legacy':{}},bb,cc,base,sets,k,slot,slot+60000);assert not z['entryAllowed'] and z.get('legacyProxy') is None
            phase='BALANCED_OBSERVED' if bb['state'] in ACT else 'SENSITIVE_ONLY' if ss['state'] in ACT else 'NO_OBSERVATION'
            core=z.get('coreWindows',{});co=z.get('components',{})
            d=g.decide(dict(symbol=sym,kind=k,state=bb['state'],grade=z.get('grade'),score=z.get('score'),phase=phase,families=z.get('evidenceFamilies',[]),hard=z.get('hard',[]),veto=z.get('executionGates',[]),plan=z.get('plan'),quotePlan=z.get('quotePlan'),corePass=z.get('corePass'),coreKnown=False if core and any(x!='OK' for x in core.values()) else None,flow='UNKNOWN',fullActivity=co.get('activity')==20 if 'activity' in co else None,turnover24h=base['turnover24h'],quoteFresh=False,supportLoss=loss))
            assert not d['entryAllowed']
            for t in thresholds:
                q=ms['policies'][str(t)];w=b.decide_watch(base,sets,bb,k,slot,loss,t);x=b.map_grade(z,d,w);name=x['grade'] or 'UNRATED'
                assert name in ('A','B','BMINUS','C','UNRATED') and not x['entryAllowed'] and not x['ordersEnabled'] and not x['alertsEnabled']
                q['counts'][name]+=1
                if before:q['preCounts'][name]+=1
                if x['review']:q['reviews']+=1
                if name=='BMINUS':q['byStrategy'][k]+=1
                elif before and bb['state'] in ACT and name not in ('A','B'):q['preBminusReasons'].update(w['reasons'])
                first={'BMINUS':'firstBminus','B':'firstB','A':'firstA'}.get(name)
                if first and q[first] is None:
                    q[first]={'slot':slot,'kind':k,'before10':before,'score':x['score'],'activity':w['activity'],'warningsUnknown':w['historicalWarningUnknown'],'review':x['review'],'sourceHard':z.get('hard',[])}
                old=q['prior'].get(k)
                if old and old['slot']==slot-STEP and old['grade']=='BMINUS' and name=='B':q['transitions']['BMINUS_TO_B_ADJACENT']+=1
                q['prior'][k]={'slot':slot,'grade':name}
    aggregate={}
    for cohort in ('WINNER','CONTROL'):
        rr=[x for x in stats.values() if x['cohort']==cohort];aggregate[cohort]={}
        for t in thresholds:
            k=str(t);qs=[x['policies'][k] for x in rr];d={'markets':len(rr),'validDayClose':sum(x['validDayClose'] for x in rr),'counts':collections.Counter(),'preCounts':collections.Counter(),'byStrategy':collections.Counter(),'preBminusReasons':collections.Counter(),'transitions':collections.Counter(),'reviews':sum(q['reviews'] for q in qs)}
            for x,q in zip(rr,qs):
                for key in ('counts','preCounts','byStrategy','preBminusReasons','transitions'):d[key].update(q[key])
            for key in ('firstBminus','firstB','firstA'):
                d[key+'Markets']=sum(q[key] is not None for q in qs)
                d[key+'Before10Markets']=sum(x['validDayClose'] and q[key] is not None and q[key]['before10'] for x,q in zip(rr,qs))
            d['BminusOrBOrABefore10Markets']=sum(x['validDayClose'] and any(q[key] and q[key]['before10'] for key in ('firstBminus','firstB','firstA')) for x,q in zip(rr,qs))
            d['BminusThenBMarkets']=sum(q['firstBminus'] is not None and q['firstB'] is not None and q['firstBminus']['slot']<q['firstB']['slot'] for q in qs)
            aggregate[cohort][k]=d
    for x in stats.values():
        for q in x['policies'].values():q.pop('prior')
    result={'schema':'dark-bminus-fixed-cohort-replay-v1','scope':len(ix),'symbolTimes':len(seen),'branchRows':len(seen)*3,'legacyScannerUsed':False,'newGradeLabels':['A','B','BMINUS','C','UNRATED'],'sourceV108ScoresUnchanged':True,'historicalWarningTapeQuoteUnverified':True,'sameFrameHashes':sum(x['match'] for x in s['priorFrameParity']),'stats':aggregate,'symbols':stats,'ordersEnabled':False,'alertsEnabled':False,'productionPublished':False,'limits':'Same outcome-selected cohort used for exploratory tuning; not independent validation. B- is separate unscored early watch, not actual selection or return. Historical warning unknown, exact quotes and tape absent; no entry.'}
    a.out.write_text(json.dumps(result,ensure_ascii=False,allow_nan=False));compact={k:v for k,v in result.items() if k!='symbols'};compact['symbols']={k:{'name':x['name'],'cohort':x['cohort'],'first10':x['first10'],'policies':{t:{y:q[y] for y in ('firstBminus','firstB','firstA','transitions')} for t,q in x['policies'].items()}} for k,x in stats.items()}
    print('DARK_BMINUS_REPLAY '+json.dumps(compact,ensure_ascii=False,separators=(',',':'),allow_nan=False))
if __name__=='__main__':main()
