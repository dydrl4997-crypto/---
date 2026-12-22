import importlib.util,pathlib,sys,unittest,copy
s=importlib.util.spec_from_file_location('unified',pathlib.Path(__file__).with_name('current-v108-research.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
ROOT=pathlib.Path(sys.argv.pop(1));T=1796257800000;Q=900000
engine=m.Engine(ROOT)
class Test(unittest.TestCase):
 def fixture(self):
  sets={};health=[];ends={}
  for tf,u in {'15m':Q,'30m':2*Q,'1h':4*Q,'4h':16*Q}.items():
   end=(T+32400000)//u*u-32400000;ends[tf]=end;n=200
   sets[tf]=[dict(time=end-(n-i)*u,end=end-(n-i-1)*u,open=99,high=101,low=98,close=100,volume=10 if i<n-3 else 12,turnover=1e7 if i<n-3 else 1.2e7) for i in range(n)]
   health.append(dict(tf=tf,count=n,sourceFresh=True,latest=True,gaps=[],expected=end))
  base=dict(symbol='KRW-TEST',koreanName='시험',dataHealth=health,candleEnds=ends,marketWarning='NONE',dataStatus='OK',turnover24h=1e9,initialTicker=dict(status='FRESH',price=100,tradeAt=T+1000,observedAt=T+2000),flow={})
  b=dict(state='WATCH_RISK',entryAllowed=False,trend=dict(up=True,atr=2),signals=[dict(id='P01',defended=True,continuous=True,level=99)],plan=dict(price=100,stop=98,target=110,anchor='P01'),evidence=dict(trigger15=True,volumeRecovery=True,rvol15=1.2,relativeTurnover15=1.2,fourHour='상방 참조',thirty='상방 참조'),risks=[])
  empty=dict(state='NO_SETUP',entryAllowed=False,signals=[],risks=[])
  p={k:{n:copy.deepcopy(b if k=='PULLBACK' else empty) for n in ('sensitive','balanced','conservative')} for k in m.KINDS}
  return base,sets,p
 def get(self,b,s,p):return engine.evaluate(b,s,p,T,T+3000)['branches']['PULLBACK']
 def tape(self,b,share=.6):b['flow']={'tape':{'status':'VERIFIED','rows':[dict(complete=True,end=T,buyShare=share,buyTurnover=1.2e7*share,sellTurnover=1.2e7*(1-share),trades=5)]}}
 def test_early(self):
  b,s,p=self.fixture();p['PULLBACK']['balanced']['evidence']['trigger15']=False;x=self.get(b,s,p);self.assertEqual(x['grade'],'BMINUS');self.assertIsNone(x['score']);self.assertIsNone(x['review'])
 def test_b_inherited(self):
  b,s,p=self.fixture();x=self.get(b,s,p);self.assertEqual(x['grade'],'B');self.assertEqual(x['internalBStage'],'CONDITIONAL_CHECK');self.assertEqual(x['sourceScore'],79);self.assertIsNone(x['review'])
 def test_a_and_neutral_b(self):
  b,s,p=self.fixture();self.tape(b);x=self.get(b,s,p);self.assertEqual(x['grade'],'A');self.assertEqual(x['review'],'A_REVIEW_SHADOW');self.assertFalse(x['entryAllowed']);self.tape(b,.5);x=self.get(b,s,p);self.assertEqual(x['grade'],'B');self.assertEqual(x['review'],'B_REVIEW_SHADOW')
 def test_stale_never_review(self):
  b,s,p=self.fixture();self.tape(b);b['initialTicker']['status']='UNVERIFIED';self.assertIsNone(self.get(b,s,p)['review'])
 def test_confirmed_sell(self):
  b,s,p=self.fixture();self.tape(b,.4);x=self.get(b,s,p);self.assertIsNone(x['review']);self.assertIsNone(x['currentValidGrade']);self.assertEqual(x['status'],'INVALIDATED')
 def test_unknown_warning(self):
  b,s,p=self.fixture();self.tape(b);b['marketWarning']=None;x=self.get(b,s,p);self.assertIsNone(x['currentValidGrade']);self.assertIsNone(x['review'])
 def test_gap(self):
  b,s,p=self.fixture();s['15m'].pop(-5);x=self.get(b,s,p);self.assertIsNone(x['grade']);self.assertIsNone(x['review'])
 def test_legacy_input_rejected(self):
  b,s,p=self.fixture();b['tier']='A';self.assertRaises(AssertionError,self.get,b,s,p)
 def test_future_rejected(self):
  b,s,p=self.fixture();s['15m'].append({**s['15m'][-1],'end':T+Q});self.assertRaises(AssertionError,self.get,b,s,p)
 def test_same_strategy_not_grade_copy(self):
  b,s,p=self.fixture();self.tape(b);x=engine.evaluate(b,s,p,T,T+3000);self.assertEqual(x['branches']['PULLBACK']['grade'],'A');self.assertIsNone(x['branches']['REBOUND']['grade']);self.assertIsNone(x['branches']['MOMENTUM']['grade'])
 def test_transitions(self):
  def rec(g,stage=None,status='TRACK'):return dict(grade=g,currentValidGrade=g,internalBStage=stage,status=status)
  old=m.lifecycle(None,rec('BMINUS'),T);self.assertEqual(old['event'],'FIRST');old=m.lifecycle(old,rec('B','FOCUSED_WATCH'),T+Q);self.assertEqual(old['edge'],'BMINUS_TO_B');old=m.lifecycle(old,rec('B','CONDITIONAL_CHECK'),T+2*Q);self.assertEqual(old['event'],'B_INTERNAL_PROGRESS');old=m.lifecycle(old,rec('A'),T+3*Q);self.assertEqual(old['edge'],'B_TO_A');self.assertEqual(old['firstGrade'],'BMINUS');self.assertEqual(old['firstByGrade']['A'],T+3*Q)
 def test_no_fake_upgrade_after_gap(self):
  r=lambda g:dict(grade=g,currentValidGrade=g,internalBStage=None,status='TRACK');old=m.lifecycle(None,r('B'),T);x=m.lifecycle(old,r('A'),T+2*Q);self.assertEqual(x['event'],'REOBSERVED');self.assertIsNone(x['edge']);self.assertTrue(m.lifecycle(None,r('A'),T)['directA'])
 def test_unverified_not_downgrade(self):
  old=m.lifecycle(None,dict(grade='B',currentValidGrade='B',status='TRACK'),T);x=m.lifecycle(old,dict(grade=None,currentValidGrade=None,status='DATA_UNVERIFIED'),T+Q);self.assertEqual(x['event'],'DATA_UNVERIFIED');self.assertEqual(x['lastConfirmedGrade'],'B')
 def test_invalidation(self):
  old=m.lifecycle(None,dict(grade='B',currentValidGrade='B',status='TRACK'),T);x=m.lifecycle(old,dict(grade='B',currentValidGrade=None,status='INVALIDATED'),T+Q);self.assertEqual(x['event'],'INVALIDATED');self.assertIsNone(x['currentGrade']);self.assertEqual(x['firstGrade'],'B')
 def test_repeated_not_new_event(self):
  r=dict(grade='B',currentValidGrade='B',status='TRACK',internalBStage='FOCUSED_WATCH');old=m.lifecycle(None,r,T);x=m.lifecycle(old,r,T+Q);self.assertEqual(x['event'],'UNCHANGED');self.assertEqual(len(x['history']),1)
 def test_research_priority_no_grade_or_watch_change(self):
  b,s,p=self.fixture();p['PULLBACK']['balanced']['evidence']['trigger15']=False
  for i,bar in enumerate(s['15m'][-5:]):bar.update(open=98+i*.5,close=98+i*.5,high=99+i*.5,low=97+i*.5)
  btc,btcs,btcp=self.fixture();btc['symbol']='KRW-BTC';btc['koreanName']='BTC';
  for k in btcp:
   for x in btcp[k].values():x.update(state='NO_SETUP',signals=[],risks=[])
  batch=dict(asOf=T,finishedAt=T+3000,rows=[dict(source=b,sets=s,branches=p),dict(source=btc,sets=btcs,branches=btcp)],ordersEnabled=False,alertsEnabled=False,legacyScannerUsed=False)
  x,state=engine.run(batch);self.assertEqual(x['earlyResearchPriority'][0]['symbol'],'KRW-TEST');self.assertEqual(x['watchSelected'][0]['grade'],'BMINUS');self.assertFalse(x['earlyResearchPriority'][0]['entryAllowed']);self.assertEqual(x['counts']['BMINUS'],1)
 def test_batch_duplicate_rejected(self):
  b,s,p=self.fixture();r=dict(source=b,sets=s,branches=p);batch=dict(asOf=T,finishedAt=T+3000,rows=[r,r],ordersEnabled=False,alertsEnabled=False,legacyScannerUsed=False);self.assertRaises(AssertionError,engine.run,batch)
 def test_batch_state_and_safety(self):
  b,s,p=self.fixture();r=dict(source=b,sets=s,branches=p);batch=dict(asOf=T,finishedAt=T+3000,rows=[r],ordersEnabled=False,alertsEnabled=False,legacyScannerUsed=False);x,state=engine.run(batch);self.assertEqual(x['scope'],1);self.assertEqual(x['counts']['B'],1);self.assertEqual(x['watchSelected'][0]['grade'],'B');self.assertFalse(x['legacyScannerUsed']);self.assertFalse(x['ordersEnabled']);self.assertRaises(ValueError,engine.run,batch,state)
if __name__=='__main__':unittest.main()
