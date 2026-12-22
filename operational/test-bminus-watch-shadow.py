import importlib.util, pathlib, unittest
sp=importlib.util.spec_from_file_location('b',pathlib.Path(__file__).with_name('bminus-watch-shadow.py'));m=importlib.util.module_from_spec(sp);sp.loader.exec_module(m)
class Tests(unittest.TestCase):
 def fixture(self):
  t=1797854400000;sets={};health=[];ends={}
  for tf,n in m.WINDOWS['PULLBACK'].items():
   u=m.UNITS[tf];end=(t+32400000)//u*u-32400000;ends[tf]=end
   sets[tf]=[dict(time=end-(n-i)*u,end=end-(n-i-1)*u,open=100,high=101,low=99,close=100,volume=10,turnover=1e7) for i in range(n)]
   health.append(dict(tf=tf,sourceFresh=True,latest=True))
  base=dict(marketWarning='NONE',dataHealth=health,candleEnds=ends,turnover24h=3e8)
  branch=dict(state='PREPARING',trend=dict(up=True,atr=2),signals=[dict(level=99,continuous=True)],risks=[],evidence=dict(trigger15=False))
  return base,sets,branch,t
 def runit(self,mod=None,threshold=1):
  b,s,p,t=self.fixture()
  if mod:mod(b,s,p)
  return m.decide_watch(b,s,p,'PULLBACK',t,threshold=threshold)
 def test_early_no_trigger(self):self.assertTrue(self.runit()['watch'])
 def test_weak_threshold(self):self.assertFalse(self.runit(threshold=1.15)['watch'])
 def test_warning(self):self.assertFalse(self.runit(lambda b,s,p:b.update(marketWarning='CAUTION'))['watch'])
 def test_unknown_historical(self):
  x=self.runit(lambda b,s,p:b.update(marketWarning=None));self.assertTrue(x['watch']);self.assertTrue(x['historicalWarningUnknown']);self.assertFalse(x['entryAllowed'])
 def test_low_liquidity(self):self.assertFalse(self.runit(lambda b,s,p:b.update(turnover24h=299999999))['watch'])
 def test_gap(self):self.assertFalse(self.runit(lambda b,s,p:s['15m'].pop(2))['watch'])
 def test_support_failure(self):self.assertFalse(self.runit(lambda b,s,p:p.update(risks=[{'id':'F02'}]))['watch'])
 def test_no_trend(self):self.assertFalse(self.runit(lambda b,s,p:p['trend'].update(up=False))['watch'])
 def test_sell(self):self.assertFalse(self.runit(lambda b,s,p:p['evidence'].update(actualFlow='VERIFIED',buyShare=.4))['watch'])
 def test_sensitive_only(self):self.assertFalse(self.runit(lambda b,s,p:p.update(state='NO_SETUP'))['watch'])
 def test_map_75(self):self.assertEqual(m.map_grade({'grade':'BPLUS','score':79},{'selectionGrade':'BPLUS'},{'watch':True})['grade'],'B')
 def test_old_high_B_safety(self):self.assertIsNone(m.map_grade({'grade':'BPLUS','score':79},{'selectionGrade':None},{'watch':True})['review'])
 def test_new_early(self):
  x=m.map_grade({'grade':None,'score':None},{},{'watch':True});self.assertEqual(x['grade'],'BMINUS');self.assertIsNone(x['score']);self.assertFalse(x['entryAllowed'])
 def test_a_preserved(self):self.assertEqual(m.map_grade({'grade':'A','score':90},{'selectionGrade':'A'},{'watch':True})['review'],'A_REVIEW_SHADOW')
 def test_b_not_automatic(self):self.assertIsNone(m.map_grade({'grade':'B','score':65},{},{'watch':True})['review'])
if __name__=='__main__':unittest.main()
