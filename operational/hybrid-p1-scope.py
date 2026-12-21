"""Research-only subset P1 continuation. Never writes the full-market tracking file."""
import copy, importlib.util, pathlib
P=pathlib.Path
spec=importlib.util.spec_from_file_location('original_p1',P(__file__).with_name('p1-strategy-continuity.py'))
p1=importlib.util.module_from_spec(spec);spec.loader.exec_module(p1)
STEP=p1.STEP
def require(ok,code):
    if not ok: raise ValueError(code)
def start(full_state,baseline_asof,baseline_id,selected):
    require(full_state.get('schema')==p1.SCHEMA and full_state.get('asOf')==baseline_asof,'BASELINE_STATE_IDENTITY')
    require(str(baseline_id).isdigit() and len(selected)==len(set(selected)) and len(selected)<=30,'SCOPE_IDENTITY')
    old=copy.deepcopy(full_state)
    for s in selected:
        require(any(k.split('|')[0]==s and v.get('currentGrade') in ('B','BPLUS') and v.get('lastObservationAt')==baseline_asof for k,v in old['branches'].items()),'NOT_CURRENT_BASELINE_CANDIDATE')
    return {'schema':'dark-target-continuity-v1','baselineRunId':str(baseline_id),'baselineAsOf':baseline_asof,'asOf':baseline_asof,'selected':list(selected),'p1':old,'observationSlots':{s:baseline_asof for s in selected},'fullMarketAnalysis':False,'ordersEnabled':False,'alertsEnabled':False}
def advance(state,source,reports,requested):
    slot=source['analysisAsOf'];selected=set(requested);old=state['p1']
    require(state.get('schema')=='dark-target-continuity-v1' and state['asOf']==old['asOf'] and slot==state['asOf']+STEP,'NON_ADJACENT_TARGET_SLOT')
    require(state.get('fullMarketAnalysis') is False and state.get('ordersEnabled') is False and state.get('alertsEnabled') is False,'UNSAFE_TARGET_STATE')
    require(bool(selected) and len(requested)==len(selected) and selected<=set(state['selected']) and selected=={r['symbol'] for r in source['results']} and len(source['results'])==len(selected),'TARGET_SCOPE_MISMATCH')
    for s in selected: require(state['observationSlots'].get(s)==slot-STEP,'NON_ADJACENT_SYMBOL')
    scoped=copy.deepcopy(old)
    scoped['branches']={k:v for k,v in scoped['branches'].items() if k.split('|')[0] in selected}
    scoped['primary']={k:v for k,v in scoped.get('primary',{}).items() if k in selected}
    report,new=p1.build(source,reports,scoped)
    # P1 observes the unchanged pipeline over this scope only. Never treat non-selected
    # symbols as absent, or change their last observation/first or last confirmed grades.
    merged=copy.deepcopy(old);merged['asOf']=slot
    merged['branches']={**{k:v for k,v in merged['branches'].items() if k.split('|')[0] not in selected},**new['branches']}
    merged['primary']={**{k:v for k,v in merged.get('primary',{}).items() if k not in selected},**new['primary']}
    result=copy.deepcopy(state);result.update(asOf=slot,p1=merged)
    result['observationSlots'].update({s:slot for s in selected})
    report.update(scopeType='TARGETED_RESEARCH_ONLY',fullMarketAnalysis=False,baselineRunId=state['baselineRunId'],baselineAsOf=state['baselineAsOf'],continuityVerified=True)
    # Grade promotion/downgrade is a research observation only, no orders or alerts.
    return report,result

if __name__=='__main__':
    import argparse,json
    parser=argparse.ArgumentParser()
    for name in ('source','reports','state','out'):parser.add_argument(name,type=P)
    args=parser.parse_args()
    args_input=json.loads(args.state.read_text())
    previous=args_input['previous']
    if args_input['mode']=='FIRST_TARGET':
        state=start(previous,args_input['baselineAsOf'],args_input['baselineRunId'],args_input['selected'])
    else:
        require(args_input['mode']=='TARGET_CONTINUATION','TARGET_INPUT_MODE')
        state=previous
        require(state['baselineRunId']==args_input['baselineRunId'] and state['baselineAsOf']==args_input['baselineAsOf'],'BASELINE_STATE_IDENTITY')
    source=json.loads((args.source/'latest.json').read_text())
    names=['strategy-v108','context-v113','wave-watch-v114',*p1.KINDS.values()]
    reports={n+'-shadow.json':json.loads((args.reports/(n+'-shadow.json')).read_text()) for n in names}
    report,state=advance(state,source,reports,args_input['selected'])
    args.out.mkdir(mode=0o700,exist_ok=False)
    for f,o in [('target-p1-report.json',report),('target-p1-state.json',state)]:
        with (args.out/f).open('x') as file:json.dump(o,file,ensure_ascii=False,separators=(',',':'),allow_nan=False)
