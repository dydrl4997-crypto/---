"""Offline status update and transport validation; never publish to GitHub."""
import hashlib,importlib.util,json,pathlib,tempfile,unittest,sys
P=pathlib.Path
spec=importlib.util.spec_from_file_location('mod',P(__file__).with_name('publish-attempt-status.py'));mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
spec=importlib.util.spec_from_file_location('verify',P(__file__).with_name('verify-delivered-state.py'));verify=importlib.util.module_from_spec(spec);spec.loader.exec_module(verify)
SLOT=1797855300000
class Tests(unittest.TestCase):
 def test_status_never_replaces_report(self):
  with tempfile.TemporaryDirectory() as d:
   root=P(d);report=root/'latest.json';target=root/'attempt-status.json';src=root/'incoming'
   report.write_text(json.dumps({'runId':'1','asOf':SLOT-900000,'finishedAt':SLOT-800000}))
   old=report.read_bytes()
   def publish(run,slot,at):
    src.write_text(json.dumps(mod.mod.build(run,slot,at,'STATE_SIZE_LIMIT','STATE_SEAL')))
    return mod.publish(src,report,target,run)
   self.assertEqual(publish('2',SLOT,SLOT+5000),'STATUS_UPDATED')
   first=target.read_bytes();self.assertEqual(report.read_bytes(),old)
   self.assertEqual(publish('3',SLOT-900000,SLOT+10000),'STALE_ATTEMPT')
   self.assertEqual(first,target.read_bytes())
   self.assertEqual(publish('4',SLOT,SLOT+4000),'STALE_ATTEMPT')
   self.assertEqual(publish('4',SLOT+900000,SLOT+910000),'STATUS_UPDATED')
   self.assertEqual(report.read_bytes(),old)
   report.write_text(json.dumps({'runId':'5','asOf':SLOT+1800000,'finishedAt':SLOT+1801000}))
   self.assertEqual(publish('4',SLOT+900000,SLOT+910000),'STALE_OR_ALREADY_PUBLISHED')
   with self.assertRaises(ValueError):mod.publish(src,report,report,'4')
 def test_invalid_status_rejected(self):
  with tempfile.TemporaryDirectory() as d:
   root=P(d);src=root/'save';r=root/'latest';out=root/'fail'
   src.write_text(json.dumps({**mod.mod.build('2',SLOT,SLOT+1000,'STATE_SIZE_LIMIT','STATE_SEAL'),'raw_market_data':'unsafe'}))
   with self.assertRaises(ValueError):mod.publish(src,r,out,'2')
   self.assertFalse(out.exists())
if __name__=='__main__':unittest.main()
