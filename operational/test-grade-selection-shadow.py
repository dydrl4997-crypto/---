import importlib.util, pathlib, unittest, copy
spec=importlib.util.spec_from_file_location('grade',pathlib.Path(__file__).with_name('grade-selection-shadow.py'));g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
class Test(unittest.TestCase):
 def base(self):
  p={'referenceEntry':100,'assumedEntryWithSlip':100.1,'stopTrigger':98,'stopLimit':97.8,'target1':106,'netRR':2,'plannedLossPct':3,'plannedGainPct':6,'stopQuantityPct':100}
  return dict(symbol='TEST',kind='PULLBACK',state='REVIEW_SHADOW',grade='BPLUS',score=79,phase='BALANCED_OBSERVED',families=[g.P,g.V],hard=[],veto=[],plan=p,quotePlan=copy.deepcopy(p),corePass=True,coreKnown=True,flow='NEUTRAL',fullActivity=True,turnover24h=300000000,quoteFresh=True,supportLoss=False)
 def result(self,**kw):
  x=self.base();x.update(kw);before=copy.deepcopy(x);z=g.decide(x)
  self.assertEqual(x,before);self.assertFalse(z['entryAllowed']);self.assertFalse(z['ordersEnabled']);self.assertFalse(z['alertsEnabled']);return z
 def test_boundaries(self):
  for s,v in [(49,None),(50,'C'),(64,'C'),(65,'B'),(74,'B'),(75,'BPLUS'),(79,'BPLUS'),(80,'A'),(100,'A'),(101,None)]:self.assertEqual(g.score_grade(s),v)
 def test_bplus(self):self.assertEqual(self.result()['selectionGrade'],'BPLUS')
 def test_a(self):self.assertEqual(self.result(grade='A',score=95,flow='BUY',families=[g.P,g.V,g.F])['selectionGrade'],'A')
 def test_b_watch(self):self.assertEqual(self.result(grade='B',score=70)['status'],'B_WATCH')
 def test_no_duplicate_family(self):self.assertIsNone(self.result(families=[g.P,g.P])['selectionGrade'])
 def test_invalid_grade(self):self.assertIsNone(self.result(score=80)['selectionGrade'])
 def test_sensitive_only(self):self.assertIn('BALANCED_CONFIRMATION_REQUIRED',self.result(phase='SENSITIVE_ONLY')['reasons'])
 def test_flow_missing(self):self.assertEqual(self.result(flow='UNKNOWN')['status'],'BPLUS_CONFIRMATION_PENDING')
 def test_sell(self):self.assertEqual(self.result(flow='SELL')['status'],'RISK_BLOCKED')
 def test_quote_missing(self):self.assertEqual(self.result(quoteFresh=False,quotePlan=None)['status'],'BPLUS_CONFIRMATION_PENDING')
 def test_threshold_risk(self):
  p=self.base()['plan'];p['netRR']=1.49;p['plannedGainPct']=4.47
  self.assertEqual(self.result(plan=p)['status'],'RISK_BLOCKED')
 def test_momentum_cap(self):
  p=self.base()['plan'];p['plannedLossPct']=4.1;p['plannedGainPct']=8.2
  self.assertIn('NET_LOSS_OUTSIDE_CAP',self.result(kind='MOMENTUM',plan=p)['reasons'])
 def test_unverified_core(self):self.assertEqual(self.result(coreKnown=False)['status'],'DATA_UNVERIFIED')
 def test_hard_no_override(self):self.assertEqual(self.result(hard=['VERIFIED_SELL_PRESSURE'])['status'],'RISK_BLOCKED')
 def test_liquidity(self):self.assertIsNone(self.result(turnover24h=299999999)['selectionGrade'])
 def test_no_a_without_flow(self):self.assertIsNone(self.result(grade='A',score=90,families=[g.P,g.V],flow='UNKNOWN')['selectionGrade'])
 def test_reference_loss(self):self.assertEqual(self.result(supportLoss=True)['status'],'RISK_BLOCKED')
 def test_pullback_low_volume(self):self.assertEqual(self.result(fullActivity=False)['selectionGrade'],'BPLUS')
 def test_other_low_volume(self):self.assertEqual(self.result(kind='REBOUND',fullActivity=False)['status'],'RISK_BLOCKED')
 def test_unknown_activity(self):self.assertIsNone(self.result(fullActivity=None)['selectionGrade'])
 def test_data_no_grade(self):self.assertEqual(self.result(grade=None,score=None,state='UNVERIFIED')['status'],'DATA_UNVERIFIED')
 def test_unqualified_grade_history(self):
  z=self.result(firstGrade='B',lastConfirmedGrade='BPLUS',hard=['NET_RR_BELOW_1_5'])
  self.assertEqual((z['observationGrade'],z['firstGrade'],z['lastConfirmedGrade'],z['selectionGrade']),('BPLUS','B','BPLUS',None))
if __name__=='__main__':unittest.main()
