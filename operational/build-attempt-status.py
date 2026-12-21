"""Build a small status-only failure document. No market data or secrets.
Supply observed run metadata only. Does not publish or write network state.
"""
import argparse,json,os,pathlib,re,tempfile
CODES={'STATE_SIZE_LIMIT','STATE_RAW_LIMIT','BUNDLE_TEST_BUDGET_EXCEEDED','STATE_CHECKSUM_MISMATCH','RESULT_EXPIRED','SCAN_FAILED','PUBLICATION_FAILED','UNKNOWN_FAILURE'}
STAGES={'SCAN','STATE_SEAL','PUBLICATION','UNKNOWN'}
def build(run_id,slot,observed_at,code,stage):
    if not re.fullmatch(r'[0-9]{1,30}',str(run_id)) or type(slot) is not int or slot<0 or slot%900000 or type(observed_at) is not int or observed_at<slot or code not in CODES or stage not in STAGES:
        raise ValueError('INVALID_ATTEMPT_STATUS')
    return {'schema':'dark-attempt-status-v1','status':'FAILED','runId':str(run_id),'slot':slot,'observedAt':observed_at,'stage':stage,'code':code}
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('run_id');p.add_argument('slot',type=int);p.add_argument('observed_at',type=int);p.add_argument('code');p.add_argument('stage');p.add_argument('out',type=pathlib.Path)
    a=p.parse_args();s=build(a.run_id,a.slot,a.observed_at,a.code,a.stage)
    a.out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w',dir=a.out.parent,delete=False) as f:
        tmp=f.name;json.dump(s,f,separators=(',',':'));f.flush();os.fsync(f.fileno())
    os.replace(tmp,a.out)
