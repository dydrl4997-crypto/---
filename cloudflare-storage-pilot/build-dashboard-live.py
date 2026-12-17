from pathlib import Path
import re
root=Path(__file__).resolve().parent.parent
def transform(path):
  s=(root/path).read_text()
  s=re.sub(r'^import .*;\s*$', '', s, flags=re.M)
  s=re.sub(r'^export (?=(?:async )?function|const|class)', '', s, flags=re.M)
  return s
def wrap(path, exports):
  return 'const {'+','.join(exports)+'}=(()=>{\n'+transform(path)+'\nreturn {'+','.join(exports)+'};\n})();\n'
proof=transform('cloudflare-storage-pilot/worker.mjs').replace('export default createProofWorker();','return createProofWorker();')
live=(root/'cloudflare-storage-pilot/live-collect.mjs').read_text()
live=re.sub(r'^import .*;\s*$', '', live, flags=re.M)
s='// Generated from the checked DARK pilot modules; default inactive.\n'
s+=wrap('integration/shadow-bridge.mjs',['observationPacket'])
s+=wrap('integration/storage/pilot-store.mjs',['createPilotStore'])
s+=wrap('cloudflare-worker/trade-reconcile.mjs',['publicApi','collectMinutePilot'])
s+=wrap('integration/storage/run-pilot-cycle.mjs',['runPilotCycle'])
s+='const proofWorker=(()=>{\n'+proof+'\n})();\n'+live
(root/'cloudflare-storage-pilot/dashboard-live-bundle.mjs').write_text(s)
