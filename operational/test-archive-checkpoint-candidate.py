"""Reproducible local actual-fixture test; all input hashes must be supplied.
python3 test-archive-checkpoint-candidate.py DB JOURNAL META REPORT DB_SHA J_SHA M_SHA REPORT_SHA RAW_SHA
No uploaded raw data, no provider writes.
"""
import importlib.util,pathlib,sys,tempfile,shutil,os,json
P=pathlib.Path
s=importlib.util.spec_from_file_location('candidate',P(__file__).with_name('archive-checkpoint-candidate.py'))
a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
def reject(fn,expected):
    try:fn()
    except ValueError as e:
        if str(e)!=expected:raise
    else:raise AssertionError(expected+' not rejected')
def main(args):
    assert len(args)==9
    db,j,m,r,dbsha,jsha,msha,rsha,rawsha=args
    with tempfile.TemporaryDirectory(prefix='dark-checkpoint-test-') as temp:
        root=P(temp)/'isolated';a.init(root)
        proof=a.stage_and_publish(root,'NONE',*args)
        read=a.read_current(root);assert read['exactReadback']
        old=proof['pointerSha256'];assert read['pointerSha256']==old
        reject(lambda:a.stage_and_publish(root,'NONE',*args),'POINTER_CAS')
        reject(lambda:a.stage_and_publish(root,old,*args),'SLOT_NOT_NEWER')
        bad=P(temp)/'bad';a.init(bad)
        reject(lambda:a.stage_and_publish(bad,'NONE',*args[:-1],'0'*64),'RESTORE_RAW_SHA')
        assert not (bad/'pointer.json').exists() and not list((bad/'generations').iterdir())
        src=root/'generations'/proof['manifestSha256'];missing=P(temp)/'missing'
        shutil.copytree(src,missing,copy_function=os.link);(missing/'metadata.gz').unlink()
        reject(lambda:a.verify(missing,proof['manifestSha256']),'GENERATION_FILE_SET')
        assert a.pointer(root)[1]==old
        assert [a.digest(p) for p in (db,j,m,r)]==[dbsha,jsha,msha,rsha]
        print(json.dumps({'actualRun':proof['runId'],'rawSha256':rawsha,'manifestSha256':proof['manifestSha256'],'pointerSha256':old,'sourceUnchanged':True,'exactReadback':True,'casReject':True,'sameSlotReject':True,'failedRawShaNoPointer':True,'missingFileReject':True,'providerVerified':False},separators=(',',':')))
if __name__=='__main__':main(sys.argv[1:])
