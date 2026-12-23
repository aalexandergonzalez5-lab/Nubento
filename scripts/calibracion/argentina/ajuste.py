import io,contextlib,sys
with contextlib.redirect_stdout(io.StringIO()):
    from fin import *
from scipy.optimize import linprog
RAN=dict(sobre=(-4.6,.9),ray=(.1,3.63),lr=(5.04,8.29),ship=(0,.91),shear=(1,32),rot3=(0,1.86))
for k,(a_,b_) in RAN.items():FL[k]=np.clip(np.where(np.isfinite(F[k]),F[k],np.nanmedian(F[k])),a_,b_)
FL['sobre2']=np.clip(np.where(np.isfinite(F['sobre']),F['sobre'],np.nanmedian(F['sobre'])),-4.6,2)
for k in('fzl','pw'):
    lo,hi=np.percentile(FL[k],[2,98]);FL[k]=np.clip(FL[k],lo,hi);RAN[k]=(lo,hi);print(k,lo.round(2),hi.round(2),np.median(FL[k]).round(2))
A=[f for f in json.load(open('../ga/f.json')) if f['hay']];ya=np.array([f['gr'] for f in A])>0
g=lambda k,d,s=1.:np.array([d if f.get(k) is None else f[k]/s for f in A],float)
RAA=dict(sobre=g('sobre',-1.5),ray=g('rayos',1.45),lr=g('lapso',6.07),ship=g('ship',.37),shear=g('corte',10.6),fzl=g('fzl',3900,1000),pw=g('pwat',33))
AR={k:np.clip(v,*RAN[k]) for k,v in RAA.items()};AR['sobre2']=np.clip(RAA['sobre'],-4.6,2)
al=np.ones(len(ya),bool);cal=np.array([f['ship']**2>=.1 for f in A]);nor=np.array([f['fzl']>3000 for f in A])
BA=['sobre','ray','ship','lr']
for t in('granizo','gr4','gr5'):
    h=me>=dict(granizo=25,gr4=40,gr5=50)[t]
    for ks in(BA,['sobre2']+BA[1:],BA+['fzl'],BA+['shear'],BA+['fzl','shear'],BA+['pw'],BA+['pw','shear'],BA+['fzl','pw'],BA+['fzl','pw','shear'],['ray','ship','lr','fzl']):
        p=cv(ks,h);w=lg(Z(ks),h);s=w[0]+sum(b*AR[k] for b,k in zip(w[1:],ks));print(t,'+'.join(ks),'| EEUU auc %.3f ll %.4f'%(auc(p,h),-np.mean(np.log(np.where(h,p,1-p)))),'| ARG todo %.3f calido %.3f 0C>3km %.3f'%tuple(auc(s[m],ya[m]) for m in(al,cal,nor)),w.round(2))
