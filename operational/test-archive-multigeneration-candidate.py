"""Private actual two-input commit/crash/concurrency rehearsal.
JSON arguments contain only paths and expected hashes. No provider or raw uploads.
Crash injection is process EXIT (not power loss). No production candidate modification.
"""
import importlib.util,json,os,pathlib,subprocess,sys,tempfile
P=pathlib.Path
s=importlib.util.spec_from_file_location('a',P(__file__).with_name('archive-checkpoint-candidate.py'))
a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
def checked(v,code):
    if not v:raise AssertionError(code)
def launch(root,expected,argsfile,mode):
    return subprocess.Popen([sys.executable,__file__,'child',str(root),expected,str(argsfile),mode],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
def collect(proc):
    o,e=proc.communicate(timeout=240)
    return proc.returncode,o,e
def child(root,expected,argsfile,mode):
    args=json.loads(P(argsfile).read_text())
    if mode=='crash-before-pointer':
        original=a.os.replace
        def inject(src,dst):
            if P(dst)==P(root)/'pointer.json':os._exit(91)
            return original(src,dst)
        a.os.replace=inject
    try:print(json.dumps(a.stage_and_publish(root,expected,*args),separators=(',',':')))
    except ValueError as e:
        if str(e)=='POINTER_CAS':sys.exit(92)
        raise
def run(oldfile,newfile):
    oldargs=json.loads(P(oldfile).read_text());newargs=json.loads(P(newfile).read_text())
    checked(len(oldargs)==len(newargs)==9,'ARGS')
    inputs=[(args[n],args[n+4]) for args in (oldargs,newargs) for n in range(4)]
    checked(all(a.digest(p)==h for p,h in inputs),'SOURCE_BEFORE')
    with tempfile.TemporaryDirectory(prefix='dark-actual-2gen-') as t:
        root=P(t)/'store';a.init(root)
        old=a.stage_and_publish(root,'NONE',*oldargs)
        oldptr=old['pointerSha256'];oldgen=root/'generations'/old['manifestSha256']
        checked(a.read_current(root)['pointerSha256']==oldptr,'OLD_VISIBLE')
        rc,_,_=collect(launch(root,oldptr,newfile,'crash-before-pointer'))
        checked(rc==91,'CRASH_NOT_TRIGGERED')
        checked(a.pointer(root)[1]==oldptr and a.read_current(root)['pointerSha256']==oldptr,'OLD_NOT_PRESERVED')
        gens=[d for d in (root/'generations').iterdir() if d.is_dir() and not d.name.startswith('.')]
        checked(len(gens)==2,'ORPHAN_GENERATION_MISSING')
        orphan=next(d for d in gens if d!=oldgen);m,_=a.verify(orphan,orphan.name)
        checked(m['slot']>old['slot'] and m['rawSha256']==newargs[-1],'ORPHAN_PROOF')
        # Actual separate writers with same expected old pointer. One accepts existing
        # verified orphan; the other exits with CAS mismatch. No duplicate market scan.
        contenders=[launch(root,oldptr,newfile,'normal') for _ in range(2)]
        results=[collect(p) for p in contenders]
        checked(sorted(r[0] for r in results)==[0,92],'RACE_RESULT '+str([r[0] for r in results]))
        win=json.loads(next(r[1] for r in results if r[0]==0))
        checked(win['manifestSha256']==orphan.name,'ORPHAN_NOT_REUSED')
        current=a.read_current(root)
        checked(current['pointerSha256']==win['pointerSha256'] and current['rawSha256']==newargs[-1],'CURRENT_MISMATCH')
        checked(a.verify(oldgen,oldgen.name)[0]['rawSha256']==oldargs[-1],'OLD_GENERATION_CHANGED')
        checked(all(a.digest(p)==h for p,h in inputs),'SOURCE_AFTER')
        # Reopen through independent interpreter (candidate CLI).
        re=json.loads(subprocess.check_output([sys.executable,str(P(__file__).with_name('archive-checkpoint-candidate.py')),'read',str(root)],text=True))
        checked(re==current,'INDEPENDENT_READBACK')
        return {'oldRun':old['runId'],'oldSlot':old['slot'],'oldManifest':old['manifestSha256'],'oldPointer':oldptr,'oldRawSha256':old['rawSha256'],'oldSnapshotBytes':old['snapshotBytes'],'newRun':win['runId'],'newSlot':win['slot'],'newManifest':win['manifestSha256'],'newPointer':win['pointerSha256'],'newRawSha256':win['rawSha256'],'newSnapshotBytes':win['snapshotBytes'],'crashExit':91,'oldVisibleAfterCrash':True,'verifiedOrphanReused':True,'raceExits':sorted(r[0] for r in results),'oldGenerationReverified':True,'separateProcessReadback':True,'sourceHashesUnchanged':True,'providerVerified':False,'powerLossVerified':False}
if __name__=='__main__':
    if sys.argv[1]=='child':child(*sys.argv[2:])
    else:print(json.dumps(run(*sys.argv[1:]),separators=(',',':')))
