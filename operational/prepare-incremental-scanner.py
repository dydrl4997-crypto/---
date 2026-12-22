"""Generate an opt-in scanner copy. No source ZIP or original module modified."""
import hashlib,pathlib,shutil,sys
P=pathlib.Path
src,dest=map(P,sys.argv[1:3])
path=src/'server'/'stability-v104.mjs'
original=path.read_bytes()
assert hashlib.sha256(original).hexdigest()=='aa87a00b0bb6e6feb8fef59b46527dc696c1da3d521c8eef059fb3c8b9369963','UNREVIEWED_ENGINE'
assert not dest.exists(),'DEST_EXISTS'
s=original.decode()
old='collectOfficialNotices=true,originalSampleLimit=8}={})'
new='collectOfficialNotices=true,originalSampleLimit=8,primaryFrameProvider=null}={})'
assert s.count(old)==1;s=s.replace(old,new,1)
old="""    if(tf!=='15m'&&verified[symbol]?.[tf]===end&&cached.at(-1)?.end===end){try{inspectBars(cached,u,startedAt);f={bars:cached.slice(-200),archive:cached,meta:{sourceFresh:true,recovered:0,requests:0,notes:['동일 확정봉 검증 백업 재사용']}};mt.cacheHits++;}catch{}}
    if(!f){f=await collectFrame({api:counted,market:symbol,tf,now:startedAt,cached,wait,guard,repair:false});mt.primaryFrames++;}"""
new="""    if(primaryFrameProvider){
      f=await primaryFrameProvider({api:counted,market:symbol,tf,now:startedAt,cached,verifiedEnd:verified[symbol]?.[tf],wait,guard});
      if(f.meta.sourceFresh&&f.meta.requests===0)mt.cacheHits++;else mt.primaryFrames++;
    }else{
"""+old+"""
    }"""
assert s.count(old)==1;s=s.replace(old,new,1)
shutil.copytree(src,dest)
out=dest/'server'/'stability-v104.mjs';out.write_bytes(s.encode())
assert path.read_bytes()==original
print('DARK_UPGRADE_COPY original='+hashlib.sha256(original).hexdigest()+' candidate='+hashlib.sha256(out.read_bytes()).hexdigest())
