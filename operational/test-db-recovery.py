"""Offline synthetic tests. Optional actual archived state test; never publish."""
import base64,gzip,hashlib,importlib.util,json,pathlib,random,sqlite3,sys,tempfile,unittest
import continuity_bundle as b
P=pathlib.Path
spec=importlib.util.spec_from_file_location('checkpoint',P(__file__).with_name('checkpoint-db.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
SLOT=1797855300000
def state(run='123',slot=SLOT,attempts=1):
    t=SLOT-900000; market='KRW-TEST'; key=f'{market}|15m|{t}'
    raw='[{"sequential_id":90071992547409931234},{"sequential_id":90071992547409931234}]'
    q={'symbol':market,'tf':'15m','time':t,'end':SLOT,'firstSeen':SLOT,'attempts':attempts,'nextCheck':slot+900000}
    return {'schema':'dark-continuity-v1','runId':run,'asOf':slot,'candles':{'schema':1,'version':'8.9','dataRevision':'10.4','savedAt':slot+1000,'markets':{market:{'15m':[{'time':t,'end':SLOT,'open':10,'high':12,'low':8,'close':11,'volume':1,'turnover':10}]}},'verified':{market:{'15m':SLOT}}},'operations':{'queue':{key:q}},'tracking':{},'tradePages':{},'rawSamples':[{'market':market,'cursor':None,'raw':raw,'sha256':b.sha(raw.encode())}],'quarantined':[]}
def files(s,folder):
    path=folder/'bundle';rc=b.pack(json.dumps(s,separators=(',',':')).encode(),path)
    rep=folder/'report.json';rep.write_text(json.dumps({'runId':s['runId'],'asOf':s['asOf'],'source':'BITHUMB_PUBLIC_REST','ordersEnabled':False,'alertsEnabled':False,'entryAllowed':False,'scanner_ready':False,'stateReceipt':rc}))
    return path,rep,rc
class Tests(unittest.TestCase):
    def test_bundle_over_old_cap(self):
        with tempfile.TemporaryDirectory() as d:
            s=state();s['tracking']['syntheticNoise']=base64.b64encode(random.Random(7).randbytes(20*1024*1024)).decode()
            raw=json.dumps(s,separators=(',',':')).encode()
            self.assertGreater(len(gzip.compress(raw,compresslevel=9)),18*1024*1024)
            dst=P(d)/'bundle';rc=b.pack(raw,dst)
            self.assertGreater(rc['bytes'],18*1024*1024);self.assertEqual(b.unpack(dst,rc),raw)
            print('SYNTHETIC over old cap: ',rc['bytes'],'bytes')
            f=dst/'part-000.gz';data=f.read_bytes();f.write_bytes(bytes([data[0]^1])+data[1:])
            with self.assertRaisesRegex(ValueError,'PART_SHA'):b.unpack(dst,rc)
            f.write_bytes(data);f.unlink()
            with self.assertRaisesRegex(ValueError,'PART_SET'):b.unpack(dst,rc)
    def test_db_checkpoint_and_queue(self):
        with tempfile.TemporaryDirectory() as d:
            root=P(d);base=root/'base.sqlite'
            with sqlite3.connect(base) as c:
                c.execute('CREATE TABLE candle_variants(market TEXT,unit INTEGER,start_ms INTEGER,end_ms INTEGER,open REAL,high REAL,low REAL,close REAL,volume REAL,turnover REAL,source_mask INTEGER)')
                c.execute('CREATE VIEW research_candles AS SELECT * FROM candle_variants')
                c.executescript(m.legacy.SCHEMA)
            oldhash=m.legacy.digest(base)
            first=root/'first';first.mkdir();path,report,rc=files(state(),first)
            one=root/'one.sqlite';a=m.checkpoint(base,path,report,one)
            self.assertEqual(a['status'],'IMPORTED');self.assertEqual(a['commonCandles'],1)
            self.assertEqual(m.legacy.digest(base),oldhash)
            onehash=m.legacy.digest(one)
            second=root/'second';second.mkdir();p,r,_=files(state('124',SLOT+900000,2),second)
            two=root/'two.sqlite';done=m.checkpoint(one,p,r,two)
            self.assertEqual(done['commonCandles'],1);self.assertEqual(done['liveTradePages'],1);self.assertEqual(done['allGaps'],1)
            with sqlite3.connect(two) as c:
                self.assertEqual(c.execute('select observations from live_candle_variants').fetchone(),(2,))
                self.assertEqual(json.loads(c.execute('select record_json from live_gap_archive').fetchone()[0])['attempts'],2)
                self.assertEqual(c.execute('select count(*) from live_runs').fetchone(),(2,))
            self.assertEqual(m.legacy.digest(one),onehash)
            with self.assertRaisesRegex(ValueError,'OUTPUT_EXISTS'):m.checkpoint(one,p,r,two)
            dup=m.checkpoint(two,p,r,root/'dup.sqlite');self.assertEqual(dup['status'],'ALREADY_IMPORTED')
            third=root/'bad';third.mkdir();p,r,_=files(state('125',SLOT+1800000,1),third)
            with self.assertRaisesRegex(ValueError,'GAP_HISTORY_REGRESSION'):m.checkpoint(two,p,r,root/'bad.sqlite')
            self.assertFalse((root/'bad.sqlite').exists())
if __name__=='__main__':unittest.main()
