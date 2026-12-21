"""Offline fixture only. No live publication or provider access."""
import gzip,hashlib,importlib.util,json,pathlib,sqlite3,tempfile,unittest
P=pathlib.Path

def load(name,path):
    s=importlib.util.spec_from_file_location(name,P(__file__).with_name(path));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=load('link','link-verified-scan.py');f=load('fixture','test-db-recovery.py');SHA='a'*40

class LinkTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=P(self.tmp.name)
        self.base=self.root/'base.sqlite';self.db=self.root/'active.sqlite'
        with sqlite3.connect(self.base) as c:
            c.execute('CREATE TABLE candle_variants(market TEXT,unit INTEGER,start_ms INTEGER,end_ms INTEGER,open REAL,high REAL,low REAL,close REAL,volume REAL,turnover REAL,source_mask INTEGER)')
            c.execute('CREATE VIEW research_candles AS SELECT * FROM candle_variants');c.executescript(m.append.legacy.SCHEMA)
        self.sha=m.append.legacy.digest(self.base);m.append.init(self.base,self.db,self.sha)
    def feed(self,run='123',slot=f.SLOT,attempts=1,v2=False):
        d=self.root/run;d.mkdir();s=f.state(run,slot,attempts);raw=json.dumps(s).encode()
        if v2:
            rc=f.b.pack(raw,d/'state.bundle');rc['cacheKey']='dark-continuity-v2-'+rc['sha256']
        else:
            bz=gzip.compress(raw);(d/'state.json.gz').write_bytes(bz);sha=hashlib.sha256(bz).hexdigest();rc={'schema':'dark-continuity-v1','runId':run,'asOf':slot,'sha256':sha,'bytes':len(bz),'cacheKey':'dark-continuity-v1-'+sha}
        report={'schema':'dark-live-operational-v1','mode':'LIVE_FULL_RESEARCH','source':'BITHUMB_PUBLIC_REST','runId':run,'commit':SHA,'asOf':slot,'finishedAt':slot+2000,'fullMarketAnalysis':True,'ordersEnabled':False,'alertsEnabled':False,'entryAllowed':False,'scanner_ready':False,'detailScope':1,'tickerUniverse':1,'tickerCoverage':1,'primaryCompleted':1,'valid':1,'partial':0,'invalid':0,'sourceStatus':'OK','rows':[{'symbol':'KRW-TEST','name':'테스트','branches':[{'kind':k,'grade':None,'mode':'RESEARCH_ONLY','entryAllowed':False} for k in ('PULLBACK','REBOUND','MOMENTUM')]}],'stateReceipt':rc}
        (d/'latest.json').write_text(json.dumps(report));return d
    def call(self,d,slot=f.SLOT,historical=False,clock=None):
        return m.link(self.db,d,d.name,SHA,historical,clock or (lambda:slot+3000))
    def counts(self):
        with sqlite3.connect(self.db) as c:return c.execute('select count(*) from live_runs').fetchone()[0]
    def test_v1_then_v2_and_idempotent(self):
        d=self.feed();a=self.call(d);self.assertEqual(a['candleVariantsChecked'],1);self.assertFalse(a['publicationAuthorized']);self.assertEqual(a['reportSha256'],hashlib.sha256((d/'latest.json').read_bytes()).hexdigest());self.assertEqual(self.call(d)['dbStatus'],'ALREADY_IMPORTED')
        v2=self.feed('124',f.SLOT+900000,2,True);b=self.call(v2,f.SLOT+900000);self.assertEqual(b['dbStatus'],'IMPORTED_INCREMENTALLY');self.assertEqual(self.counts(),2)
        with self.assertRaisesRegex(ValueError,'DB_NEWER_THAN_REPORT'):self.call(d,historical=True,clock=lambda:f.SLOT+1800000)
        self.assertEqual(m.append.legacy.digest(self.base),self.sha)
    def test_bad_report_and_corruption(self):
        d=self.feed();r=json.loads((d/'latest.json').read_text());r['rows'][0]['branches'][0]['entryAllowed']=True;(d/'latest.json').write_text(json.dumps(r))
        with self.assertRaisesRegex(ValueError,'BAD_REPORT_ROWS'):self.call(d)
        self.assertEqual(self.counts(),0);r['rows'][0]['branches'][0]['entryAllowed']=False;(d/'latest.json').write_text(json.dumps(r));b=d/'state.json.gz';data=b.read_bytes();b.write_bytes(data[:-1]+bytes([data[-1]^1]))
        with self.assertRaisesRegex(ValueError,'BAD_STATE_SHA'):self.call(d)
        self.assertEqual(self.counts(),0)
    def test_expired_never_current_and_report_conflict(self):
        d=self.feed();late=lambda:f.SLOT+900000
        with self.assertRaisesRegex(ValueError,'EXPIRED_REPORT'):self.call(d,clock=late)
        self.assertEqual(self.counts(),0);a=self.call(d,historical=True,clock=late);self.assertEqual(a['mode'],'HISTORICAL_REPLAY');self.assertFalse(a['publicationAuthorized'])
        r=json.loads((d/'latest.json').read_text());r['rows'][0]['name']='changed';(d/'latest.json').write_text(json.dumps(r))
        with self.assertRaisesRegex(ValueError,'LINK_REPORT_CONFLICT'):self.call(d,historical=True,clock=late)
    def test_committed_db_missing_candle_blocks_receipt(self):
        d=self.feed();m.append.append(self.db,d/'state.json.gz',d/'latest.json')
        with sqlite3.connect(self.db) as c:c.execute('delete from live_candle_variants')
        with self.assertRaisesRegex(ValueError,'DB_CANDLE_MISSING'):self.call(d)
        with sqlite3.connect(self.db) as c:self.assertIsNone(m.existing_receipt(c,'123'))
    def test_expiration_after_commit_and_recovery(self):
        d=self.feed();times=iter((f.SLOT+3000,f.SLOT+900000))
        with self.assertRaisesRegex(ValueError,'EXPIRED_AFTER_DB_COMMIT'):self.call(d,clock=lambda:next(times))
        self.assertEqual(self.counts(),1)
        with sqlite3.connect(self.db) as c:self.assertIsNone(m.existing_receipt(c,'123'))
        self.assertEqual(self.call(d,historical=True,clock=lambda:f.SLOT+900000)['dbStatus'],'ALREADY_IMPORTED')

if __name__=='__main__':unittest.main(verbosity=2)
