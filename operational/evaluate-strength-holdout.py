"""Temporal holdout: causal V108 grades identical to prior integrated release; alternatives shadow only."""
import collections,importlib.util,json,pathlib,sys
root,inp,out,baseline_file=map(pathlib.Path,sys.argv[1:]);here=pathlib.Path(__file__).resolve().parent
load=lambda path,name:(lambda s:(lambda m:(s.loader.exec_module(m),m)[1])(importlib.util.module_from_spec(s)))(importlib.util.spec_from_file_location(name,path))
M=load(here/'current-v108-research.py','new');OLD=load(baseline_file,'baseline_current');Q=M.STEP;d=json.loads(inp.read_text());meta=d['summary'];assert meta['result']=='COLLECTED';assert meta['truncatedChecks']==len(d['rows']);assert meta['stats']['calls']<=64;syms=set(meta['symbols']);assert len(syms)==16 and 'KRW-BTC' in syms
P=('baselineBminus','leaderFilterBminus','accelerationUnionBminus');new=M.Engine(root);old=OLD.Engine(root);groups=collections.defaultdict(list);obs=collections.defaultdict(dict)
for r in d['rows']:
 t=r['slot'];sym=r['source']['symbol'];sets={tf:[b for b in d['frames'][sym][tf] if (t+32400000)//u*u-32400000-30*86400000<=b['end']<=(t+32400000)//u*u-32400000][-200:] for tf,u in {'15m':Q,'30m':2*Q,'1h':4*Q,'4h':16*Q}.items()};groups[t].append({'source':r['source'],'sets':sets,'branches':r['branches']})
assert len(groups)==40
counts=collections.Counter();gates=collections.Counter();same=0;rs_count=0;indicator_count=collections.Counter();state=None;pre=None
for t,rows in sorted(groups.items()):
 assert len(rows)==16 and {r['source']['symbol'] for r in rows}==syms
 batch={'asOf':t,'finishedAt':t+60000,'rows':rows,'legacyScannerUsed':False,'ordersEnabled':False,'alertsEnabled':False,'fullMarketCoverage':False};rep,state=new.run(batch,state);prev,pre=old.run(batch,pre)
 assert rep['counts']==prev['counts'] and rep['watchSelected']==prev['watchSelected'] and rep['events']==prev['events'] and state==pre
 counts.update(rep['earlyResearchSummary']['counts']); lookup={a['symbol']:a for a in prev['rows']}
 for x in rep['rows']:
  if x['symbol']=='KRW-BTC':continue
  h=x['context']['earlyStrengthResearch'];rs_count+=h['relativeStrength']['status']=='VERIFIED_CLOSED_PRICE_ONLY'
  for tf,g in h['indicators'].items():
   for k in ('adx14','mfi14','cmf20'):indicator_count[tf+'_'+k]+=g[k] is not None
  src=next(r for r in rows if r['source']['symbol']==x['symbol']);m=src['sets']['15m'];rolled=[b for b in m if t-86400000<=b['time'] and b['end']<=t];liq=src['source']['turnover24h'];liq=liq if M.val(liq) else sum(b['turnover'] for b in rolled if M.val(b.get('turnover')) and b['turnover']>=0)
  for k,b in x['branches'].items():
   orig=lookup[x['symbol']]['branches'][k];assert all(b[key]==orig[key] for key in ('grade','currentGrade','currentValidGrade','review','sourceScore','internalBStage','status','sourceHard','executionGates','families'));same+=1
   assert b['entryAllowed'] is False and b['review'] is None and b['currentValidGrade'] is None
   if b['phase']=='BALANCED_OBSERVED' and b['currentGrade'] not in ('A','B','BMINUS'):gates.update(b['earlyWatch']['reasons'])
  # Only evaluation uses future bars. One market-slot consolidates strategies; >=3억 proven lower bound, fully traded 4h future.
  last=next((b for b in m if b['end']==t),None);f=[b for b in d['frames'][x['symbol']]['15m'] if t<b['end']<=t+16*Q];valid=last is not None and liq>=3e8 and len(f)==16 and all(b['time']==t+i*Q and b['end']==t+(i+1)*Q and b['volume']>0 and b['turnover']>0 for i,b in enumerate(f))
  hit={p:any(b['earlyResearch'][p] for b in x['branches'].values()) for p in P};valid_out=None
  if valid:
   ref=last['close'];mx=100*(max(b['high'] for b in f)/ref-1);mn=100*(min(b['low'] for b in f)/ref-1);first3=next((b['end'] for b in f if b['high']>=ref*1.03),None);firstdown=next((b['end'] for b in f if b['low']<=ref*.98),None);valid_out={'up3':mx>=3-1e-9,'up5':mx>=5-1e-9,'up10':mx>=10-1e-9,'mfe':mx,'mae':mn,'preference':'SAME_BAR_UNKNOWN' if first3 is not None and first3==firstdown else 'UP3_FIRST' if first3 is not None and (firstdown is None or first3<firstdown) else 'DOWN2_FIRST' if firstdown is not None else 'NEITHER','leadMinutes':(first3-t)//60000 if first3 else None}
  obs[x['symbol']][t]={'hit':hit,'outcome':valid_out,'relKnown':h['relativeStrength']['status']=='VERIFIED_CLOSED_PRICE_ONLY'}
all_rows=[v for x in obs.values() for v in x.values()];labels=[v['outcome'] for v in all_rows if v['outcome'] is not None];outcomes={k:sum(v[k] for v in labels) for k in ('up3','up5','up10')}
summary={}
for p in P:
 rows=[v for v in all_rows if v['hit'][p]];ls=[v['outcome'] for v in rows if v['outcome'] is not None];eps=[];markets=set();ep_counts=collections.Counter()
 for sym,o in obs.items():
  past=None
  for t,v in sorted(o.items()):
   if v['hit'][p]:
    markets.add(sym)
    if past!=t-Q:eps.append({'symbol':sym,'at':t,'outcome':v['outcome']})
    past=t
   else:past=None
 es=[e['outcome'] for e in eps if e['outcome'] is not None]
 summary[p]={'marketSlots':len(rows),'labeledSlots':len(ls),'unknownOutcomeSlots':len(rows)-len(ls),'markets':len(markets),'positiveSlots':{k:sum(v[k] for v in ls) for k in ('up3','up5','up10')},'episodes':len(eps),'labeledEpisodes':len(es),'episodePositive':{k:sum(v[k] for v in es) for k in ('up3','up5','up10')},'episodePath':dict(collections.Counter(v['preference'] for v in es)),'episodeExamples':eps[:30]}
result={'schema':'dark-strength-holdout-result-v1','scope':len(obs),'benchmark':'KRW-BTC','symbolSlots':len(all_rows),'sameV108BranchDecisions':same,'allBranchRows':len(groups)*16*3,'baselineStateIdentical':True,'availableRelativeSlots':rs_count,'indicatorAvailability':dict(indicator_count),'allLabeledSlots':len(labels),'allOutcomeSlots':outcomes,'branchPolicyCountsIncludingBenchmark':dict(counts),'balancedMissReasons':dict(gates),'results':summary,'apiCalls':meta['stats']['calls'],'apiErrors':meta['stats']['errors'],'ordersEnabled':False,'alertsEnabled':False,'gradeOverride':False,'legacyScannerUsed':False,'limitations':'Frozen sample observed previous day, later time holdout not representative whole market. Overlapping slots/episodes dependent; +3/5/10% future high labels are path observations not fills or PnL. Historical quote/tape/warning unknown. No automatic policy change.'};out.write_text(json.dumps(result,ensure_ascii=False,allow_nan=False));print('DARK_STRENGTH_RESULT '+json.dumps(result,ensure_ascii=False,separators=(',',':')))
