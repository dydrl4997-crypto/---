"""Closed-candle diagnostics and two shadow B- alternatives. No grade/order override.
Thresholds registered hypotheses, not calibrated. Volume-derived indicators are one family.
"""
import math
Q=900000
SAFE={'entryAllowed':False,'ordersEnabled':False,'alertsEnabled':False,'gradeOverride':False}
def num(x):return type(x) in (int,float) and math.isfinite(x)
def window(base,sets,tf,n,slot):
 u={'15m':Q,'1h':4*Q}[tf];end=(slot+32400000)//u*u-32400000;h=[x for x in base.get('dataHealth',[]) if x.get('tf')==tf];a=sets.get(tf,[])[-n:]
 if len(h)!=1 or h[0].get('sourceFresh') is not True or h[0].get('error') or h[0].get('latest') is not True or base.get('candleEnds',{}).get(tf)!=end or len(a)!=n:return None
 for i,b in enumerate(a):
  if not all(num(b.get(k)) for k in ('time','end','open','high','low','close','volume','turnover')) or b['time']!=end-(n-i)*u or b['end']!=b['time']+u or not 0<b['low']<=min(b['open'],b['close'])<=max(b['open'],b['close'])<=b['high'] or b['volume']<=0 or b['turnover']<=0 or ('observedAt' in b and (not num(b['observedAt']) or not b['end']<=b['observedAt']<=slot)):return None
 return a
def adx(a,p=14):
 if not a or len(a)<2*p+1:return None
 tr=[];plus=[];minus=[]
 for x,y in zip(a,a[1:]):
  u=y['high']-x['high'];d=x['low']-y['low'];tr.append(max(y['high']-y['low'],abs(y['high']-x['close']),abs(y['low']-x['close'])));plus.append(u if u>d and u>0 else 0);minus.append(d if d>u and d>0 else 0)
 t=sum(tr[:p]);pp=sum(plus[:p]);mm=sum(minus[:p]);dx=[];di=None
 for i in range(p-1,len(tr)):
  if i>=p:t=t-t/p+tr[i];pp=pp-pp/p+plus[i];mm=mm-mm/p+minus[i]
  if t<=0:return None
  dp=100*pp/t;dm=100*mm/t;di=(dp,dm);dx.append(100*abs(dp-dm)/(dp+dm) if dp+dm else 0)
 if len(dx)<p:return None
 v=sum(dx[:p])/p
 for z in dx[p:]:v=(v*(p-1)+z)/p
 return {'adx14':v,'plusDI14':di[0],'minusDI14':di[1]}
def money_flow(a):
 if not a or len(a)<20:return {'mfi14':None,'cmf20':None}
 tp=lambda b:(b['high']+b['low']+b['close'])/3
 pos=neg=0
 for x,y in zip(a[-15:],a[-14:]):
  w=tp(y)*y['volume'];pos+=w if tp(y)>tp(x) else 0;neg+=w if tp(y)<tp(x) else 0
 mfi=100*pos/(pos+neg) if pos+neg else 50
 v=sum(b['volume'] for b in a[-20:]);cmf=sum(((2*b['close']-b['high']-b['low'])/(b['high']-b['low']) if b['high']>b['low'] else 0)*b['volume'] for b in a[-20:])/v if v else None
 return {'mfi14':mfi,'cmf20':cmf}
def relative(base,sets,benchmark,slot):
 a=window(base,sets,'15m',17,slot);b=window(benchmark['source'],benchmark['sets'],'15m',17,slot) if benchmark and benchmark['source'].get('symbol')=='KRW-BTC' else None
 if not a or not b:return {'status':'UNVERIFIED','relative1hPP':None,'relative4hPP':None,'asset1hPct':None,'btc1hPct':None}
 r=lambda x,n:100*(x[-1]['close']/x[-1-n]['close']-1)
 return {'status':'VERIFIED_CLOSED_PRICE_ONLY','relative1hPP':r(a,4)-r(b,4),'relative4hPP':r(a,16)-r(b,16),'asset1hPct':r(a,4),'btc1hPct':r(b,4),'benchmark':'KRW-BTC'}
def diagnostics(base,sets,benchmark,slot):
 indicators={};
 for tf in ('15m','1h'):
  a=window(base,sets,tf,42,slot);m=window(base,sets,tf,20,slot)
  indicators[tf]={**(adx(a) or {'adx14':None,'plusDI14':None,'minusDI14':None}),**money_flow(m),'independentEvidenceAdded':0,'basis':'CLOSED_OHLCV_PROXY_NOT_ACTUAL_TAPE'}
 a=window(base,sets,'15m',23,slot);burst=None
 if a:
  den={k:sum(b[k] for b in a[-23:-3])/20 for k in ('volume','turnover')};burst={k:a[-1][k]/den[k] for k in den};burst['closeRising']=a[-1]['close']>a[-2]['close']
 return {'indicators':indicators,'relativeStrength':relative(base,sets,benchmark,slot),'lastBarActivity':burst,**SAFE}
def alternatives(base_watch,loose_watch,diag,*,current_grade=None,invalid=False):
 # Existing B/A, verified invalidation, source and structure safety cannot be changed by a new hypothesis.
 rel=diag['relativeStrength'];burst=diag['lastBarActivity'];available=rel['status']=='VERIFIED_CLOSED_PRICE_ONLY';lead=available and rel['asset1hPct']>0 and rel['relative1hPP']>=.5
 baseline=base_watch.get('watch') is True and not invalid and current_grade not in ('A','B')
 filter_hit=baseline and lead
 only_activity=set(base_watch.get('reasons',[]))=={'EARLY_ACTIVITY_BELOW_FLOOR'}
 accel=bool(not invalid and current_grade not in ('A','B') and only_activity and loose_watch.get('watch') is True and lead and burst and burst['volume']>=1.25 and burst['turnover']>=1.25 and burst['closeRising'])
 return {'baselineBminus':baseline,'leaderFilterBminus':filter_hit,'accelerationAddedBminus':accel,'accelerationUnionBminus':baseline or accel,'relativeVerified':available,'leaderCriterionMet':bool(lead),'status':'SHADOW_COMPARISON_ONLY','thresholds':{'relative1hPP':.5,'loose3barFloor':1.0,'lastBarRatio':1.25},**SAFE}
