"""Single current V108 research path. Source score/risk calculations unchanged.
All outputs are read-only observations; no legacy analyzer, orders or alerts.
"""
import argparse,collections,copy,importlib.util,json,math,pathlib,os,tempfile
HERE=pathlib.Path(__file__).resolve().parent
STEP=900000; KINDS=('PULLBACK','REBOUND','MOMENTUM'); RANK={'C':1,'BMINUS':2,'B':3,'A':4}
ACTIVE={'DISCOVERED','PREPARING','WATCH_RECLAIM','WATCH_RISK','REVIEW_SHADOW'}
SAFE={'ordersEnabled':False,'alertsEnabled':False,'entryAllowed':False,'productionPublished':False}
SCHEMA='dark-current-v108-unified-v1'
def load(path,name):
 s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
G=load(HERE/'grade-selection-shadow.py','current_selection');W=load(HERE/'bminus-watch-shadow.py','current_watch');E=load(HERE/'early-strength-research.py','early_strength');D=load(HERE/'dip-reclaim-research.py','dip_reclaim')
def clean_grade(g):return 'B' if g=='BPLUS' else g if g in RANK else None
def names(xs):return sorted({str(x) for x in xs})
def val(x):return type(x) in (int,float) and math.isfinite(x)
def state_of(raw,select,watch,base,geom,profiles):
 # Explicit data validation before a research grade. Historical warning unknown is not a live-valid grade.
 obs=select.get('observationGrade'); known=select.get('status')!='DATA_UNVERIFIED' and base.get('dataStatus')!='INVALID'; early=base.get('dataStatus')!='INVALID' and watch.get('watch') is True
 mapped=W.map_grade(raw if known and obs else {},select,watch if early else {})
 grade=mapped['grade'];review=mapped['review']
 if not known and not early:grade=review=None
 veto=select.get('reasons',[]); invalid=bool((geom or {}).get('supportLoss') or 'VERIFIED_SELL_PRESSURE' in veto or base.get('marketWarning') not in ('NONE',None))
 unknown=(not known and not early) or (profiles['balanced'].get('state')=='UNVERIFIED')
 if invalid:status='INVALIDATED'; valid=None;review=None
 elif unknown:status='DATA_UNVERIFIED';valid=None;review=None
 elif base.get('marketWarning')!='NONE':status='HISTORICAL_WARNING_UNVERIFIED';valid=None;review=None
 else:
  valid=grade
  status='EARLY_WATCH' if grade=='BMINUS' else 'REVIEW' if review else 'RISK_BLOCKED' if select['status']=='RISK_BLOCKED' else 'CONFIRMATION_PENDING' if grade and grade in ('A','B') and (grade=='A' or raw.get('score',0)>=75) else 'TRACK' if grade=='B' else 'OBSERVE' if grade=='C' else 'NO_SETUP' if profiles['balanced']['state']=='NO_SETUP' else 'OBSERVATION_UNRATED'
 if grade=='B':internal='CONDITIONAL_CHECK' if raw['score']>=75 else 'FOCUSED_WATCH'
 else:internal=None
 return {'grade':grade,'currentValidGrade':valid,'score':mapped['score'] if grade else None,'internalBStage':internal,'status':status,'review':review,'reasons':names(veto+watch.get('reasons',[]) if grade in (None,'BMINUS') else veto),'families':select.get('families',[]),'plan':raw.get('plan') if grade in ('A','B','C') else None,'quotePlan':raw.get('quotePlan') if review else None,'corePass':raw.get('corePass') is True,'sourceHard':raw.get('hard',[]),'executionGates':raw.get('executionGates',[]),'sourceScore':raw.get('score'),'earlyWatch':watch,'phase':select.get('phase'),**SAFE}
def lifecycle(old,rec,t):
 old=old or {};g=rec['grade'];valid=rec['currentValidGrade'];prev=old.get('lastObservedGrade'); prior=old.get('lastObservationAt'); last=old.get('lastGradeAt'); stage=rec.get('internalBStage'); cont=prior==t-STEP and old.get('currentGrade') in RANK
 first=old.get('firstGrade');firstat=old.get('firstAt');episode=old.get('episodeStart');epfirst=dict(old.get('episodeFirstByGrade',{}));hist=list(old.get('history',[]));event='UNRATED';edge=None;gap=False
 if rec['status']=='INVALIDATED':event='INVALIDATED' if old.get('currentGrade') in RANK else 'INVALIDATED_OBSERVATION';g=None;valid=None
 elif rec['status']=='DATA_UNVERIFIED':event='DATA_UNVERIFIED';g=None;valid=None
 elif g in RANK:
  if first is None:first=g;firstat=t;event='FIRST'
  elif not cont:event='REOBSERVED';gap=True
  elif RANK[g]>RANK[old['currentGrade']]:event='UPGRADE';edge=old['currentGrade']+'_TO_'+g
  elif RANK[g]<RANK[old['currentGrade']]:event='DOWNGRADE';edge=old['currentGrade']+'_TO_'+g
  elif g=='B' and stage!=old.get('internalBStage'):event='B_INTERNAL_PROGRESS' if stage=='CONDITIONAL_CHECK' else 'B_INTERNAL_REGRESSION'
  else:event='UNCHANGED'
  prev=g;last=t
 elif rec['status']=='NO_SETUP':event='SETUP_ENDED' if old.get('currentGrade') in RANK else 'NO_SETUP'
 if event not in ('UNCHANGED','UNRATED','NO_SETUP','INVALIDATED_OBSERVATION'):
  hist.append({'at':t,'event':event,'from':old.get('currentGrade'),'to':g,'edge':edge,'internalBStage':stage,'validGrade':valid,'gap':gap,'elapsedMinutes':(t-last)//60000 if last is not None and last<t else (t-prior)//60000 if prior is not None else None})
 if g in RANK and (event in ('FIRST','REOBSERVED') or episode is None):episode=t;epfirst={}
 if g in RANK and g not in epfirst:epfirst[g]=t
 if event in ('INVALIDATED','SETUP_ENDED','DATA_UNVERIFIED'):episode=None;epfirst={}
 firsts=dict(old.get('firstByGrade',{}));
 if g in RANK and g not in firsts:firsts[g]=t
 direct_a=g=='A' and first=='A' and event=='FIRST'
 return {'firstGrade':first,'firstAt':firstat,'firstByGrade':firsts,'episodeStart':episode,'episodeFirstByGrade':epfirst,'currentGrade':g,'currentValidGrade':valid,'lastObservedGrade':prev,'lastGradeAt':last,'lastConfirmedGrade':valid if valid else old.get('lastConfirmedGrade'),'lastConfirmedAt':t if valid else old.get('lastConfirmedAt'),'lastObservationAt':t,'internalBStage':stage,'event':event,'edge':edge,'directA':direct_a,'history':hist[-32:],'historyPruned':old.get('historyPruned',0)+max(0,len(hist)-32)}
class Engine:
 def __init__(self,root,threshold=1.15):
  self.v=load(root/'server/strategy-research-v108.py','unified_v108');self.c=load(root/'server/context-research-v113.py','unified_context');self.wave=load(root/'server/wave-watch-v114.py','unified_wave');self.threshold=threshold;self.tracking=load(root/'server/tracking-research-v109.py','unified_tracking')
 def evaluate(self,base,sets,profiles,t,finish,benchmark=None):
  assert all(b['end']<=t for arr in sets.values() for b in arr),'future candle'
  assert base.get('tier') is None and base.get('score') is None,'legacy grade input forbidden'
  assert set(profiles)==set(KINDS)
  h=self.c.window(base,sets,'1h',t,25);m=self.c.window(base,sets,'15m',t,9);geom=self.c.geometry(h,m) if h and m else None
  pair=self.c.window(base,sets,'15m',t,2) or self.c.window(base,sets,'15m',t,1)
  flow=self.c.flow(base,{'tape':base.get('researchTapeV110'),'flowObservedAt':base.get('researchFlowObservedAt')},pair,t,finish)
  wave={tf:self.wave.wave(self.wave.frame_window(base,sets,tf,t)) for tf in self.wave.FRAMES}
  diag=E.diagnostics(base,sets,benchmark,t);out={};approval_plans={}
  for k,p in profiles.items():
   bb,ss,cc=p['balanced'],p['sensitive'],p['conservative'];assert all(x.get('entryAllowed') is False and (x.get('legacy') or {}).get('tier') is None for x in (bb,ss,cc))
   z=self.v.evaluate({'globalRisks':[],'legacy':{}},bb,cc,base,sets,k,t,finish);assert not z['entryAllowed'] and z.get('legacyProxy') is None
   phase='BALANCED_OBSERVED' if bb['state'] in ACTIVE else 'SENSITIVE_ONLY' if ss['state'] in ACTIVE else 'NO_OBSERVATION'
   if base.get('dataStatus')=='INVALID':phase='DATA_UNVERIFIED'
   cw=z.get('coreWindows') or {};co=z.get('components') or {};soft=z.get('soft',[]);hard=z.get('hard',[])
   # Use independently reconciled same-bar tape; disagreement fails closed.
   side=flow.get('side','UNKNOWN') if flow.get('status')=='RECONCILED_SUMMARY' else 'UNKNOWN'
   d=G.decide(dict(symbol=base['symbol'],kind=k,state=bb['state'],grade=z.get('grade'),score=z.get('score'),phase=phase,families=z.get('evidenceFamilies',[]),hard=hard,veto=z.get('executionGates',[]),plan=z.get('plan'),quotePlan=z.get('quotePlan'),corePass=z.get('corePass'),coreKnown=False if cw and any(x!='OK' for x in cw.values()) else None,flow=side,fullActivity=co.get('activity')==20 if 'activity' in co else None,turnover24h=base.get('turnover24h'),quoteFresh=z.get('quoteFreshAtReport'),supportLoss=(geom or {}).get('supportLoss')))
   w=W.decide_watch(base,sets,bb,k,t,bool((geom or {}).get('supportLoss')),self.threshold)
   plan,errs=self.v.v.plan_prices(bb.get('plan'),(bb.get('plan') or {}).get('price'),k);approval_plans[k]={'plan':plan,'errors':errs};x=state_of(z,d,w,base,geom,p);loose=W.decide_watch(base,sets,bb,k,t,bool((geom or {}).get('supportLoss')),1.0);x['earlyResearch']=E.alternatives(w,loose,diag,current_grade=x['grade'],invalid=x['status'] in ('INVALIDATED','DATA_UNVERIFIED') or base.get('dataStatus')=='INVALID');x['profiles']={name:{'state':b['state'],'signals':[{'id':q.get('id'),'level':q.get('level'),'name':q.get('name')} for q in b.get('signals',[])],'risks':b.get('risks',[])} for name,b in p.items()};out[k]=x
  approval_plans['BREAKOUT']=approval_plans['MOMENTUM']
  surge=(base.get('specialResearch') or {}).get('surge') or {};price=(sets.get('15m') or [{}])[-1].get('close')
  sp,se=self.v.v.plan_prices({'price':price,'stop':surge.get('stop'),'target':surge.get('peak')},price,'PULLBACK');approval_plans['SURGE_PULLBACK']={'plan':sp,'errors':se}
  return {'symbol':base['symbol'],'name':base.get('koreanName',base['symbol']),'branches':out,'approvalPlans':approval_plans,'context':{'earlyStrengthResearch':diag,'geometry':geom,'flow':flow,'wave':wave,'divergences':base.get('divergences',[]),'special':base.get('specialResearch',{}),'dataHealth':{h['tf']:{'latest':h.get('latest'),'gaps':len(h.get('gaps',[])),'sourceFresh':h.get('sourceFresh')} for h in base.get('dataHealth',[])},'gapPolicy':base.get('gapPolicy',{})},'turnover24h':base.get('turnover24h'),**SAFE}
 def run(self,batch,prior=None):
  t=batch['asOf'];finish=batch['finishedAt'];assert type(t) is int and t%STEP==0 and t<=finish<t+STEP
  assert batch['ordersEnabled'] is False and batch['alertsEnabled'] is False and batch['legacyScannerUsed'] is False
  prior=prior or {};assert not prior or prior.get('schema')==SCHEMA
  if prior and prior['asOf']>=t:raise ValueError('duplicate or older cutoff')
  old=prior.get('branches',{});state={};rows=[];counts=collections.Counter();events=[];watches={};seen=set();research_counts=collections.Counter();bench=[r for r in batch['rows'] if r['source']['symbol']=='KRW-BTC'];benchmark=bench[0] if len(bench)==1 else None
  for r in batch['rows']:
   b=r['source'];sym=b['symbol'];assert sym not in seen;seen.add(sym)
   x=self.evaluate(b,r['sets'],r['branches'],t,finish,benchmark)
   for k,z in x['branches'].items():
    research_counts.update(n for n in ('baselineBminus','leaderFilterBminus','accelerationAddedBminus','accelerationUnionBminus') if z['earlyResearch'][n]);key=sym+'|'+k;life=lifecycle(old.get(key),z,t);z.update(life);counts[z['currentGrade'] or 'UNRATED']+=1
    # Preserve bounded price-path audit of prior observed B-/B/A, never enter future outcomes into the score.
    audits=copy.deepcopy(old.get(key,{}).get('pathAudits',[]));bars=r['sets'].get('15m',[])
    for a in audits:
     if a['audit'].get('status') in ('PENDING','PATH_UNVERIFIED'):
      a['audit']=self.tracking.path_audit(a,bars,t)
    if z['currentGrade'] in ('BMINUS','B','A') and life['event'] in ('FIRST','UPGRADE','REOBSERVED','B_INTERNAL_PROGRESS') and bars and bars[-1]['end']==t:
     ref=z.get('plan') or {'referenceEntry':bars[-1]['close']};audits.append({'id':str(t)+'|'+key,'asOf':t,'grade':z['currentGrade'],'disposition':'BLOCKED' if z['status']=='RISK_BLOCKED' else 'OBSERVATION_ONLY','hard':z['sourceHard'],'plan':ref,'audit':{'status':'PENDING'}})
    life['pathAudits']=audits[-32:];z['pathAuditCounts']=dict(collections.Counter(a['audit']['status'] for a in life['pathAudits']))
    if life['firstGrade'] is not None:state[key]=life
    if life['event'] in ('UPGRADE','DOWNGRADE','B_INTERNAL_PROGRESS','B_INTERNAL_REGRESSION','INVALIDATED','REOBSERVED','SETUP_ENDED','FIRST'):events.append({'symbol':sym,'strategy':k,'firstGrade':life['firstGrade'],'event':life['event'],'edge':life['edge'],'directA':life['directA'],'currentGrade':life['currentGrade'],'currentValidGrade':life['currentValidGrade'],'internalBStage':life['internalBStage'],'asOf':t,'review':z['review'],'episodeStart':life['episodeStart'],'leadMinutes':{a+'_TO_'+b:(life['episodeFirstByGrade'][b]-life['episodeFirstByGrade'][a])//60000 for a,b in (('BMINUS','B'),('B','A'),('BMINUS','A')) if a in life['episodeFirstByGrade'] and b in life['episodeFirstByGrade'] and life['episodeFirstByGrade'][a]<life['episodeFirstByGrade'][b]}})
    if z['currentGrade'] in ('B','BMINUS') and z['status'] not in ('INVALIDATED','DATA_UNVERIFIED'):
     q=watches.setdefault(sym,{'symbol':sym,'name':x['name'],'grade':z['currentGrade'],'branches':[],'turnover24h':x['turnover24h']});q['branches'].append(k)
     if RANK[z['currentGrade']]>RANK[q['grade']]:q['grade']=z['currentGrade']
   x['context']['dipReclaimResearch']=D.overlays(b,r['sets'],{k:state.get(sym+'|'+k,{}).get('pathAudits',[]) for k in KINDS},t,benchmark,x['context']['geometry'],x['context']['flow'])
   eligible=[k for k,z in x['branches'].items() if z['review'] and z['currentValidGrade'] in ('A','B')];x['strategyReview']={'candidates':eligible,'status':'AMBIGUOUS' if len(eligible)>1 else 'SINGLE_RESEARCH' if eligible else 'NONE','selected':eligible[0] if len(eligible)==1 else None,'strategySwitchConfirmed':False};rows.append(x)
  for k,v in old.items():
   if k not in state and k.split('|')[0] not in seen:state[k]={**v,'currentGrade':None,'currentValidGrade':None,'event':'NOT_OBSERVED','lastObservationAt':t}
  q=sorted(watches.values(),key=lambda x:(-RANK[x['grade']],-(x['turnover24h'] if val(x['turnover24h']) else 0),x['symbol']))
  selected=[x for x in q if val(x['turnover24h']) and x['turnover24h']>=3e8][:10]
  priority=[]
  for r in rows:
   ks=[k for k,b in r['branches'].items() if b['currentGrade']=='BMINUS' and b['earlyResearch']['leaderFilterBminus']]
   if ks:
    rel=r['context']['earlyStrengthResearch']['relativeStrength'];priority.append({'symbol':r['symbol'],'name':r['name'],'branches':ks,'relative1hPP':rel['relative1hPP'],'relative4hPP':rel['relative4hPP'],'validGradeVerified':any(r['branches'][k]['currentValidGrade']=='BMINUS' for k in ks),'turnover24h':r['turnover24h'],'status':'RESEARCH_WATCH_PRIORITY_ONLY','entryAllowed':False})
  priority.sort(key=lambda r:(-r['relative1hPP'],-(r['turnover24h'] if val(r['turnover24h']) else 0),r['symbol']))
  return {'schema':SCHEMA,'asOf':t,'scope':len(seen),'fullMarketCoverage':batch.get('fullMarketCoverage') is True,'counts':dict(counts),'events':events,'watchCandidates':q,'watchSelected':selected,'rows':rows,'market':batch.get('market'),'positionContext':batch.get('positionContext',{'status':'NO_POSITION_INPUT'}),'threshold':self.threshold,'dipReclaimSummary':{'marketsWithPriceCandidate':sum(r['context']['dipReclaimResearch']['candidateCount']>0 for r in rows),'marketsWithActivityCandidate':sum(r['context']['dipReclaimResearch']['activityCount']>0 for r in rows),'gradeOverride':False,'entryAllowed':False},'earlyResearchPriority':priority[:10],'earlyResearchSummary':{'counts':dict(research_counts),'policy':'SHADOW_COMPARISON_ONLY','baselineGradeUnchanged':True,'benchmarkAvailable':benchmark is not None,'gradeOverride':False},'legacyScannerUsed':False,'actualProfitVerified':False,**SAFE},{'schema':SCHEMA,'asOf':t,'branches':state,'marketState':batch.get('marketState')}
def save(path,obj):
 path=pathlib.Path(path);path.parent.mkdir(parents=True,exist_ok=True)
 with tempfile.NamedTemporaryFile('w',dir=path.parent,delete=False,encoding='utf-8') as f:json.dump(obj,f,ensure_ascii=False,allow_nan=False,separators=(',',':'));temp=f.name
 os.replace(temp,path)
def main():
 p=argparse.ArgumentParser();p.add_argument('root',type=pathlib.Path);p.add_argument('input',type=pathlib.Path);p.add_argument('out',type=pathlib.Path);p.add_argument('--previous',type=pathlib.Path);p.add_argument('--threshold',type=float,choices=[1,1.15],default=1.15);a=p.parse_args();b=json.loads(a.input.read_text());prev=json.loads(a.previous.read_text()) if a.previous else None
 result,state=Engine(a.root,a.threshold).run(b,prev);save(a.out,{'report':result,'tracking':state});print(json.dumps({k:result[k] for k in ('asOf','scope','counts','fullMarketCoverage','legacyScannerUsed','ordersEnabled','alertsEnabled')},ensure_ascii=False))
if __name__=='__main__':main()
