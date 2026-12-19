"""Prior research state is retained independently of P0 and P1 publication."""
import json,pathlib,sys
source,report=map(pathlib.Path,sys.argv[1:3]);prior=source/'previous-tracking.json';target=report/'tracking-state.json'
a=json.loads(target.read_text());old=json.loads(prior.read_text()).get('p1',{}).get('adaptive') if prior.exists() else None
if 'p1' in a:
    if old is not None:a['p1']['adaptive']=old
    else:a['p1'].pop('adaptive',None)
tmp=target.with_suffix('.adaptive-fallback.tmp');tmp.write_text(json.dumps(a,ensure_ascii=False,separators=(',',':')));tmp.replace(target)
(report/'adaptive-research.json').unlink(missing_ok=True)
