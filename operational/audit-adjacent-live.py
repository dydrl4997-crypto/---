"""Isolated actual adjacent-slot evidence. No raw bytes in output; no remote writes."""
import argparse, collections, gzip, hashlib, json, os, pathlib, sqlite3, time
import importlib.util
spec=importlib.util.spec_from_file_location('verifier',pathlib.Path(__file__).with_name('verify-delivered-state.py'))
verifier=importlib.util.module_from_spec(spec);spec.loader.exec_module(verifier);read_state=verifier.read_state
from continuity_bundle import pack, unpack, SCHEMA
P=pathlib.Path
def h(b): return hashlib.sha256(b).hexdigest()
def load(p): return json.loads(P(p).read_bytes())
def get(d):
    d=P(d); r=load(d/'latest.json'); return r,read_state(r,d)
def out(tag,x): print(tag,json.dumps(x,separators=(',',':')),flush=True)
def convert(src,dst):
    src,dst=P(src),P(dst);r,s=get(src);dst.mkdir()
    rc=r['stateReceipt'];raw=gzip.decompress((src/'state.json.gz').read_bytes()) if rc['schema']=='dark-continuity-v1' else unpack(src/'state.bundle',rc)
    new=pack(raw,dst/'state.bundle')
    new.update(artifact='dark-auto-publication',cacheKey='dark-continuity-v2-'+new['sha256'])
    r['stateReceipt']=new;(dst/'latest.json').write_text(json.dumps(r,separators=(',',':')))
    assert unpack(dst/'state.bundle',new)==raw and read_state(r,dst)==s
    parts=len(load(dst/'state.bundle'/'manifest.json')['chunks'])
    # Demonstrate missing-part fail-closed using reversible rename in isolated copy.
    file=dst/'state.bundle'/'part-000.gz';temp=dst/'part-000.hold';file.rename(temp)
    try:
        try: read_state(r,dst)
        except ValueError: pass
        else: raise AssertionError('MISSING_PART_ACCEPTED')
    finally: temp.rename(file)
    assert read_state(r,dst)==s
    metrics={k:{'rawBytes':len(b),'gzip3StandaloneBytes':len(gzip.compress(b,compresslevel=3,mtime=0))} for k,v in s.items() if k in ('candles','operations','tracking','tradePages','rawSamples','quarantined') for b in [json.dumps(v,separators=(',',':'),ensure_ascii=False).encode()]}
    out('DARK_ACTUAL_V2_PRIVATE',{'runId':r['runId'],'slot':r['asOf'],'sourceReceipt':rc,'v2Receipt':new,'parts':parts,'rawBytes':len(raw),'rawSha256':h(raw),'missingPartRejected':True,'sizeStandaloneNotAdditive':metrics})
def audit(prior,current,db,receipt,reportpath):
    a,sa=get(prior);b,sb=get(current);qa=sa['operations']['queue'];qb=sb['operations']['queue'];shared=qa.keys()&qb.keys()
    bad=[k for k in shared if qa[k]['firstSeen']!=qb[k]['firstSeen'] or qa[k]['attempts']>qb[k]['attempts']]
    assert not bad,'QUEUE_HISTORY_REGRESSION'
    assert b['continuity']['mode']=='RESTORED' and b['continuity']['priorRunId']==a['runId'] and b['continuity']['priorAsOf']==a['asOf']
    assert all(x.get('adaptive',{}).get('positionAction')=='NO_POSITION_INPUT' and all(y['entryAllowed'] is False and y.get('research',{}).get('currentGrade') in (None,y['grade']) for y in x['branches']) for x in b['rows'])
    with sqlite3.connect(db) as c:
        assert c.execute('pragma integrity_check').fetchone()==('ok',)
        runs=c.execute('select run_id,as_of,sha256 from live_runs order by as_of').fetchall()
        assert runs[-1]==(b['runId'],b['asOf'],b['stateReceipt']['sha256'])
        assert c.execute('select report_sha256 from scanner_link_receipts where run_id=?',(b['runId'],)).fetchone()==(h(P(current,'latest.json').read_bytes()),)
        detail=c.execute('select new_variants,reused_variants,new_trade_pages,active_gap_keys from incremental_run_summary where run_id=?',(b['runId'],)).fetchone()
        count={t:c.execute(f'select count(*) from {t}').fetchone()[0] for t in ('live_candle_variants','live_trade_pages','live_gap_archive','common_conflicts')}
        seen=c.execute('select count(*) from live_candle_variants where last_run<>? and observations=1',(b['runId'],)).fetchone()[0]
    result={'actualGitHubRunId':os.environ['GITHUB_RUN_ID'],'scanId':b['runId'],'priorScanId':a['runId'],'slot':b['asOf'],'priorSlot':a['asOf'],'adjacent':b['asOf']-a['asOf']==900000,'scope':b['detailScope'],'valid':b['valid'],'partial':b['partial'],'invalid':b['invalid'],'requests':b['requests'],'requestErrors':b['requestErrors'],'quoteFresh':b['quoteFresh'],'cacheHits':b['continuity']['cacheHits'],'tradeAudit':b['continuity']['tradeAudit'],'queue':{'previous':len(qa),'current':len(qb),'shared':len(shared),'new':len(qb.keys()-qa.keys()),'inactiveNotResolved':len(qa.keys()-qb.keys()),'firstSeenPreserved':len(shared),'attemptsNondecreasing':len(shared)},'dbTotals':count,'dbDelta':dict(zip(('newVariants','reusedVariants','newTradePages','activeGaps'),detail)),'dbBytes':P(db).stat().st_size,'retainedOldObservationMetadataCount':seen,'receipt':load(receipt),'stateReceipt':b['stateReceipt'],'p1':{k:b['p1'].get(k) for k in ('counts','watchCandidates','watchSelected','fiveMinuteStatuses','checkpoint0015')},'adaptive':{k:b['adaptive'].get(k) for k in ('counts','cohorts','switches','performanceVerified','positionInputStatus')},'reobservationPolicyEquivalent':False,'remoteDurabilityVerified':False,'published':False}
    # Exact same-day high/open cohort audit only at 00:15 KST. Original predicate remains untouched.
    if ((b['asOf']+32400000)//60000)%1440==15:
        evidence=collections.Counter()
        for row in b['rows']:
            sym=row['symbol'];flag=row.get('adaptive',{}).get('checkpoint0015') or {};st=flag.get('status','MISSING')
            evidence[st]+=1
            if st in ('TODAY_7PCT_COHORT','NOT_IN_TODAY_COHORT'):
                matches=[bar for bar in sb['candles']['markets'].get(sym,{}).get('15m',[]) if bar['time']==b['asOf']-900000 and bar['end']==b['asOf']]
                assert len(matches)==1,'COHORT_NO_EXACT_CANDLE'
                bar=matches[0];peak=(bar['high']/bar['open']-1)*100
                assert (peak>=7-1e-10)==(st=='TODAY_7PCT_COHORT'),'COHORT_PCT_MISMATCH'
                evidence['ARITHMETIC_CROSSCHECK_PASS']+=1
        result['0015IndependentArithmetic']=dict(evidence)
    P(reportpath).write_text(json.dumps(result,separators=(',',':')))
    out('DARK_ADJACENT_SCAN_AUDIT',result)
if __name__=='__main__':
    import sys
    if sys.argv[1]=='convert': convert(*sys.argv[2:])
    elif sys.argv[1]=='audit': audit(*sys.argv[2:])
