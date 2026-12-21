"""Local isolated DB+membership+metadata+report generation/pointer rehearsal.
No remote calls, no production publisher. Source must be a quiescent checkpoint.
Full DB copy for this rehearsal is NOT scalable per-slot production I/O.
"""
import contextlib,fcntl,hashlib,importlib.util,json,os,pathlib,shutil,sqlite3,sys,tempfile
P=pathlib.Path
def load():
    s=importlib.util.spec_from_file_location('r',P(__file__).with_name('rehydrate-candle-archive-candidate.py'))
    m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
r=load()
MARK='DARK_LOCAL_CHECKPOINT_ONLY_V1'
FILES=('archive.sqlite','membership.gz','metadata.gz','report.json')
def req(ok,code):
    if not ok:raise ValueError(code)
def encode(o):return json.dumps(o,sort_keys=True,separators=(',',':')).encode()
def sha(b):return hashlib.sha256(b).hexdigest()
def digest(p):return r.j.digest(p)
def syncdir(p):
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)
def write_new(p,b):
    with p.open('xb') as f:f.write(b);f.flush();os.fsync(f.fileno())
def init(root):
    root=P(root);root.mkdir(mode=0o700,parents=False,exist_ok=False)
    write_new(root/'ISOLATED_ONLY',MARK.encode());(root/'generations').mkdir(mode=0o700)
    syncdir(root);syncdir(root.parent)
def checkroot(root):
    root=P(root);req(not root.is_symlink() and (root/'ISOLATED_ONLY').read_text()==MARK,'NOT_ISOLATED_ROOT')
    req((root/'generations').is_dir() and not (root/'generations').is_symlink(),'ROOT_LAYOUT')
    return root
def pointer(root):
    p=root/'pointer.json'
    if not p.exists():return None,'NONE'
    req(p.is_file() and not p.is_symlink() and p.stat().st_size<4096,'POINTER_INVALID')
    b=p.read_bytes();x=json.loads(b);req(x['schema']=='dark-private-archive-pointer-v1','POINTER_SCHEMA')
    req(len(x['generation'])==64 and all(v in '0123456789abcdef' for v in x['generation']),'GENERATION_ID')
    return x,sha(b)
def verify(gen,expected=None):
    gen=P(gen);req(gen.is_dir() and not gen.is_symlink(),'GENERATION_MISSING')
    mp=gen/'manifest.json';req(mp.is_file() and not mp.is_symlink() and mp.stat().st_size<8192,'MANIFEST_MISSING')
    b=mp.read_bytes();mid=sha(b);req(expected is None or mid==expected,'MANIFEST_SHA')
    m=json.loads(b);req(m['schema']=='dark-private-archive-generation-v1' and set(m['files'])==set(FILES),'MANIFEST_SCHEMA')
    req({x.name for x in gen.iterdir()}==set(FILES)|{'manifest.json'},'GENERATION_FILE_SET')
    for f in FILES:
        p=gen/f;v=m['files'][f]
        req(p.is_file() and not p.is_symlink() and p.stat().st_size==v['bytes'] and digest(p)==v['sha256'],'FILE_HASH '+f)
    with r.j.ro(gen/'archive.sqlite') as c:
        req(c.execute('pragma integrity_check').fetchone()==('ok',),'DB_INTEGRITY')
    report=json.loads((gen/'report.json').read_bytes());rc=report['stateReceipt']
    jr=r.j.load_record(gen/'membership.gz',m['files']['membership.gz']['sha256'])
    req((m['runId'],m['slot'],m['stateSha256'],m['reportSha256'])==(report['runId'],report['asOf'],rc['sha256'],digest(gen/'report.json'))==(jr['runId'],jr['slot'],jr['stateSha256'],jr['reportSha256']),'GENERATION_IDENTITY')
    with tempfile.TemporaryDirectory(prefix='dark-private-verify-') as t:
        out=P(t)/'raw'
        restored=r.restore(gen/'archive.sqlite',gen/'membership.gz',m['files']['membership.gz']['sha256'],gen/'metadata.gz',m['files']['metadata.gz']['sha256'],out)
        req(restored['rawSha256']==m['rawSha256'] and restored['exactOriginalBytes'],'RESTORE_RAW_SHA')
    return m,mid
def stage_and_publish(root,expected,db,journal,meta,report,dbsha,jsha,msha,rsha,rawsha):
    root=checkroot(root);sources=dict(zip(FILES,map(P,(db,journal,meta,report))))
    source_hashes=dict(zip(FILES,(dbsha,jsha,msha,rsha)))
    req(not any(P(str(db)+s).exists() for s in ('-wal','-journal','-shm')),'SOURCE_DB_NOT_QUIESCENT')
    req(all(p.is_file() and not p.is_symlink() and digest(p)==source_hashes[k] for k,p in sources.items()),'SOURCE_HASH')
    with (root/'lock').open('a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        old,oldsha=pointer(root);req(oldsha==expected,'POINTER_CAS')
        if old:
            oldm,oldmid=verify(root/'generations'/old['generation'],old['generation'])
            req((oldm['runId'],oldm['slot'],oldm['stateSha256'])==(old['runId'],old['slot'],old['stateSha256']),'OLD_POINTER_IDENTITY')
        rep=json.loads(sources['report.json'].read_bytes());rc=rep['stateReceipt']
        if old:
            req(rep['asOf']>old['slot'],'SLOT_NOT_NEWER')
        metadata={'schema':'dark-private-archive-generation-v1','runId':rep['runId'],'slot':rep['asOf'],'stateSha256':rc['sha256'],'reportSha256':rsha,'rawSha256':rawsha,'files':{}}
        stage=P(tempfile.mkdtemp(prefix='.staged-',dir=root/'generations'))
        temp_pointer=None
        try:
            for k,p in sources.items():
                target=stage/k;shutil.copyfile(p,target)
                with target.open('rb') as f:os.fsync(f.fileno())
                req(digest(target)==source_hashes[k] and digest(p)==source_hashes[k],'SOURCE_CHANGED '+k)
                metadata['files'][k]={'sha256':source_hashes[k],'bytes':target.stat().st_size}
            req(not any(P(str(db)+s).exists() for s in ('-wal','-journal','-shm')),'SOURCE_DB_CHANGED')
            mb=encode(metadata);mid=sha(mb);write_new(stage/'manifest.json',mb);syncdir(stage)
            verify(stage,mid)
            gen=root/'generations'/mid
            if gen.exists():verify(gen,mid)
            else:os.rename(stage,gen);syncdir(root/'generations')
            req(pointer(root)[1]==expected,'POINTER_CAS')
            ptr={'schema':'dark-private-archive-pointer-v1','generation':mid,'runId':rep['runId'],'slot':rep['asOf'],'stateSha256':rc['sha256']}
            fd,tmp=tempfile.mkstemp(prefix='.pointer-',dir=root);temp_pointer=P(tmp)
            with os.fdopen(fd,'wb') as f:f.write(encode(ptr));f.flush();os.fsync(f.fileno())
            os.replace(temp_pointer,root/'pointer.json');syncdir(root)
            return {'manifestSha256':mid,'pointerSha256':sha(encode(ptr)),'runId':rep['runId'],'slot':rep['asOf'],'rawSha256':rawsha,'snapshotBytes':sum(v['bytes'] for v in metadata['files'].values()),'localOnly':True,'providerVerified':False}
        finally:
            if stage.exists():shutil.rmtree(stage)
            if temp_pointer and temp_pointer.exists():temp_pointer.unlink()
def read_current(root):
    root=checkroot(root);p,h=pointer(root);req(p is not None,'NO_POINTER')
    m,mid=verify(root/'generations'/p['generation'],p['generation'])
    req((m['runId'],m['slot'],m['stateSha256'])==(p['runId'],p['slot'],p['stateSha256']),'POINTER_IDENTITY')
    return {'manifestSha256':mid,'pointerSha256':h,'runId':m['runId'],'slot':m['slot'],'rawSha256':m['rawSha256'],'exactReadback':True,'providerVerified':False}
if __name__=='__main__':
    cmd,*args=sys.argv[1:]
    if cmd=='init':init(*args)
    elif cmd=='publish':print(json.dumps(stage_and_publish(*args),separators=(',',':')))
    elif cmd=='read':print(json.dumps(read_current(*args),separators=(',',':')))
    else:raise ValueError('COMMAND')
