"""Synthetic transaction, deduplication and fail-closed regression (offline)."""
import importlib.util,json,pathlib,sqlite3,tempfile,unittest
P=pathlib.Path
def load(name,path):
 s=importlib.util.spec_from_file_location(name,P(__file__).with_name(path));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
a=load('append','append-live-db.py');fixtures=load('fixtures','test-db-recovery.py')
class Tests(unittest.TestCase):
 def test_transactions(self):
  with tempfile.TemporaryDirectory() as d:
   root=P(d);original=root/'original.sqlite';active=root/'active.sqlite'
   with sqlite3.connect(original) as c:
    c.execute('CREATE TABLE candle_variants(market TEXT,unit INTEGER,start_ms INTEGER,end_ms INTEGER,open REAL,high REAL,low REAL,close REAL,volume REAL,turnover REAL,source_mask INTEGER)')
    c.execute('CREATE VIEW research_candles AS SELECT * FROM candle_variants');c.executescript(a.legacy.SCHEMA)
   before=a.legacy.digest(original);a.init(original,active,before)
   def feed(run,slot,attempts,change=False):
    folder=root/run;folder.mkdir();s=fixtures.state(run,slot,attempts)
    if change:s['candles']['markets']['KRW-TEST']['15m'][0]['close']=10.5
    p,r,rc=fixtures.files(s,folder)
    return p,r
   p,r=feed('100',fixtures.SLOT,1);x=a.append(active,p,r);self.assertEqual(x['newCandleVariants'],1)
   p,r=feed('101',fixtures.SLOT+900000,2);x=a.append(active,p,r);self.assertEqual(x['newCandleVariants'],0);self.assertEqual(x['unchangedCandleVariants'],1);self.assertEqual(x['newTradePages'],0)
   self.assertEqual(a.append(active,p,r)['status'],'ALREADY_IMPORTED')
   p,r=feed('102',fixtures.SLOT+1800000,1)
   with self.assertRaisesRegex(ValueError,'GAP_HISTORY_REGRESSION'):a.append(active,p,r)
   p,r=feed('103',fixtures.SLOT+2700000,3,True);self.assertEqual(a.append(active,p,r)['newCandleVariants'],1)
   with sqlite3.connect(active) as c:
    self.assertEqual(c.execute('pragma integrity_check').fetchone(),('ok',))
    self.assertEqual(c.execute('select count(*) from live_runs').fetchone(),(3,))
    self.assertEqual(c.execute('select count(*) from live_candle_variants').fetchone(),(2,))
    self.assertEqual(c.execute('select count(*) from common_candle_key_status where variants>1').fetchone(),(1,))
    self.assertEqual(c.execute('select count(*) from common_candles').fetchone(),(0,))
    self.assertEqual(c.execute('select count(*) from incremental_run_summary').fetchone(),(3,))
    self.assertEqual(c.execute('select count(*) from live_trade_pages').fetchone(),(1,))
   self.assertEqual(a.legacy.digest(original),before)
   with self.assertRaises(sqlite3.OperationalError):a.append(original,p,r)
if __name__=='__main__':unittest.main()
