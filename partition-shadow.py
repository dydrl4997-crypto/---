"""Offline V108 input-memory experiment. Frozen Engine.run remains unchanged.
Input directory: metadata.json + rows.jsonl. No production writes or network.
"""
import argparse, hashlib, importlib.util, json, pathlib, resource, time
MAX_ROW=4*1024*1024
def load_engine(path):
 spec=importlib.util.spec_from_file_location('frozen_v108',path)
 mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
class Rows:
 def __init__(self,path,manifest):
  self.path=path;self.manifest=manifest
 def __iter__(self):
  digest=hashlib.sha256();seen=set();count=0
  with self.path.open('rb') as f:
   while True:
    line=f.readline(MAX_ROW+1)
    if not line:break
    if len(line)>MAX_ROW or not line.endswith(b'\n'):raise ValueError('INVALID_ROW_SIZE')
    digest.update(line);row=json.loads(line);symbol=row['source']['symbol']
    if symbol in seen:raise ValueError('DUPLICATE_SYMBOL')
    seen.add(symbol);count+=1
    yield row
  if count!=self.manifest['count'] or digest.hexdigest()!=self.manifest['sha256']:raise ValueError('INPUT_INTEGRITY_FAILED')
def main():
 p=argparse.ArgumentParser();p.add_argument('engine',type=pathlib.Path);p.add_argument('root',type=pathlib.Path);p.add_argument('input',type=pathlib.Path);p.add_argument('out',type=pathlib.Path);p.add_argument('--mode',choices=['full','stream'],required=True);p.add_argument('--previous',type=pathlib.Path);a=p.parse_args()
 start=time.monotonic();mod=load_engine(a.engine)
 if a.out.exists():raise ValueError('OUTPUT_EXISTS')
 if a.mode=='full':batch=json.loads(a.input.read_text())
 else:
  manifest=json.loads((a.input/'metadata.json').read_text());batch=manifest['batch'];assert 'rows' not in batch
  batch['rows']=Rows(a.input/'rows.jsonl',manifest)
 prev=json.loads(a.previous.read_text()) if a.previous else None
 result,tracking=mod.Engine(a.root).run(batch,prev)
 mod.save(a.out,{'report':result,'tracking':tracking})
 print(json.dumps({'mode':a.mode,'scope':result['scope'],'peakRssMiB':round(int(next(x.split()[1] for x in pathlib.Path('/proc/self/status').read_text().splitlines() if x.startswith('VmHWM:')))/1024,2),'ms':round((time.monotonic()-start)*1000),'counts':result['counts']}))
if __name__=='__main__':main()
