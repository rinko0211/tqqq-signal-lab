"""Independent price-return screening. Inputs and assumptions in preregistration."""
import json, math, itertools, hashlib, pathlib, numpy as np, pandas as pd
from dataclasses import dataclass
import sys
BASE=pathlib.Path(sys.argv[1])
raw=json.loads(BASE.read_text()); bars={k:pd.DataFrame(raw['series'][k]).set_index('date') for k in ['TQQQ','QQQ','SPY']}
dates=bars['TQQQ'].index
assert all(x.index.equals(dates) for x in bars.values())
assert dates.is_unique and dates.is_monotonic_increasing and all((x[['open','close']]>0).all().all() for x in bars.values())
targs={k:pd.Series(dict(v)).reindex(dates).to_numpy() for k,v in json.loads(pathlib.Path(sys.argv[2]).read_text()).items()}
start=dates.get_loc('2017-12-29')
D=pd.to_datetime(dates[start:]); date=D.strftime('%Y-%m-%d').tolist()
OPEN=np.stack([bars[k].open.to_numpy() for k in ['TQQQ','QQQ','SPY']],axis=1)
CLOSE=np.stack([bars[k].close.to_numpy() for k in ['TQQQ','QQQ','SPY']],axis=1)
trend=(bars['QQQ'].close>bars['QQQ'].close.rolling(200).mean()).to_numpy()
@dataclass
class Path:
    close:np.ndarray; open:np.ndarray; legs:np.ndarray; costs:np.ndarray; exposure:np.ndarray; tax:np.ndarray
def periodic(ts,i,mode):
    if i<=0:return False
    a,b=ts[i-1],ts[i]
    if mode=='annual':return a.year!=b.year
    if mode=='semi':return (a.year,(a.month-1)//6)!=(b.year,(b.month-1)//6)
    if mode=='quarter':return (a.year,(a.month-1)//3)!=(b.year,(b.month-1)//3)
    if mode=='month':return (a.year,a.month)!=(b.year,b.month)
    return False
ALL=pd.to_datetime(dates)
def trade(x,c,b,y,fee,taxrate=0.):
    # x marked risky value, c cash, b cost basis; aim y fraction of post-cost NAV.
    v=x+c
    if v<=0:raise ValueError('nonpositive NAV')
    target=y*v; realized=0
    for _ in range(12):
        trade=target-x; cost=abs(trade)*fee
        profit=max(0.,-trade*(1-b/x)) if trade<0 and x>0 else 0.
        realized=profit*taxrate
        target=y*(v-cost-realized)
    delta=target-x; cost=abs(delta)*fee
    if abs(delta)<v*1e-12:return x,c,b,0.,0.,0
    if delta>=0:b+=delta+cost
    else:b*=target/x
    c=v-target-cost-realized
    assert c>=-v*1e-8 and target>=-v*1e-8
    return target,max(0.,c),b,cost,realized,1
def simulate(asset=0,mode='none',target=.5,lo=.1,hi=.1,restore=1.,fee=.0008,delay=1,cash_rate=0.,taxrate=0.,signal=None,trend_control=False):
    x,c,b=0.,1.,0.; prior_requested=None; prior_trend=None; queue={}; O=[1.]; C=[1.]; L=[0]; F=[0.]; E=[0.]; T=[0.]
    for i in range(start+1,len(dates)):
        o=OPEN[i,asset]; cl=CLOSE[i,asset]; prev=CLOSE[i-1,asset]
        x*=o/prev; c*= (1+cash_rate)**((ALL[i]-ALL[i-1]).days/365.2425)
        # Decision made at previous close, stored when issued; queue delays fixed.
        j=i-1; desired=target if not trend_control or trend[j] else 0.
        w=(C[-1]-prev_cash)/C[-1] if i>start+1 else 0.
        cmd=None
        if signal is not None:
            desired=float(signal[j])
            if prior_requested is None or desired!=prior_requested:cmd=desired
            prior_requested=desired
        elif i==start+1 or (trend_control and desired!=prior_trend):
            cmd=desired
        elif mode=='band' and (w<desired-lo-1e-12 or w>desired+hi+1e-12):
            cmd=w+restore*(desired-w)
        elif periodic(ALL,j,mode):cmd=desired
        prior_trend=desired
        if cmd is not None:queue[j+delay]=float(cmd)
        f=t=l=0
        if i in queue:x,c,b,f,t,l=trade(x,c,b,queue.pop(i),fee,taxrate)
        O.append(x+c); x*=cl/o; C.append(x+c);L.append(l);F.append(f);T.append(t);E.append(x/(x+c));prev_cash=c
    return Path(*map(np.asarray,(C,O,L,F,E,T)))
def metrics(p,first=0,last=None):
    if last is None:last=len(D)-1
    a=p.close[first:last+1]; base=a[0]; ret=a[1:]/a[:-1]-1
    years=(D[last]-D[first]).days/365.2425
    peak=np.maximum.accumulate(a);dd=a/peak-1;dur=longest=0
    for x in dd:
        dur=dur+1 if x< -1e-12 else 0;longest=max(longest,dur)
    st=ret.std(ddof=1)*np.sqrt(252) if len(ret)>1 else np.nan; down=np.sqrt(np.mean(np.minimum(ret,0)**2))*np.sqrt(252)
    cagr=(a[-1]/base)**(1/years)-1 if years else None
    return dict(cagr=cagr,ret=a[-1]/base-1,dd=float(dd.min()),vol=float(st),sharpe=float(ret.mean()*252/st) if st else None,sortino=float(ret.mean()*252/down) if down else None,calmar=cagr/(-dd.min()) if dd.min()<0 else None,downside=float(down),recovery_sessions=longest,underwater_end=dur,orders=int(p.legs[first+1:last+1].sum()),cost=float(p.costs[first+1:last+1].sum()/base),tax=float(p.tax[first+1:last+1].sum()/base),mean_exposure=float(p.exposure[first+1:last+1].mean()),terminal=float(a[-1]/base))
def interval(p,a,b):
    i=int(D.searchsorted(pd.Timestamp(a)));j=int(D.searchsorted(pd.Timestamp(b),side='right')-1)
    return metrics(p,i,j)

if __name__=="__main__":
    configs={"TQQQ-BH-v1.0":dict(target=1.),"QQQ-BH-v1.0":dict(asset=1,target=1.)}
    for k in ["VS13","VS12","VT30"]: configs[k+"-v1.0"]={"signal":targs[k]}
    output=[]
    for k,cfg in configs.items():
        p=simulate(**cfg)
        result=metrics(p)
        output.append(dict(id=k,**{z:result[z] for z in ("cagr","dd","sharpe","sortino","calmar","recovery_sessions","underwater_end")},crash2020=interval(p,"2020-02-19","2020-03-23")["ret"],y2022=interval(p,"2021-12-31","2022-12-30")["ret"]))
    print(json.dumps(output,indent=2))
