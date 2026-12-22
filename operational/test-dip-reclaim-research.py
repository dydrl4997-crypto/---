import importlib.util,pathlib,unittest,copy
s=importlib.util.spec_from_file_location('dip',pathlib.Path(__file__).with_name('dip-reclaim-research.py'));D=importlib.util.module_from_spec(s);s.loader.exec_module(D)
Q=D.Q;T=1796256000000
class Test(unittest.TestCase):
 def fixture(self,n=2):
  t=T+n*Q;sets={};ends={};health=[]
  for tf,u in [('15m',Q),('1h',4*Q)]:
   end=t//u*u;ends[tf]=end;sets[tf]=[dict(time=end-(50-i)*u,end=end-(49-i)*u,open=100,high=101,low=97,close=100,volume=10,turnover=1000) for i in range(50)];health.append(dict(tf=tf,sourceFresh=True,latest=True,expected=end))
  f=sets['15m'];f[-n].update(open=100,low=96,high=100,close=97,volume=8,turnover=800)
  if n>=2:f[-n+1].update(open=97,low=97,high=102,close=101,volume=15,turnover=1500)
  return dict(dataHealth=health,candleEnds=ends,marketWarning='NONE'),sets,t
 def test_price_activity(self):
  b,s,t=self.fixture();x=D.analyze(b,s,T,t);self.assertTrue(x['candidatePrice']);self.assertTrue(x['candidateActivity']);self.assertFalse(x['entryAllowed'])
 def test_same_bar(self):
  b,s,t=self.fixture(1);self.assertFalse(D.analyze(b,s,T,t)['candidatePrice'])
 def test_target_same_bar_excluded(self):
  b,s,t=self.fixture();s['15m'][-1]['high']=105;self.assertFalse(D.analyze(b,s,T,t)['candidatePrice'])
 def test_target_before_dip(self):
  b,s,t=self.fixture();s['15m'][-2]['high']=104;self.assertEqual(D.analyze(b,s,T,t)['pathStatus'],'DIP_AFTER_TARGET_OR_AMBIGUOUS')
 def test_gap(self):
  b,s,t=self.fixture();s['15m'].pop(-5);self.assertEqual(D.analyze(b,s,T,t)['pathStatus'],'UNVERIFIED')
 def test_stale(self):
  b,s,t=self.fixture();b['dataHealth'][0]['sourceFresh']=False;self.assertFalse(D.analyze(b,s,T,t)['candidatePrice'])
 def test_hour_missing(self):
  b,s,t=self.fixture();s['1h'].pop(-3);x=D.analyze(b,s,T,t);self.assertTrue(x['candidatePrice']);self.assertFalse(x['candidateActivity']);self.assertIsNone(x['hourCloseHeld'])
 def test_low_activity(self):
  b,s,t=self.fixture();s['15m'][-1].update(volume=10,turnover=1000);x=D.analyze(b,s,T,t);self.assertTrue(x['candidatePrice']);self.assertFalse(x['candidateActivity'])
 def test_invalidation(self):
  b,s,t=self.fixture()
  for kwargs in ({'geometry':{'supportLoss':True}},{'flow':{'side':'SELL'}}):self.assertFalse(D.analyze(b,s,T,t,**kwargs)['candidatePrice'])
  b['marketWarning']='WARNING';self.assertFalse(D.analyze(b,s,T,t)['candidatePrice'])
 def test_deduplicate_anchor(self):
  b,s,t=self.fixture();a=dict(asOf=T,grade='BMINUS');x=D.overlays(b,s,{'PULLBACK':[a],'MOMENTUM':[a,dict(asOf=T-Q,grade='B')]},t,None,None,None);self.assertEqual(len(x['observations']),1);self.assertEqual(x['observations'][0]['branches'],['MOMENTUM','PULLBACK']);self.assertEqual(x['candidateCount'],1)
 def test_future_not_consumed(self):
  b,s,t=self.fixture();s['15m'].append({**s['15m'][-1],'end':t+Q,'time':t});self.assertEqual(D.analyze(b,s,T,t)['pathStatus'],'UNVERIFIED')
 def test_no_dip(self):
  b,s,t=self.fixture();s['15m'][-2].update(low=99,close=100);s['15m'][-1].update(open=100,low=99);self.assertEqual(D.analyze(b,s,T,t)['pathStatus'],'NO_DIP')
if __name__=='__main__':unittest.main()
