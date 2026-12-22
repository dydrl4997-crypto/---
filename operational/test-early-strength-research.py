import importlib.util,pathlib,unittest,copy
s=importlib.util.spec_from_file_location('es',pathlib.Path(__file__).with_name('early-strength-research.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
T=1796257800000;Q=900000
class Tests(unittest.TestCase):
 def fixture(self,step=.25,symbol='KRW-A'):
  a=[]
  for i in range(42):
   p=100+i*step;a.append(dict(time=T-(42-i)*Q,end=T-(41-i)*Q,open=p,high=p+1,low=p-1,close=p+.5,volume=10 if i<41 else 20,turnover=1000 if i<41 else 2000))
  return dict(symbol=symbol,dataHealth=[dict(tf='15m',sourceFresh=True,latest=True)],candleEnds={'15m':T}),{'15m':a}
 def test_adx_up(self):
  b,s=self.fixture();x=m.diagnostics(b,s,None,T)['indicators']['15m'];self.assertAlmostEqual(x['adx14'],100);self.assertGreater(x['plusDI14'],x['minusDI14']);self.assertEqual(x['independentEvidenceAdded'],0)
 def test_mfi_cmf(self):
  b,s=self.fixture();x=m.diagnostics(b,s,None,T)['indicators']['15m'];self.assertAlmostEqual(x['mfi14'],100);self.assertAlmostEqual(x['cmf20'],.5)
 def test_relative(self):
  b,s=self.fixture();c,z=self.fixture(0,'KRW-BTC');d=m.diagnostics(b,s,{'source':c,'sets':z},T);self.assertEqual(d['relativeStrength']['status'],'VERIFIED_CLOSED_PRICE_ONLY');self.assertGreater(d['relativeStrength']['relative1hPP'],.5);self.assertGreater(d['lastBarActivity']['volume'],1.25)
 def test_missing_benchmark(self):
  b,s=self.fixture();d=m.diagnostics(b,s,None,T);self.assertEqual(d['relativeStrength']['status'],'UNVERIFIED');x=m.alternatives({'watch':True},{'watch':True},d);self.assertTrue(x['baselineBminus']);self.assertFalse(x['leaderFilterBminus']);self.assertFalse(x['accelerationAddedBminus'])
 def test_gap_and_future(self):
  b,s=self.fixture();s['15m'].pop(-3);self.assertIsNone(m.diagnostics(b,s,None,T)['lastBarActivity']);b,s=self.fixture();s['15m'][-1]['observedAt']=T+1;self.assertIsNone(m.diagnostics(b,s,None,T)['lastBarActivity'])
 def test_alternative(self):
  d={'relativeStrength':{'status':'VERIFIED_CLOSED_PRICE_ONLY','asset1hPct':1.1,'relative1hPP':.7},'lastBarActivity':{'volume':1.4,'turnover':1.4,'closeRising':True}};old={'watch':False,'reasons':['EARLY_ACTIVITY_BELOW_FLOOR']};loose={'watch':True};x=m.alternatives(old,loose,d);self.assertTrue(x['accelerationAddedBminus']);self.assertTrue(x['accelerationUnionBminus']);self.assertFalse(x['gradeOverride']);self.assertFalse(x['entryAllowed'])
  self.assertFalse(m.alternatives(old,loose,d,current_grade='B')['accelerationAddedBminus']);self.assertFalse(m.alternatives(old,loose,d,invalid=True)['accelerationAddedBminus']);old['reasons'].append('CONTEXT_SUPPORT_LOSS');self.assertFalse(m.alternatives(old,loose,d)['accelerationAddedBminus'])
 def test_no_cherry_pick_threshold(self):
  d={'relativeStrength':{'status':'VERIFIED_CLOSED_PRICE_ONLY','asset1hPct':1,'relative1hPP':.49},'lastBarActivity':{'volume':2,'turnover':2,'closeRising':True}};x=m.alternatives({'watch':True},{'watch':True},d);self.assertFalse(x['leaderFilterBminus']);self.assertTrue(x['accelerationUnionBminus'])
 def test_zero_range_and_no_motion(self):
  b,s=self.fixture(0);x=m.diagnostics(b,s,None,T)['indicators']['15m'];self.assertEqual(x['adx14'],0);self.assertEqual(x['mfi14'],50)
if __name__=='__main__':unittest.main()
