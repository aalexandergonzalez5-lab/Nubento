import json,numpy as np,sys
from scipy.optimize import minimize
from scipy.stats import rankdata
F=json.load(open('feat.json'));X=json.load(open('sel.json'));st={e['i']:e for e in X}
A={k:np.array([f[k] for f in F],float) for k in F[0]};y,w=A['v'],A['w']/A['w'].mean();hi=y>=70;n=len(y)
Er=json.load(open('era.json'));lev=np.array(Er['lev'])
def alt(f):
    o=Er['d'][str(f['i'])];t=np.array(o['t'])-273.15;z=np.array(o['z'])/9806.65;s=np.argsort(z);t,z=t[s],z[s];m=(z>7);tt=t[m].min();zt=z[m][t[m].argmin()]
    q=[k for k in range(len(t)-1) if t[k]>-20>=t[k+1]][-1];h20=z[q]+(z[q+1]-z[q])*(t[q]+20)/(t[q]-t[q+1])
    return (tt-f['mn'])/8 if f['mn']<=tt else (max(0,-20-f['mn'])/(-20-tt)-1)*(zt-h20)
sk=np.array([alt(f) for f in F]);A['sk']=sk
print('sobre km común',np.percentile(sk[~hi],[10,50,90]).round(1),'fuerte',np.percentile(sk[hi],[10,50,90]).round(1))
WI=A['wi']/3.6;L=np.log1p(A['f15']);L3=np.log1p(A['f30']);S=np.clip(sk,-8,2)
Hm=A['hm']
C={'aire solo (antes)':[WI**2],'aire+altura':[WI**2,S],'aire+rayos':[WI**2,L],'altura+rayos':[S,L],'aire+altura+rayos':[WI**2,S,L],'+viento':[WI**2,S,L,(A['u700']/3.6)**2],'+viento850':[WI**2,S,L,(A['u850']/3.6)**2],'+cortante':[WI**2,S,L,A['sh']],'+area':[WI**2,S,L,np.log1p(A['are'])],'+enfría':[WI**2,S,L,A['dm']],'todo':[WI**2,S,L,(A['u850']/3.6)**2,np.log1p(A['are']),A['dm'],A['dd']]}
rng=np.random.default_rng(1)
dias=np.array([int(st[f['i']]['t']//1440) for f in F]);ud=np.unique(dias);fo=dict(zip(ud,rng.integers(0,8,len(ud))));fold=np.array([fo[d] for d in dias])
def lg(Z,h,w):
    f=lambda b:(w*(np.logaddexp(0,Z@b)-h*(Z@b))).sum()+.3*(b[1:]**2).sum();g=lambda b:Z.T@(w*(1/(1+np.exp(-Z@b))-h))+.6*np.r_[0,b[1:]]
    return minimize(f,np.zeros(Z.shape[1]),jac=g).x
def au(x,h,w=None):
    r=rankdata(x);return (r[h].sum()-h.sum()*(h.sum()+1)/2)/h.sum()/(~h).sum()
def Zs(c):
    M=np.column_stack(c);m=np.average(M,axis=0,weights=w);s=np.sqrt(np.average((M-m)**2,axis=0,weights=w));return np.c_[np.ones(n),(M-m)/s],m,s
for k,c in C.items():
    Z,_,_=Zs(c);p=np.zeros(n)
    for q in range(8):
        tr=fold!=q;p[~tr]=Z[~tr]@lg(Z[tr],hi[tr],w[tr])
    # intervalo por dias
    b=[]
    for _ in range(200):
        i=np.concatenate([np.where(dias==d)[0] for d in rng.choice(ud,len(ud))]) if 0 else rng.integers(0,n,n);b.append(au(p[i],hi[i]))
    print(f'{k:20} AUC fuera de muestra {au(p,hi):.3f} [{np.percentile(b,2.5):.2f}-{np.percentile(b,97.5):.2f}]')
