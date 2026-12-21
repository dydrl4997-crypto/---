"""Public synthetic fixture ONLY. No live market state or credentials leave runner."""
import hashlib,importlib.util,json,pathlib,random,shutil,sqlite3,sys,tempfile
P=pathlib.Path
s=importlib.util.spec_from_file_location('delta',P(__file__).with_name('sqlite-page-delta-candidate.py'))
d=importlib.util.module_from_spec(s);s.loader.exec_module(d)
def writer(out):
    out=P(out);out.mkdir()
    base=out/'base.sqlite';rng=random.Random(2048)
    with sqlite3.connect(base) as conn:
        conn.execute('pragma page_size=4096');conn.execute('create table samples (id integer primary key, payload blob)')
        conn.executemany('insert into samples values (?,?)',[(i,rng.randbytes(3000)) for i in range(512)])
    with tempfile.TemporaryDirectory() as tmp:
        target=P(tmp)/'target.sqlite';shutil.copyfile(base,target)
        with sqlite3.connect(target) as conn:
            conn.executemany('update samples set payload=? where id=?',[(rng.randbytes(3000),i) for i in (1,49,127,255,511)])
            conn.execute('insert into samples values (?,?)',(512,rng.randbytes(3000)))
        m=d.build(base,target,d.sha(base),d.sha(target),out/'delta')
        proof=d.apply(base,out/'delta',m['manifestSha256'],P(tmp)/'restored.sqlite')
        assert proof['exactTargetBytes']
    receipt={k:m[k] for k in ('baseSha256','targetSha256','manifestSha256','baseBytes','targetBytes','payloadBytes','changedPages')}
    receipt.update(schema='dark-synthetic-remote-delta-v1',provenance='SYNTHETIC_ONLY')
    print('DARK_REMOTE_DELTA_WRITER '+json.dumps(receipt,separators=(',',':')))
def reader(inp,manifest,base,target):
    inp=P(inp)
    assert {x.name for x in inp.iterdir()}=={'base.sqlite','delta'}
    assert d.sha(inp/'base.sqlite')==base
    with tempfile.TemporaryDirectory() as tmp:
        p=P(tmp);r=d.apply(inp/'base.sqlite',inp/'delta',manifest,p/'restored.sqlite')
        assert r['targetSha256']==target and r['exactTargetBytes']
        bad=p/'tampered';shutil.copytree(inp/'delta',bad);z=bad/'pages.gz';b=z.read_bytes();z.write_bytes(b[:-1]+bytes([b[-1]^1]))
        try:d.apply(inp/'base.sqlite',bad,manifest,p/'bad.sqlite')
        except ValueError as e:assert str(e)=='PAYLOAD_SHA'
        else:raise AssertionError('tamper accepted')
        assert not (p/'bad.sqlite').exists()
    print('DARK_REMOTE_DELTA_READER '+json.dumps({**r,'provenance':'SYNTHETIC_ONLY','tamperRejected':True,'expectedHashesPinnedOutsideArtifact':True},separators=(',',':')))
if __name__=='__main__':
    cmd,*args=sys.argv[1:]
    if cmd=='write':writer(*args)
    elif cmd=='read':reader(*args)
    else:raise ValueError('COMMAND')
