import importlib.util,pathlib,unittest
P=pathlib.Path(__file__).with_name('p1-strategy-continuity.py');s=importlib.util.spec_from_file_location('p1',P);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Test(unittest.TestCase):
 def test_threshold(self):
  for g,v in [('A',80),('BPLUS',75),('B',65),('C',50)]: self.assertTrue(m.grade_ok(g,v))
  self.assertFalse(m.grade_ok('A',79));self.assertFalse(m.grade_ok('BPLUS',80));self.assertFalse(m.grade_ok('B',75))
 def test_lifecycle(self):
  t=900000;old,e=m.lifecycle(None,'B',False,t,[],True);self.assertEqual(e,'FIRST')
  new,e=m.lifecycle(old,'BPLUS',False,t+900000,[],True);self.assertEqual(e,'UPGRADE');self.assertEqual(new['firstGrade'],'B')
  same,e=m.lifecycle(new,'BPLUS',False,t+1800000,[],True);self.assertEqual(e,'UNCHANGED'); self.assertEqual(len(same['history']),2)
  down,e=m.lifecycle(same,'B',False,t+2700000,[],True);self.assertEqual(e,'DOWNGRADE')
  unk,e=m.lifecycle(down,None,False,t+3600000,[],False);self.assertEqual(e,'UNVERIFIED');self.assertEqual(unk['lastConfirmedGrade'],'B');self.assertIsNone(unk['currentGrade'])
  new,e=m.lifecycle(unk,'A',False,t+4500000,[],True);self.assertEqual(e,'REOBSERVED')
  inv,e=m.lifecycle(new,None,True,t+5400000,[],False);self.assertEqual(e,'INVALIDATED')
 def test_gap(self):
  old,_=m.lifecycle(None,'B',False,900000,[],True);new,e=m.lifecycle(old,'A',False,2700000,[],True);self.assertEqual(e,'REOBSERVED')
 def test_flow_and_grade(self):
  b={'grade':'BPLUS','score':76,'coreWindows':{'15m':'OK','1h':'OK'},'evidenceFamilies':['PRICE','VOLUME']}
  self.assertEqual(m.branch_grade(b,{'dataStatus':'PARTIAL'}),'BPLUS');self.assertIsNone(m.branch_grade(b,{'dataStatus':'INVALID'}))
  b['evidenceFamilies']=['PRICE','PRICE'];self.assertIsNone(m.branch_grade(b,{'dataStatus':'OK'}))
  b['evidenceFamilies']=['PRICE','VOLUME'];b['coreWindows']['1h']='UNKNOWN_GAP';self.assertIsNone(m.branch_grade(b,{'dataStatus':'OK'}))
 def test_special_not_fake(self):
  d=m.current_special({'dataStatus':'INVALID','dailyMover':{'qualified':True,'verified':True},'day7History':True},900000);self.assertEqual(d['day7'],'UNVERIFIED')
  d=m.current_special({'dataStatus':'OK','dailyMover':{'qualified':True,'verified':True},'day7History':True,'divergences':[{'tf':'15m','side':'bull','confirmed':True,'time':900000}]},900000);self.assertEqual(d['day7'],'OBSERVED');self.assertEqual(d['divergences'],[])
 def test_plan(self):
  p={'referenceEntry':100,'stopTrigger':95,'stopLimit':94,'target1':110,'netRR':1.6,'plannedLossPct':6,'plannedGainPct':10,'stopQuantityPct':100}
  self.assertEqual(m.safe_plan(p),p);p['stopQuantityPct']=50;self.assertIsNone(m.safe_plan(p))
if __name__=='__main__':unittest.main()
