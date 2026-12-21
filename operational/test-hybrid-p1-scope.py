import importlib.util,pathlib,copy
P=pathlib.Path(__file__).with_name('hybrid-p1-scope.py');s=importlib.util.spec_from_file_location('scope',P);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
p=m.p1;S=9000000
def fixture(slot,grades):
    symbols=list(grades);base=[{'symbol':s,'dataStatus':'OK','turnover24h':400000000} for s in symbols]
    source={'analysisAsOf':slot,'status':'OK','metrics':{'fullCoverage':True},'results':base}
    def envelope(rows):return {'asOf':slot,'ordersEnabled':False,'alertsEnabled':False,'rows':rows}
    def branch(g):return {'grade':g,'score':{'B':68,'BPLUS':77,'A':85,None:0}[g],'coreWindows':{'15m':'OK','1h':'OK'},'evidenceFamilies':['PRICE','VOLUME','CONTEXT'],'entryAllowed':False}
    reports={'strategy-v108-shadow.json':envelope([{'symbol':s,'branches':{k:branch(grades[s] if k=='PULLBACK' else None) for k in p.KINDS}} for s in symbols])}
    for k,n in p.KINDS.items():
        rows=[{'symbol':s,'state':'WATCH' if grades[s] and k=='PULLBACK' else 'NO_SETUP','entryAllowed':False,'frameDiagnostics':{'15m':{'reason':'OK'}}} for s in symbols]
        reports[n+'-shadow.json']={**envelope([]),'profiles':{'sensitive':{'rows':rows},'balanced':{'rows':rows}}}
    for n in ('context-v113','wave-watch-v114'):reports[n+'-shadow.json']=envelope([{'symbol':s} for s in symbols])
    return source,reports
a,b='KRW-TEST','KRW-OTHER'
src,reps=fixture(S,{a:'B',b:'BPLUS'});_,old=p.build(src,reps)
snapshot=copy.deepcopy(old);state=m.start(old,S,'123',[a,b])
src,reps=fixture(S+m.STEP,{a:'BPLUS'});r,n=m.advance(state,src,reps,[a])
assert r['promotions']==[{'symbol':a,'kind':'PULLBACK','from':'B','to':'BPLUS'}]
assert n['p1']['branches'][b+'|PULLBACK']==snapshot['branches'][b+'|PULLBACK']
assert n['p1']['branches'][a+'|PULLBACK']['firstGrade']=='B'
assert old==snapshot and state['asOf']==S
# Independent full evaluation of exactly the same selected inputs.
src2,reps2=fixture(S+m.STEP,{a:'BPLUS',b:'BPLUS'});full,fullstate=p.build(src2,reps2,old)
assert r['rows'][a]==full['rows'][a]
assert n['p1']['branches'][a+'|PULLBACK']==fullstate['branches'][a+'|PULLBACK']
src,reps=fixture(S+2*m.STEP,{a:None});r2,n2=m.advance(n,src,reps,[a])
assert r2['rows'][a]['branches']['PULLBACK']['transition']=='INVALIDATED'
assert r2['rows'][a]['branches']['PULLBACK']['lastConfirmedGrade']=='BPLUS'
assert n2['p1']['branches'][b+'|PULLBACK']==snapshot['branches'][b+'|PULLBACK']
src,reps=fixture(S+2*m.STEP,{b:'A'})
try:m.advance(n,src,reps,[b])
except ValueError as e:assert str(e)=='NON_ADJACENT_SYMBOL'
else:raise AssertionError('missed observation accepted')
src,reps=fixture(S+3*m.STEP,{a:'A'})
try:m.advance(n,src,reps,[a])
except ValueError as e:assert str(e)=='NON_ADJACENT_TARGET_SLOT'
else:raise AssertionError('missed slot accepted')
print('PASS synthetic P1 full -> targeted slot -> targeted slot, original branch parity, upgrade, invalidation, untouched key preservation, skipped-symbol/slot rejection')
# Execute the actual file-based scoped adapter using synthetic inputs.
import json,tempfile,subprocess,sys
with tempfile.TemporaryDirectory() as temp:
    root=pathlib.Path(temp);source=root/'source';reports=root/'reports';source.mkdir();reports.mkdir()
    x,y=fixture(S+m.STEP,{a:'BPLUS'})
    (source/'latest.json').write_text(json.dumps(x))
    for name,value in y.items():(reports/name).write_text(json.dumps(value))
    inp=root/'input.json';inp.write_text(json.dumps({'mode':'FIRST_TARGET','previous':old,'baselineAsOf':S,'baselineRunId':'123','selected':[a]}))
    out=root/'out'
    subprocess.run([sys.executable,str(P),str(source),str(reports),str(inp),str(out)],check=True)
    r=json.loads((out/'target-p1-report.json').read_text());n=json.loads((out/'target-p1-state.json').read_text())
    assert r['continuityVerified'] and r['fullMarketAnalysis'] is False
    assert n['p1']['branches'][b+'|PULLBACK']==snapshot['branches'][b+'|PULLBACK']
print('PASS isolated CLI writes scoped P1 artifacts; original full state stays unchanged')
