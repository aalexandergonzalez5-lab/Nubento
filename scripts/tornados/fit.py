import numpy as np,json,datetime as D
from ana import *
from sklearn.linear_model import LogisticRegression as LR
from sklearn.metrics import roc_auc_score as auc
r=7
def ns(d,sl=-3,cap=3000):  # actual
    return stp(d)
def cand(d,a=1,**k):
    c=np.minimum(3000,d['mu']);
    return d
IX={}
IX['stp actual']=lambda d:stp(d)
IX['stp sin suelo']=lambda d:stp({**d,'suelo':d['suelo']*0})
IX['stp suelo -8']=lambda d:stp({**d,'suelo':np.where(d['suelo']>=-8,0,-9)})
IX['h1']=lambda d:d['h1']*(d['mu']>=100)
IX['h3']=lambda d:d['h3']*(d['mu']>=100)
IX['s6']=lambda d:d['s6']*(d['mu']>=100)
IX['s1']=lambda d:d['s1']*(d['mu']>=100)
IX['EHI3']=lambda d:np.minimum(3000,d['mu'])*np.maximum(0,d['h3'])/160000
IX['EHI1']=lambda d:np.minimum(3000,d['mu'])*np.maximum(0,d['h1'])/160000
def sud(ce,h,hb,le=1,se=1,sl=-99,l0=1000,l1=2000,h1m=0):
    def f(d):
        c=(np.minimum(3000,d['mu'])/1000)**ce*(d['mu']>=100);l=((l1-np.clip(d['lcl'],l0,l1))/(l1-l0))**le
        return c*l*(np.maximum(0,d[h])/hb)*(np.minimum(30,d['s6'])/20)**se*(d['suelo']>=sl)
    return f
for ce in (.25,.5,1):
    for h,hb in(('h1',70),('h3',170)):
        for se in(1,1.5,2):IX[f'sud ce{ce} {h} se{se}']=sud(ce,h,hb,1,se)
IX['mix']=lambda d:np.sqrt(np.maximum(0,sud(.5,'h1',70)(d)*sud(.5,'h3',170)(d)))
def evalua(cs,ctl):
    R={k:[[],[]] for k in IX}
    for c in cs:
        d=L(c[1].replace(minute=0));i,j=abs(lat-c[2]).argmin(),abs(lon-c[3]).argmin()
        for k,f in IX.items():R[k][0].append(mf(np.nan_to_num(f(d)),r)[i,j])
    for t in ctl:
        d=L(t);st=(mf(d['pp'],7)>=.5)&(mf(d['mu'],7)>=100)&M&(lat[:,None]<=-24)&(Z<1000)
        for k,f in IX.items():R[k][1].append(mf(np.nan_to_num(f(d)),r)[st])
    return {k:(np.array(a),np.concatenate(b)) for k,(a,b) in R.items()}
if __name__=='__main__':
    R=evalua(C,ctl)
    print('indice'.ljust(22),'AUC   detecta con 20/10/5/2 % de lo tormentoso marcado')
    for k,(a,b) in R.items():
        q=np.quantile(b,[.8,.9,.95,.98]);print(k.ljust(22),round(auc(np.r_[a*0+1,b*0],np.r_[a,b]),3),[f'{(a>=x).mean():.2f}' for x in q],q.round(2))
