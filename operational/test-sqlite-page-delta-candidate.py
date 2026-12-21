"""Actual or synthetic fixture only; caller must label provenance.
Usage: BASE TARGET BASE_SHA TARGET_SHA [NEXT_TARGET NEXT_SHA].
All paths are read-only; generated files live under a temp directory.
"""
import importlib.util,pathlib,shutil,tempfile,json,sys
P=pathlib.Path
s=importlib.util.spec_from_file_location('d',P(__file__).with_name('sqlite-page-delta-candidate.py'))
d=importlib.util.module_from_spec(s);s.loader.exec_module(d)
def reject(fn,code):
    try:fn()
    except ValueError as e:
        if str(e)!=code:raise
    else:raise AssertionError('ACCEPTED '+code)
def main(args):
    assert len(args) in (4,6)
    base,target,bsha,tsha,*remaining=args
    with tempfile.TemporaryDirectory(prefix='dark-private-delta-test-') as tmp:
        p=P(tmp);delta=p/'delta';reopened=p/'reopened.sqlite'
        m=d.build(base,target,bsha,tsha,delta);mid=m['manifestSha256']
        proof=d.apply(base,delta,mid,reopened)
        assert proof['exactTargetBytes'] and d.sha(reopened)==tsha
        bad=p/'tamper';shutil.copytree(delta,bad);q=bad/'pages.gz';b=q.read_bytes();q.write_bytes(b[:-1]+bytes([b[-1]^1]))
        reject(lambda:d.apply(base,bad,mid,p/'bad.sqlite'),'PAYLOAD_SHA')
        missing=p/'missing';shutil.copytree(delta,missing);(missing/'pages.gz').unlink()
        reject(lambda:d.apply(base,missing,mid,p/'absent.sqlite'),'DELTA_FILE_SET')
        if bsha!=tsha:
            reject(lambda:d.apply(target,delta,mid,p/'wrong.sqlite'),'SOURCE_HASH_OR_SIZE')
        reject(lambda:d.apply(base,delta,'0'*64,p/'manifestwrong.sqlite'),'MANIFEST_SHA')
        reject(lambda:d.apply(base,delta,mid,reopened),'OUTPUT_EXISTS')
        assert all(not (p/f).exists() for f in ['bad.sqlite','absent.sqlite','wrong.sqlite','manifestwrong.sqlite'])
        result={'first':m,'exactReadback':True,'payloadTamperRejected':True,'missingPayloadRejected':True,'wrongBaseRejected':bsha!=tsha,'wrongManifestRejected':True,'existingOutputPreserved':True,'sourceUnchanged':True,'providerVerified':False}
        if remaining:
            nxt,nsha=remaining;delta2=p/'delta2';out=p/'final.sqlite'
            m2=d.build(target,nxt,tsha,nsha,delta2);proof2=d.apply(reopened,delta2,m2['manifestSha256'],out)
            assert proof2['exactTargetBytes'] and d.sha(out)==nsha and d.sha(nxt)==nsha
            result.update(second=m2,exactTwoDeltaChain=True)
        assert d.sha(base)==bsha and d.sha(target)==tsha
        print(json.dumps(result,separators=(',',':')))
if __name__=='__main__':main(sys.argv[1:])
