"""Re-use frozen 10 winner + 5 control cohort with unified current engine; no raw outputs retained."""
import collections,importlib.util,json,pathlib,sys
root,inp,out=map(pathlib.Path,sys.argv[1:]);s=importlib.util.spec_from_file_location('unified',pathlib.Path(__file__).with_name('current-v108-research.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
d=json.loads(inp.read_text());meta=d['summary'];assert all(q['match'] for q in meta['priorFrameParity']);assert d['truncatedChecks']==len(d['rows']);co={x['symbol']:x for x in meta['cohorts']};oc={x['symbol']:x for x in d['outcomes']};assert len(co)==15 and all(x['dayCloseMatches'] for x in oc.values());step=m.STEP;groups=collections.defaultdict(list);stats={sym:{'cohort':q['cohort'],'first10':oc[sym]['first10'],'firstByGrade':{},'preGrades':set(),'events':collections.Counter(),'valid':0,'reviews':0} for sym,q in co.items()}
for r in d['rows']:
 t=r['slot'];sym=r['symbol'];sets={tf:[b for b in d['frames'][sym][tf] if (t+32400000)//u*u-32400000-30*86400000<=b['end']<=(t+32400000)//u*u-32400000][-200:] for tf,u in {'15m':step,'30m':2*step,'1h':4*step,'4h':16*step}.items()};assert r['source']['marketWarning'] is None and r['source']['initialTicker']['status']=='UNVERIFIED' and r['source']['flow']['tape']['status']=='UNVERIFIED';groups[t].append({'source':r['source'],'sets':sets,'branches':r['branches']})
state=None;engine=m.Engine(root);counts=collections.Counter();edges=collections.Counter();audit=collections.Counter();sourceGrades=collections.Counter();n=0;assert len(groups)==145
for t,rows in sorted(groups.items()):
 assert len(rows)==15 and {r['source']['symbol'] for r in rows}==set(co)
 batch={'asOf':t,'finishedAt':t+60000,'rows':rows,'legacyScannerUsed':False,'ordersEnabled':False,'alertsEnabled':False,'fullMarketCoverage':False};report,state=engine.run(batch,state);counts.update(report['counts']);n+=len(rows)
 for x in report['rows']:
  sym=x['symbol'];q=stats[sym];before=t<q['first10'] if q['cohort']=='WINNER' and q['first10'] is not None else t<meta['dayEnd'] if q['cohort']=='CONTROL' else False
  for k,b in x['branches'].items():
   g=b['currentGrade'];sourceGrades['RATED' if b['sourceScore'] is not None else 'UNRATED']+=1;assert b['entryAllowed'] is False and b['currentValidGrade'] is None and b['review'] is None
   if g:q['firstByGrade'].setdefault(g,{'at':t,'kind':k,'before':before});q['preGrades'].add(g) if before else None
   if b['edge']:q['events'][b['edge']]+=1;edges[b['edge']]+=1
   elif b['event']=='B_INTERNAL_PROGRESS':q['events'][b['event']]+=1;edges[b['event']]+=1
 for e in report['events']:assert e['review'] is None
assert n==2175
for rec in state['branches'].values():audit.update(x['audit']['status'] for x in rec.get('pathAudits',[]))
for q in stats.values():q['preGrades']=sorted(q['preGrades'])
summary={k:{'markets':len(rr),'BminusOrBOrABeforeBoundary':sum(bool(set(x['preGrades'])&{'BMINUS','B','A'}) for x in rr),'BminusBeforeBoundary':sum('BMINUS' in x['preGrades'] for x in rr),'BBeforeBoundary':sum('B' in x['preGrades'] for x in rr),'ABeforeBoundary':sum('A' in x['preGrades'] for x in rr)} for k in ('WINNER','CONTROL') for rr in [[v for v in stats.values() if v['cohort']==k]]}
result={'schema':'dark-unified-v108-fixed-cohort-v1','symbolTimes':n,'branchRows':3*n,'sameFrameHashes':len(meta['priorFrameParity']),'apiCalls':meta['stats']['calls'],'apiErrors':meta['stats']['errors'],'counts':dict(counts),'transitions':dict(edges),'pathAuditStatuses':dict(audit),'sourceGradeCounts':dict(sourceGrades),'cohorts':summary,'symbols':stats,'validGrades':0,'reviews':0,'ordersEnabled':False,'alertsEnabled':False,'legacyScannerUsed':False,'productionPublished':False,'limitations':'Same outcome-selected cohort, no historical warning/tape/quotes, no independent holdout, actual trade performance unverified. Current observation and valid grade separated. No raw inputs retained.'};out.write_text(json.dumps(result,ensure_ascii=False,allow_nan=False));print('DARK_CURRENT_REPLAY '+json.dumps(result,ensure_ascii=False,separators=(',',':')))
