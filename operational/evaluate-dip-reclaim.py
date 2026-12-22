"""Revisit every DOWN2_FIRST episode including failures, replay exact old/new V108 parity."""
import collections,importlib.util,json,pathlib,sys,math
root,inp,out,baseline_file,prior_file=map(pathlib.Path,sys.argv[1:]);here=pathlib.Path(__file__).resolve().parent
def load(f,n):
 s=importlib.util.spec_from_file_location(n,f);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
M=load(here/'current-v108-research.py','current');OLD=load(baseline_file,'old');D=M.D;Q=M.STEP
d=json.loads(inp.read_text());p=json.loads(prior_file.read_text());meta=d['summary'];assert meta['result']=='COLLECTED' and meta['stats']['calls']<=24 and meta['truncatedChecks']==len(d['rows'])
eps=[e for e in p['results']['baselineBminus']['episodeExamples'] if e['outcome'] and e['outcome']['preference']=='DOWN2_FIRST'];leader={(e['symbol'],e['at']) for e in p['results']['leaderFilterBminus']['episodeExamples'] if e['outcome'] and e['outcome']['preference']=='DOWN2_FIRST'}
assert len(eps)==10 and len(leader)==4
groups=collections.defaultdict(list)
for r in d['rows']:
 t=r['slot'];sym=r['source']['symbol'];sets={tf:[b for b in d['frames'][sym][tf] if (t+32400000)//u*u-32400000-30*86400000<=b['end']<=(t+32400000)//u*u-32400000][-200:] for tf,u in {'15m':Q,'30m':2*Q,'1h':4*Q,'4h':16*Q}.items()};groups[t].append({'source':r['source'],'sets':sets,'branches':r['branches']})
assert len(groups)==56 and all(len(g)==6 for g in groups.values())
new=M.Engine(root);old=OLD.Engine(root);state=pre=None;replay={};same=0;overlay=collections.Counter();transition=collections.Counter()
for t,rows in sorted(groups.items()):
 batch={'asOf':t,'finishedAt':t+60000,'rows':rows,'legacyScannerUsed':False,'ordersEnabled':False,'alertsEnabled':False,'fullMarketCoverage':False};rep,state=new.run(batch,state);prev,pre=old.run(batch,pre)
 assert state==pre
 for key in ('counts','watchSelected','watchCandidates','events','earlyResearchPriority','earlyResearchSummary'):assert rep[key]==prev[key],key
 for x,y,r in zip(rep['rows'],prev['rows'],rows):
  assert x['symbol']==y['symbol']==r['source']['symbol'];z=dict(x);ctx=dict(z['context']);audit=ctx.pop('dipReclaimResearch');z['context']=ctx;assert z==y;assert not audit['entryAllowed'];same+=3
  overlay.update({'anchorObservations':len(audit['observations']),'priceCandidateRows':audit['candidateCount'],'activityCandidateRows':audit['activityCount']})
  replay[(x['symbol'],t)]=(r,x,next(i for i in rows if i['source']['symbol']=='KRW-BTC'))
 for e in rep['events']:
  if e.get('edge') and e['event']=='UPGRADE':transition[e['edge']]+=1
results=[]
def pct(a,b):return 100*(a/b-1)
def compact(x):
 return {k:x.get(k) for k in ('asOf','pathStatus','closePct','maxFallPct','shortSupport','anchorHourSupport','anchorHour4hPct','anchorHourAboveMA20','hourCloseHeld','currentHourAboveMA20','relative1hPP','activity','closeAboveShortSupport','previousHighBreak','currentV108Invalidation','dip','candidatePrice','candidateActivity')}
for e in eps:
 sym,t=e['symbol'],e['at'];f=[b for b in d['frames'][sym]['15m'] if t<b['end']<=t+16*Q];ref=next(b['close'] for b in d['frames'][sym]['15m'] if b['end']==t)
 assert len(f)==16 and all(b['time']==t+i*Q and b['volume']>0 and b['turnover']>0 for i,b in enumerate(f))
 mx=pct(max(b['high'] for b in f),ref);mn=pct(min(b['low'] for b in f),ref);assert abs(mx-e['outcome']['mfe'])<1e-7 and abs(mn-e['outcome']['mae'])<1e-7
 firstdown=next(b for b in f if b['low']<=ref*.98);firstup=next((b for b in f if b['high']>=ref*1.03),None);assert not firstup or firstdown['end']<firstup['end'];assert (firstup['end']-t)//60000==e['outcome']['leadMinutes'] if firstup else e['outcome']['leadMinutes'] is None
 o={'symbol':sym,'at':t,'reference':ref,'leaderFilter':(sym,t) in leader,'success3':firstup is not None,'maxRisePct':mx,'maxFallPct':mn,'dipMinutes':(firstdown['end']-t)//60000,'targetMinutes':(firstup['end']-t)//60000 if firstup else None,'dipClosePct':pct(firstdown['close'],ref),'dipLowPct':pct(firstdown['low'],ref),'preTargetMaxFallPct':pct(min(b['low'] for b in f if not firstup or b['end']<=firstup['end']),ref),'afterTargetMinPct':pct(min(b['low'] for b in f if b['end']>firstup['end']),ref) if firstup and any(b['end']>firstup['end'] for b in f) else None,'firstAnchorReclaimMinutes':next(((b['end']-t)//60000 for b in f if b['end']>=firstdown['end'] and b['close']>=ref),None),'firstThresholdReclaimMinutes':next(((b['end']-t)//60000 for b in f if b['end']>=firstdown['end'] and b['close']>=ref*.98),None),'firstPrice':None,'firstActivity':None,'atDip':None,'atTarget':None,'gradesAfterDip':{},'path':[]}
 for bar in f:
  u=bar['end'];r,x,btc=replay[(sym,u)];a=D.analyze(r['source'],r['sets'],t,u,btc,x['context']['geometry'],x['context']['flow'])
  if u==firstdown['end']:o['atDip']=compact(a)
  if firstup and u==firstup['end']:o['atTarget']=compact(a)
  if u>=firstdown['end']:
   for k,b in x['branches'].items():
    if b['currentGrade'] in ('B','A') and b['currentGrade'] not in o['gradesAfterDip']:o['gradesAfterDip'][b['currentGrade']]={'minutes':(u-t)//60000,'strategy':k,'validGrade':b['currentValidGrade']}
  for key,flag in [('firstPrice','candidatePrice'),('firstActivity','candidateActivity')]:
   if o[key] is None and a[flag]:
    later=[b for b in f if b['end']>u];o[key]={**compact(a),'minutes':(u-t)//60000,'postCloseHighPct':pct(max(b['high'] for b in later),bar['close']) if later else None,'postCloseLowPct':pct(min(b['low'] for b in later),bar['close']) if later else None}
  o['path'].append([int((u-t)//60000),round(pct(bar['low'],ref),3),round(pct(bar['high'],ref),3),round(pct(bar['close'],ref),3),round(a['activity']['volume'],3) if a.get('activity') else None,round(a['activity']['turnover'],3) if a.get('activity') else None])
 assert o['atDip'] and o['atDip']['pathStatus']!='UNVERIFIED';results.append(o)
def summarize(rs):
 return {'episodes':len(rs),'success3':sum(x['success3'] for x in rs),'priceCandidates':sum(x['firstPrice'] is not None for x in rs),'priceSuccess3':sum(x['firstPrice'] is not None and x['success3'] for x in rs),'activityCandidates':sum(x['firstActivity'] is not None for x in rs),'activitySuccess3':sum(x['firstActivity'] is not None and x['success3'] for x in rs),'anchorReclaim':sum(x['firstAnchorReclaimMinutes'] is not None for x in rs),'dipCloseAboveSupport':sum(x['atDip']['dip']['closeAboveShortSupport'] for x in rs),'dipLowBelowSupport':sum(x['atDip']['dip']['lowBelowShortSupport'] for x in rs),'hourCloseHeldAtDip':sum(x['atDip']['hourCloseHeld'] is True for x in rs),'hourKnown':sum(x['atDip']['hourCloseHeld'] is not None for x in rs),'hourTrendPositive':sum((x['atDip']['anchorHour4hPct'] or 0)>0 for x in rs)}
res={'schema':'dark-v108-dip-reclaim-replay-v1','apiCalls':meta['stats']['calls'],'apiErrors':meta['stats']['errors'],'scope':6,'sameV108BranchRows':same,'stateIdentical':True,'overlayCounts':dict(overlay),'gradeUpgrades':dict(transition),'outcomesAll':summarize(results),'outcomesSuccess':summarize([r for r in results if r['success3']]),'outcomesFailure':summarize([r for r in results if not r['success3']]),'outcomesLeader':summarize([r for r in results if r['leaderFilter']]),'episodes':results,'ordersEnabled':False,'alertsEnabled':False,'gradeOverride':False,'limitations':'In-sample same morning, overlapping episodes, 5 distinct markets, 3 positive leader episodes only 2 distinct markets. Candles not actual directional trade tape. Before target candidates are close-confirmed and do not imply fill. No parameter calibration, no causal inference.'}
out.write_text(json.dumps(res,ensure_ascii=False,allow_nan=False));print('DARK_DIP_RESULT '+json.dumps(res,ensure_ascii=False,separators=(',',':')))
