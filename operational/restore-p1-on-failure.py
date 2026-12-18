"""Preserve last verified P1 state while baseline P0 continues."""
import json,pathlib,sys
source,report=map(pathlib.Path,sys.argv[1:3]);prior=source/'previous-tracking.json';target=report/'tracking-state.json'
a=json.loads(target.read_text());p=json.loads(prior.read_text()).get('p1') if prior.exists() else None
if p is not None:a['p1']=p
else:a.pop('p1',None)
tmp=target.with_suffix('.p1-fallback.tmp');tmp.write_text(json.dumps(a,ensure_ascii=False,separators=(',',':')));tmp.replace(target)
(report/'p1-strategy-research.json').unlink(missing_ok=True)
