"""Synthetic two-run exact membership/equivalence and tampering checks."""
import gzip,hashlib,importlib.util,json,pathlib,shutil,unittest
P=pathlib.Path
def mod(n,p):
 s=importlib.util.spec_from_file_location(n,P(__file__).with_name(p));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
j=mod('journal','observation-journal-candidate.py')
t=mod('linktests','test-scanner-db-link.py')
class JournalTest(t.LinkTest):
 def test_membership_equivalence_and_missing_tampered_records(self):
  d=self.feed();self.call(d);old=self.root/'prior.sqlite';shutil.copyfile(self.db,old)
  p=self.root/'first.gz';a=j.record(self.db,d,p)
  d2=self.feed('124',t.f.SLOT+900000,2)
  src=d2/'state.json.gz';s=json.loads(gzip.decompress(src.read_bytes()))
  bars=s['candles']['markets']['KRW-TEST']['15m'];b={**bars[0]};b['time']+=900000;b['end']+=900000;bars.append(b)
  bz=gzip.compress(json.dumps(s).encode());src.write_bytes(bz);r=json.loads((d2/'latest.json').read_text());h=hashlib.sha256(bz).hexdigest();r['stateReceipt'].update(bytes=len(bz),sha256=h,cacheKey='dark-continuity-v1-'+h);(d2/'latest.json').write_text(json.dumps(r))
  self.call(d2,t.f.SLOT+900000);q=self.root/'second.gz';z=j.record(self.db,d2,q)
  legacy=self.root/'legacy.sqlite';t.m.append.legacy.merge(old,src,d2/'latest.json',legacy)
  pairs=[(p,a['recordSha256']),(q,z['recordSha256'])]
  result=j.compare(self.db,legacy,pairs);self.assertEqual((result['variantsCompared'],result['observationsReconstructed'],result['reobservedVariants']),(2,3,1))
  with self.assertRaisesRegex(ValueError,'JOURNAL_RUN_COVERAGE'):j.compare(self.db,legacy,pairs[1:])
  blob=q.read_bytes();q.write_bytes(blob[:-1]+bytes([blob[-1]^1]))
  with self.assertRaisesRegex(ValueError,'JOURNAL_SHA'):j.compare(self.db,legacy,pairs)
  q.write_bytes(blob)
  # A changed roster/legacy row cannot be silently recovered.
  import sqlite3
  with sqlite3.connect(legacy) as c:c.execute('update live_candle_variants set observations=999')
  with self.assertRaisesRegex(ValueError,'LEGACY_METADATA_MISMATCH'):j.compare(self.db,legacy,pairs)
if __name__=='__main__':unittest.main(verbosity=2)
