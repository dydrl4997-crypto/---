"""Private exact SQLite page delta rehearsal, no provider I/O.
Quiescent checkpoint files only. Retain base; restore exclusively to new file.
Physical delta, not logical omission or claimed live persistence.
"""
import gzip,hashlib,json,os,pathlib,shutil,sqlite3,struct,sys,tempfile
P=pathlib.Path
MAX_DB=500*1024*1024 # isolated test guard only, not approved provider limit
def req(ok,code):
    if not ok:raise ValueError(code)
def sha(p):
    with P(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def header(p,expected):
    p=P(p);req(p.is_file() and not p.is_symlink() and not any(P(str(p)+s).exists() for s in ('-wal','-shm','-journal')),'NONQUIESCENT_SOURCE')
    size=p.stat().st_size;req(100<=size<=MAX_DB and sha(p)==expected,'SOURCE_HASH_OR_SIZE')
    with p.open('rb') as f:b=f.read(100)
    req(b[:16]==b'SQLite format 3\0','DB_HEADER')
    page=int.from_bytes(b[16:18],'big');page=65536 if page==1 else page
    req(page in (512,1024,2048,4096,8192,16384,32768,65536) and size%page==0,'PAGE_SIZE')
    with sqlite3.connect(p.resolve().as_uri()+'?mode=ro',uri=True) as c:
        req(c.execute('pragma integrity_check').fetchone()==('ok',),'DB_INTEGRITY')
    req(sha(p)==expected,'SOURCE_CHANGED')
    return size,page
def fsdir(p):
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)
def build(base,target,bsha,tsha,out):
    bsize,page=header(base,bsha);tsize,tpage=header(target,tsha)
    req(page==tpage and tsize>=bsize,'LAYOUT_CHANGED_OR_SHRINK')
    out=P(out);req(not out.exists(),'OUTPUT_EXISTS')
    tmp=P(tempfile.mkdtemp(prefix='.delta-',dir=out.parent))
    try:
        count=0;payload=tmp/'pages.gz'
        with open(base,'rb') as b,open(target,'rb') as t,payload.open('xb') as dest:
            with gzip.GzipFile(fileobj=dest,mode='wb',compresslevel=6,mtime=0) as z:
                for i in range(tsize//page):
                    old=b.read(page);new=t.read(page);req(len(new)==page,'TARGET_TRUNCATED')
                    if old!=new:z.write(struct.pack('>Q',i));z.write(new);count+=1
            dest.flush();os.fsync(dest.fileno())
        req(sha(base)==bsha and sha(target)==tsha,'SOURCE_CHANGED')
        m={'schema':'dark-private-sqlite-page-delta-v1','baseSha256':bsha,'targetSha256':tsha,'baseBytes':bsize,'targetBytes':tsize,'pageSize':page,'changedPages':count,'payloadBytes':payload.stat().st_size,'payloadSha256':sha(payload)}
        mp=tmp/'manifest.json'
        with mp.open('xb') as f:f.write(json.dumps(m,sort_keys=True,separators=(',',':')).encode());f.flush();os.fsync(f.fileno())
        mid=sha(mp);fsdir(tmp);req(not out.exists(),'OUTPUT_EXISTS');os.rename(tmp,out);fsdir(out.parent)
        return {**m,'manifestSha256':mid,'localOnly':True,'providerVerified':False}
    finally:
        if tmp.exists():shutil.rmtree(tmp)
def apply(base,delta,msha,out):
    delta=P(delta);out=P(out);req(not out.exists(),'OUTPUT_EXISTS')
    req(delta.is_dir() and not delta.is_symlink() and {x.name for x in delta.iterdir()}=={'manifest.json','pages.gz'},'DELTA_FILE_SET')
    mp=delta/'manifest.json';zfile=delta/'pages.gz'
    req(mp.is_file() and not mp.is_symlink() and mp.stat().st_size<4096 and sha(mp)==msha,'MANIFEST_SHA')
    m=json.loads(mp.read_text());req(m['schema']=='dark-private-sqlite-page-delta-v1','SCHEMA')
    bsize,page=header(base,m['baseSha256'])
    tsize=m['targetBytes'];count=m['changedPages']
    req(page==m['pageSize'] and bsize==m['baseBytes'] and type(tsize)==int and bsize<=tsize<=MAX_DB and tsize%page==0 and type(count)==int and 0<=count<=tsize//page,'MANIFEST_BOUNDS')
    req(zfile.is_file() and not zfile.is_symlink() and zfile.stat().st_size==m['payloadBytes'] and sha(zfile)==m['payloadSha256'],'PAYLOAD_SHA')
    fd,tem=tempfile.mkstemp(prefix='.rebuild-',dir=out.parent);os.close(fd);tmp=P(tem)
    try:
        shutil.copyfile(base,tmp);last=-1;appended=0
        with tmp.open('r+b') as f,gzip.open(zfile,'rb') as z:
            f.truncate(tsize)
            for _ in range(count):
                idx=z.read(8);req(len(idx)==8,'DELTA_INDEX_MISSING')
                i=struct.unpack('>Q',idx)[0];req(last<i<tsize//page,'DELTA_INDEX_ORDER');last=i
                b=z.read(page);req(len(b)==page,'DELTA_PAGE_MISSING')
                if i>=bsize//page:appended+=1
                f.seek(i*page);f.write(b)
            req(z.read(1)==b'' and appended==((tsize-bsize)//page),'DELTA_LENGTH_OR_APPEND')
            f.flush();os.fsync(f.fileno())
        req(sha(tmp)==m['targetSha256'],'TARGET_SHA')
        header(tmp,m['targetSha256'])
        req(sha(base)==m['baseSha256'] and sha(mp)==msha and sha(zfile)==m['payloadSha256'],'INPUT_CHANGED')
        os.link(tmp,out);fsdir(out.parent)
        return {'targetSha256':m['targetSha256'],'targetBytes':tsize,'manifestSha256':msha,'exactTargetBytes':True,'integrityCheck':'ok','baseUnchanged':True,'providerVerified':False}
    finally:tmp.unlink(missing_ok=True)
if __name__=='__main__':
    cmd,*args=sys.argv[1:]
    result=build(*args) if cmd=='build' else apply(*args) if cmd=='apply' else None
    req(result is not None,'COMMAND')
    print(json.dumps(result,separators=(',',':')))
