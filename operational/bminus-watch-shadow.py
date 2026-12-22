"""B- watch stage, current V108 only. No operational changes, entries, alerts or orders.
Internal historical V108 raw labels are never exposed as new grade labels.
"""
import math
D=86400000;STEP=900000
ACT={'DISCOVERED','PREPARING','WATCH_RECLAIM','WATCH_RISK','REVIEW_SHADOW'}
WINDOWS={'PULLBACK':{'15m':23,'1h':65},'REBOUND':{'15m':23,'1h':48,'4h':24},'MOMENTUM':{'15m':32,'1h':24}}
UNITS={'15m':STEP,'1h':3600000,'4h':14400000}
def num(x):return type(x) in (int,float) and math.isfinite(x)
def positive(x):return num(x) and x>0
def valid_window(sets,base,tf,n,slot):
    u=UNITS[tf];end=(slot+32400000)//u*u-32400000
    h=next((h for h in base.get('dataHealth',[]) if h.get('tf')==tf),{})
    a=sets.get(tf,[])[-n:]
    return h.get('sourceFresh') is True and not h.get('error') and h.get('latest') is True and base.get('candleEnds',{}).get(tf)==end and len(a)==n and all(b['time']==end-(n-i)*u and b['end']==b['time']+u and all(num(b.get(k)) for k in ('open','high','low','close','volume','turnover')) and 0<b['low']<=min(b['open'],b['close'])<=max(b['open'],b['close'])<=b['high'] and b['volume']>0 and b['turnover']>0 for i,b in enumerate(a))
def activity(m):
    if len(m)<23:return None
    prev=m[-23:-3];last=m[-3:]
    den={k:sum(b[k] for b in prev)/20 for k in ('volume','turnover')}
    if any(not positive(v) for v in den.values()):return None
    return {k:(sum(b[k] for b in last)/3)/den[k] for k in den}
def atr(m):
    if len(m)<16:return None
    a=m[-16:-1];return sum(max(b['high']-b['low'],abs(b['high']-prev['close']),abs(b['low']-prev['close'])) for prev,b in zip(a,a[1:]))/14
def decide_watch(base,sets,branch,kind,slot,support_loss=False,threshold=1.0):
    why=[];structure=False;ev=branch.get('evidence') or {};ctx=branch.get('context') or {};sig=branch.get('signals') or [];risk=branch.get('risks') or []
    if branch.get('state') not in ACT:why.append('BALANCED_PATTERN_NOT_OBSERVED')
    if base.get('marketWarning') not in ('NONE',None):why.append('KNOWN_MARKET_WARNING')
    if base.get('gapPolicy',{}).get('entryExcluded') is True:why.append('LATEST_15M_EXCLUDED')
    if support_loss:why.append('CONTEXT_SUPPORT_LOSS')
    tape=(base.get('flow') or {}).get('tape') or {};match=[x for x in tape.get('rows',[]) if x.get('complete') is True and x.get('end')==slot and num(x.get('buyShare'))]
    if (ev.get('actualFlow')=='VERIFIED' and num(ev.get('buyShare')) and ev['buyShare']<.45) or (tape.get('status')=='VERIFIED' and len(match)==1 and match[0]['buyShare']<.45):why.append('VERIFIED_SELL_PRESSURE')
    for tf,n in WINDOWS[kind].items():
        if not valid_window(sets,base,tf,n,slot):why.append('WATCH_CORE_'+tf+'_UNVERIFIED')
    m=sets.get('15m',[]);h=sets.get('1h',[]);p=m[-1]['close'] if m else None
    # Historical known turnover is a conservative LOWER BOUND; cannot say exact 24h turnover when gaps exist.
    observed=sum(b['turnover'] for b in m if slot-D<=b['time'] and b['end']<=slot and num(b.get('turnover')) and b['turnover']>=0)
    known=base.get('turnover24h');liq=known if num(known) else observed
    if liq<3e8:why.append('ROLLING_TURNOVER_FLOOR_NOT_PROVEN')
    if kind=='PULLBACK':
        trend=branch.get('trend') or {};A=trend.get('atr')
        # Established trend and confirmed price location; final 15m trigger not required for watch.
        structure=bool(trend.get('up') is True and positive(A) and positive(p) and h and any(positive(s.get('level')) and s.get('continuous') is True and 0<=p-s['level']<=1.5*A and h[-1]['close']>=s['level'] for s in sig))
        if any(isinstance(x,dict) and x.get('id') in ('F01','F02','F04','F06') for x in risk):why.append('PULLBACK_STRUCTURE_OR_SELL_RISK')
    elif kind=='REBOUND':
        A=ctx.get('atr1h')
        structure=bool(ctx.get('hadDecline') is True and (ctx.get('defended') is True or ctx.get('slowSellCandleProxy') is True) and ctx.get('fourHourCollapse') is False and ctx.get('fourHourHeavy') is False and positive(A) and positive(p) and any(positive(s.get('level')) and 0<=p-s['level']<=2.7*A for s in sig))
        if any(x in ('4시간 핵심 저점 붕괴','4시간 강한 하락 지속','15분 윗꼬리·매도 압력 의심','검증 체결 매도 우세') for x in risk):why.append('REBOUND_STRUCTURE_OR_SELL_RISK')
    else:
        A=atr(m)
        structure=bool(ctx.get('hourAvailable') is True and ctx.get('hourBearish') is False and positive(A) and positive(p) and any(s.get('id') in ('M01','M02','M03','M04','M06') and s.get('observationOnly') is not True and positive(s.get('level')) and -A<=p-s['level']<=1.5*A for s in sig) and p-min(b['low'] for b in m[-5:])<=3*A)
        if any(x in ('추격 위험','상단 돌파 실패','1시간 강한 하락 구조','검증 체결 매도 우세') for x in risk):why.append('MOMENTUM_STRUCTURE_OR_CHASE_RISK')
    if not structure:why.append('EARLY_PRICE_STRUCTURE_UNVERIFIED')
    ratios=activity(m)
    if not ratios or any(not num(x) or x<threshold for x in ratios.values()):why.append('EARLY_ACTIVITY_BELOW_FLOOR')
    return {'watch':not why,'reasons':sorted(set(why)),'structure':structure,'activity':ratios,'threshold':threshold,'turnoverEvidence':'VERIFIED_ROLLING' if num(known) else 'OBSERVED_LOWER_BOUND','turnover':liq,'historicalWarningUnknown':base.get('marketWarning') is None,'entryAllowed':False,'ordersEnabled':False,'alertsEnabled':False}
def map_grade(raw,selection,watch):
    # Retain source grade evidence internally but merge old high-B into B, do not lower its prior execution gates.
    old=raw.get('grade')
    display='A' if old=='A' else 'B' if old in ('B','BPLUS') else 'BMINUS' if watch.get('watch') else 'C' if old=='C' else None
    approved=selection.get('selectionGrade')
    review='A_REVIEW_SHADOW' if approved=='A' and display=='A' else 'B_REVIEW_SHADOW' if approved=='BPLUS' and display=='B' else None
    return {'grade':display,'score':raw.get('score') if display!='BMINUS' else None,'stage':'EARLY_WATCH' if display=='BMINUS' else 'REVIEW' if review else 'OBSERVE_OR_BLOCKED' if display else 'UNRATED','review':review,'entryAllowed':False,'alertsEnabled':False,'ordersEnabled':False}
