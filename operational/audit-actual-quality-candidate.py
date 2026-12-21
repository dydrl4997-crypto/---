"""Read-only aggregate audit of original data health and v110 final quote gates.
No live API calls, data repair, grade changes, symbol/price/raw export.
"""
import collections,hashlib,json,pathlib,sys,math
P=pathlib.Path;C=collections.Counter
def req(x,e):
    if not x:raise ValueError(e)
def sha(b):return hashlib.sha256(b).hexdigest()
def quote_reason(row,slot,finished):
    q=row['quote'];price=q.get('price');trade=q.get('tradeAt');gen=q.get('generatedAt');obs=q.get('observedAt')
    if price is None or trade is None or gen is None:
        req(price is None and trade is None and gen is None,'PARTIAL_UNVERIFIED_QUOTE')
        return 'UNVERIFIED','MASKED_SOURCE_INVALID_OR_MISSING',['MASKED_SOURCE_INVALID_OR_MISSING']
    req(isinstance(price,(int,float)) and math.isfinite(price) and price>0 and all(type(v)==int for v in (trade,gen,obs,slot,finished)) and 0<trade<=gen<=obs<=finished,'QUOTE_TIMESTAMP_SHAPE')
    flags=[k for k,v in [('TRADE_BEFORE_SLOT',trade<slot),('TRADE_AGE_GT120S',obs-trade>120000),('GENERATED_AGE_GT30S',obs-gen>30000),('TRADE_AGE_GT60S',obs-trade>60000),('BATCH_OBSERVATION_AGE_GT60S',finished-obs>60000)] if v]
    return ('STALE',flags[0],flags) if flags else ('FRESH','FRESH',[])
def audit(root,published):
    src=P(root);p=json.loads(P(published).read_bytes());sb=(src/'latest.json').read_bytes();qb=(src/'candidate-evidence-v110.json').read_bytes();s=json.loads(sb);q=json.loads(qb)
    req(p['hashes']['snapshot']==sha(sb) and p['hashes']['quotes']==sha(qb),'SOURCE_HASH_MISMATCH')
    req(s['analysisAsOf']==q['asOf']==p['asOf'] and s['finishedAt']==p['scanFinishedAt'] and q['finishedAt']==p['finishedAt'] and q['status']=='COMPLETE','SLOT_IDENTITY')
    source={r['symbol']:r for r in s['results']};pub={r['symbol']:r for r in p['rows']};rows=q['rows'];req(len(source)==len(s['results'])==len(pub)==len(p['rows'])==p['detailScope'] and source.keys()==pub.keys() and set(rows)<=set(source),'MARKET_SCOPE')
    statuses=C();exclusive=C();overlap=C();joint=C();hstats={tf:C() for tf in ('15m','30m','1h','4h')};gap=C();recent=C();volume=C();recent_kind=C();corefatal=C();class_totals=C()
    for sym,r in source.items():
        raw=r.get('dataStatus','UNKNOWN')
        cls='VALID' if r.get('tier')!='U' and raw in ('OK','QUALIFIED','RECOVERED') else 'PARTIAL' if r.get('tier')!='U' and raw=='PARTIAL' else 'INVALID'
        class_totals[cls]+=1
        req(pub[sym]['dataStatus']==raw,'DATA_STATUS_MISMATCH')
        hmap={h['tf']:h for h in r.get('dataHealth',[])}
        if cls=='INVALID':
            fatal=[tf for tf in ('15m','1h','4h') if tf not in hmap or not hmap[tf].get('usable')]
            corefatal['ANY_CORE_UNUSABLE' if fatal else 'CORE_USABLE_OTHER_INVALID']+=1
        for tf,c in hstats.items():
            h=hmap.get(tf)
            if not h:c['missingHealthRow']+=1;continue
            c['healthRows']+=1
            for k,flag in [('unusable',not h.get('usable')),('latestMissing',not h.get('latest')),('sourceNotFresh',not h.get('sourceFresh')),('frameError',bool(h.get('error'))),('recentNeitherCompleteNorReconciled',not h.get('recentComplete') and not h.get('recentReconciled')),('oldUnknownMarkets',bool(h.get('oldUnknown')))]:c[k]+=int(flag)
        for g in r.get('gapTrace',[]):
            gap[g['reason']]+=1
            if g.get('recent'):recent[g['reason']]+=1
        for g in r.get('gapChecks104',[]):
            volume[g.get('volumeEvidence',{}).get('status','UNKNOWN')]+=1
            recent_kind[g.get('kind','UNKNOWN')]+=1
        if sym not in rows:status='NOT_REQUESTED';why=status;flags=[status]
        else:
            status,why,flags=quote_reason(rows[sym],q['asOf'],q['finishedAt'])
            req(status==rows[sym]['quoteStatus']==rows[sym]['quote']['status'],'QUOTE_RULE_MISMATCH')
        req(pub[sym]['quoteStatus']==status,'PUBLISHED_QUOTE_STATUS_MISMATCH')
        statuses[status]+=1;exclusive[why]+=1;overlap.update(flags);joint[cls+'|'+status]+=1
    req([class_totals[x] for x in ['VALID','PARTIAL','INVALID']]==[p['valid'],p['partial'],p['invalid']],'QUALITY_TOTAL_MISMATCH')
    req(statuses['FRESH']==q['quoteFresh']==p['quoteFresh'] and len(rows)==q['quoteRequested']==p['quoteRequested'],'QUOTE_TOTAL_MISMATCH')
    req(dict(gap)==s['metrics'].get('gapReasons',{}) and dict(recent)==s['metrics'].get('recentGapReasons',{}),'GAP_METRIC_MISMATCH')
    return {'schema':'dark-actual-quality-audit-v1','runId':p['runId'],'slot':p['asOf'],'sourceSha256':sha(sb),'quoteSha256':sha(qb),'reportSha256':sha(P(published).read_bytes()),'scope':len(source),'quality':class_totals,'quoteStatus':statuses,'quoteExclusiveRule':exclusive,'quoteOverlappingFlags':overlap,'qualityQuoteCrossTab':joint,'frameHealthOverlappingCounts':hstats,'invalidCoreUsability':corefatal,'gapReasons':gap,'recentGapReasons':recent,'recentGapVolumeEvidence':volume,'recentGapKind':recent_kind,'originalRuleAndTotalsMatched':True,'unknownQuoteSourceInvalidDetailNotRecoverable':True,'marketOrPriceRowsExported':False,'noDataRepairOrGradeChange':True}
def test():
    slot=1000000;obs=slot+50000
    def q(t,g,o=obs):return {'quote':{'price':1,'tradeAt':t,'generatedAt':g,'observedAt':o}}
    req(quote_reason(q(slot+10000,obs-1000),slot,obs+1000)[0]=='FRESH','FRESH')
    req(quote_reason(q(slot-1,obs-1000),slot,obs+1000)[1]=='TRADE_BEFORE_SLOT','BEFORE')
    req(quote_reason(q(slot+10000,obs-31000),slot,obs+1000)[1]=='GENERATED_AGE_GT30S','GEN')
    req(quote_reason(q(slot+1,obs+20000,obs+20000),slot,obs+20000)[1]=='TRADE_AGE_GT60S','STRICT')
    req(quote_reason(q(slot+10000,obs-1000),slot,obs+60001)[1]=='BATCH_OBSERVATION_AGE_GT60S','BATCH')
    req(quote_reason({'quote':{'price':None,'tradeAt':None,'generatedAt':None}},slot,obs)[0]=='UNVERIFIED','MASKED')
    print('PASS synthetic quote-rule edge cases; not actual quality evidence')
if __name__=='__main__':
    if sys.argv[1]=='--test':test()
    else:print(json.dumps(audit(*sys.argv[1:]),separators=(',',':')))
