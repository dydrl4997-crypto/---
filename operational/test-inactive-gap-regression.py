"""Synthetic storage failure reproduction; no market or production data."""
import hashlib, importlib.util, json, pathlib, sqlite3, tempfile, unittest
P=pathlib.Path
spec=importlib.util.spec_from_file_location('a',P(__file__).with_name('append-live-db.py'));a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
spec=importlib.util.spec_from_file_location('f',P(__file__).with_name('test-db-recovery.py'));f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)
class Test(unittest.TestCase):
 def test_inactive_key_reactivation_cannot_reset_history(self):
  with tempfile.TemporaryDirectory() as td:
   p=P(td);base=p/'base.sqlite';db=p/'active.sqlite'
   with sqlite3.connect(base) as c:
    c.execute('CREATE TABLE candle_variants(market TEXT,unit INTEGER,start_ms INTEGER,end_ms INTEGER,open REAL,high REAL,low REAL,close REAL,volume REAL,turnover REAL,source_mask INTEGER)')
    c.execute('CREATE VIEW research_candles AS SELECT * FROM candle_variants');c.executescript(a.legacy.SCHEMA)
   orig=a.legacy.digest(base);a.init(base,db,orig)
   def add(s,label):
    d=p/label;d.mkdir();path,r,_=f.files(s,d);return a.append(db,path,r)
   first=f.state('123',f.SLOT,3);key=next(iter(first['operations']['queue']));old=first['operations']['queue'][key]
   add(first,'one')
   second=f.state('124',f.SLOT+900000,3);second['operations']['queue']={};add(second,'two')
   with sqlite3.connect(db) as c:self.assertEqual(c.execute('select active from live_gap_archive').fetchone(),(0,))
   pre=a.legacy.digest(db);bad=f.state('125',f.SLOT+1800000,1);bad['operations']['queue'][key]['firstSeen']=f.SLOT+1800000
   with self.assertRaisesRegex(ValueError,'GAP_HISTORY_REGRESSION'):add(bad,'bad')
   self.assertEqual(a.legacy.digest(db),pre)
   good=f.state('125',f.SLOT+1800000,4);add(good,'good')
   with sqlite3.connect(db) as c:
    active,first_seen,raw=c.execute('select active,first_seen,record_json from live_gap_archive').fetchone();self.assertEqual((active,first_seen,json.loads(raw)['firstSeen'],json.loads(raw)['attempts']),(1,old['firstSeen'],old['firstSeen'],4));self.assertEqual(c.execute('pragma integrity_check').fetchone(),('ok',))
   self.assertEqual(a.legacy.digest(base),orig)
if __name__=='__main__':unittest.main(verbosity=2)
