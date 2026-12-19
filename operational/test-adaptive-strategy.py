import importlib.util,pathlib,unittest,datetime,copy
p=pathlib.Path(__file__).with_name('adaptive-strategy.py');s=importlib.util.spec_from_file_location('a',p);a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
T=900000
def signal(routes=(),**kw):
 x=dict(valid=True,warning=False,supportLoss=False,sellPressure=False,weakActivity=False,resistanceFailure=False,retest=False,breakout=False,defense=False,trends={'1h':'UP','15m':'UP'},observed=list(routes),qualified={r:{'evidence':['TEST']} for r in routes});x.update(kw);return x
class Tests(unittest.TestCase):
 def test_rebound_to_pullback_to_breakout_to_retest(self):
  o=a.decide(None,signal(['REBOUND']),T)
  p=a.decide(o,signal(['PULLBACK'],defense=True),2*T);self.assertEqual(p['status'],'SWITCH_RESEARCH');self.assertEqual(p['first'],'REBOUND')
  q=a.decide(p,signal(['BREAKOUT'],breakout=True),3*T);self.assertEqual(q['status'],'SWITCH_RESEARCH')
  r=a.decide(q,signal(['PULLBACK'],retest=True),4*T);self.assertEqual(r['current'],'PULLBACK');self.assertEqual(len(r['history']),4)
 def test_valid_intermediate_observations_allow_later_switch(self):
  o=a.decide(None,signal(['REBOUND']),T)
  p=a.decide(o,signal(),2*T);self.assertEqual(p['status'],'CONTINUITY_OBSERVE');self.assertIsNone(p['current']);self.assertEqual(p['activeRoute'],'REBOUND')
  q=a.decide(p,signal(['PULLBACK'],defense=True),3*T);self.assertEqual(q['status'],'SWITCH_RESEARCH');self.assertEqual(q['previous'],'REBOUND')
 def test_anchor_loss_and_4h_expiry(self):
  sc=signal(['BREAKOUT'],price=110);sc['qualified']['BREAKOUT']['invalidation']={'resistance':105}
  o=a.decide(None,sc,T);p=a.decide(o,signal(price=104),2*T);self.assertEqual(p['status'],'INVALIDATED');self.assertIsNone(p['activeRoute'])
  for i in range(2,19):o=a.decide(o,signal(price=110),i*T)
  self.assertIsNone(o['activeRoute'])
 def test_kst_four_hour_alignment(self):
  t=int(datetime.datetime(2026,12,19,9,15,tzinfo=a.KST).timestamp()*1000);end=int(datetime.datetime(2026,12,19,8,0,tzinfo=a.KST).timestamp()*1000)
  self.assertIn('4h',a.frames({'frames':{'4h':{'status':'HEURISTIC_ONLY','end':end,'lastClose':1}}},t))
 def test_ambiguous(self):
  o=a.decide(None,signal(['REBOUND']),T)
  p=a.decide(o,signal(['PULLBACK','REBOUND'],defense=True),2*T);self.assertEqual(p['status'],'AMBIGUOUS_HOLD');self.assertIsNone(p['current']);self.assertEqual(p['lastConfirmed'],'REBOUND')
 def test_gap_not_switch(self):
  o=a.decide(None,signal(['REBOUND']),T)
  p=a.decide(o,signal(['PULLBACK'],defense=True),3*T);self.assertEqual(p['status'],'REOBSERVED');self.assertFalse(p['transitionConfirmed'])
 def test_latest_signal_not_switch(self):
  o=a.decide(None,signal(['REBOUND']),T)
  p=a.decide(o,signal(['MOMENTUM']),2*T);self.assertEqual(p['status'],'TRANSITION_UNPROVEN');self.assertIsNone(p['current'])
 def test_data_loss_separate_from_price_loss(self):
  o=a.decide(None,signal(['PULLBACK']),T)
  u=a.decide(o,signal(valid=False),2*T);self.assertEqual(u['status'],'UNVERIFIED')
  p=a.decide(o,signal(['REBOUND'],supportLoss=True),2*T);self.assertEqual(p['status'],'INVALIDATED');self.assertIsNone(p['current'])
 def test_downtrend_never_pullback(self):
  o=a.decide(None,signal(['REBOUND']),T)
  p=a.decide(o,signal(['PULLBACK'],defense=True,trends={'1h':'DOWN','15m':'UP'}),2*T);self.assertEqual(p['status'],'TRANSITION_UNPROVEN')
 def test_exit_styles(self):
  for r,s in [('REBOUND','FIRST_RESISTANCE_TIME_REVIEW'),('PULLBACK','STRUCTURE_TRAIL_REVIEW'),('BREAKOUT','BREAKOUT_TRAIL_REVIEW')]:
   x=signal([r]);self.assertEqual(a.exit_style(x,a.decide(None,x,T)),s)
  x=signal(['REBOUND'],supportLoss=True);self.assertEqual(a.exit_style(x,a.decide(None,x,T)),'PROTECT_STRUCTURE_FAILURE')
 def test_checkpoint_today_reset_and_no_previous_day_requirement(self):
  t=int(datetime.datetime(2026,12,19,0,15,tzinfo=a.KST).timestamp()*1000);mid=t-T;st=mid-96*T
  def b(i,high=101):return dict(time=st+(i-1)*T,end=st+i*T,open=100,close=100,high=high,low=99,volume=1,turnover=100)
  prev=[b(i,150 if i==18 else 101) for i in range(1,97)];cur=b(97,101);base={'dataHealth':[{'tf':'15m','sourceFresh':True,'latest':True,'expected':t}],'candleEnds':{'15m':t}}
  self.assertEqual(a.checkpoint(prev+[cur],base,t)['status'],'NOT_IN_TODAY_COHORT')
  self.assertEqual(a.checkpoint([cur],base,t)['status'],'NOT_IN_TODAY_COHORT')
  self.assertEqual(a.checkpoint(prev,base,t)['status'],'UNVERIFIED_TODAY_FIRST_BAR')
  self.assertIsNone(a.checkpoint(prev+[cur],base,t+T))
  cur['high']=107
  self.assertEqual(a.checkpoint([cur],base,t)['status'],'TODAY_7PCT_COHORT')
  self.assertEqual(a.checkpoint([cur,cur],base,t)['status'],'UNVERIFIED_TODAY_FIRST_BAR')
  base['dailyMover']={'verified':True,'currentKey':'2026-12-19','qualified':True,'peakPct':7}
  self.assertEqual(a.checkpoint([cur],base,t)['status'],'TODAY_7PCT_COHORT')
  base['dailyMover']['currentKey']='2026-12-18'
  self.assertEqual(a.checkpoint([cur],base,t)['reason'],'TODAY_ORIGINAL_CROSSCHECK_MISMATCH')
 def test_verified_levels_pretrigger(self):
  self.assertIsNone(a.level({'support':{'level':100,'confirmedAt':2*T}},'support',2*T))
  self.assertEqual(a.level({'support':{'level':100,'confirmedAt':T}},'support',2*T),100)
 def test_history_bound(self):
  o=None
  for i in range(1,80):
   s=signal(['REBOUND'] if i%2 else [],valid=i%2!=0);o=a.decide(o,s,i*T)
  self.assertLessEqual(len(o['history']),32);self.assertGreater(o['historyPruned'],0)
if __name__=='__main__':unittest.main()
