import json,numpy as np,sys
from scipy.optimize import minimize
from scipy.stats import rankdata
R=json.load(open('u.json'))
def propias(R,km=45):
    # solo la mas fuerte a 45 km: a las otras el radar les cuenta lo de la vecina
    lo,la,r,sc=(np.array([f(u) for u in R],float) for f in(lambda u:u['p']['lon'],lambda u:u['p']['lat'],lambda u:u['p']['perMin']/(4 if u['p']['big'] else 1),lambda u:u['sc']));ok=np.ones(len(R),bool)
    for s in set(sc):
        k=np.where(sc==s)[0];d=np.hypot((lo[k,None]-lo[k])*111*np.cos(np.radians(la[k]))[:,None],(la[k,None]-la[k])*111);np.fill_diagonal(d,999);ok[k]=~((d<km)&(r[k][None]>r[k][:,None])).any(1)
    return [u for u,o in zip(R,ok) if o]
R=propias(R);n=len(R);a=lambda f:np.array([f(p) for p in R],float);nn=lambda v,d=np.nan:d if v is None else v
me,ro,rg,q=(a(lambda p,k=k:p[k]) for k in('mesh','rot','rotg','qpe'));P=[p['p'] for p in R]
dias={e['i']:e['t'][:10] for e in json.load(open('sel.json'))};dia=np.array([dias[p['sc']] for p in R])
def des(p):
    m=p['p'].get('medido') or p['p'].get('motion');v=p['v']
    if not m or not v or p['p'].get('prestado') or p['p']['big']:return np.nan
    s=np.hypot(v['cu'],v['cv'])
    if s<12:return np.nan
    h=np.radians(m['heading']);x=m['kmh']/3.6*np.sin(h)-v['mu'];y=m['kmh']/3.6*np.cos(h)-v['mv'];return (y*v['cu']-x*v['cv'])/s
F=dict(sobre=a(lambda p:np.clip(nn(p['p']['pel']['sobre']),-8,3)),ot=a(lambda p:(p['p']['ot'] or {}).get('maxDiffK',0) if not (p['p']['ot'] or {}).get('hace') else 0),hayot=a(lambda p:bool(p['p']['ot'])),veces=a(lambda p:(p['p']['ot'] or {}).get('veces',0)),uv=a(lambda p:bool(p['p']['uv'])),
 ray=a(lambda p:np.log1p(min(100,p['p']['perMin']/(4 if p['p']['big'] else 1)))),salto=a(lambda p:'salto' in p['p']['signals']),frio=a(lambda p:np.clip(-(p['p']['cool'] or {}).get('dC',0),-10,10)),minC=a(lambda p:p['p']['minC']),
 cape=a(lambda p:np.sqrt(max(0,nn(p['d']['cape'])))),ship=a(lambda p:np.sqrt(max(0,nn(p['d']['ship'],0)))),shear=a(lambda p:min(35,nn(p['d']['shear']))),h3=a(lambda p:np.clip(nn((p['v'] or {}).get('h3')),-100,400)),wi=a(lambda p:nn((p['v'] or {}).get('wi'))),pw=a(lambda p:nn(p['d']['pwat'])),fzl=a(lambda p:nn(p['d']['fzl'])/1000),lr=a(lambda p:nn(p['d']['lr75'])),
 mmh=a(lambda p:np.log1p(nn((p['l'] or {}).get('mmh')))),ancho=a(lambda p:nn((p['l'] or {}).get('ancho'))),vel=a(lambda p:nn((p['p'].get('motion') or {}).get('kmh'))),desv=a(des),rot3=a(lambda p:np.sqrt(max(0,nn(p['d']['rota'],0)))))
FL={k:np.where(np.isfinite(v),v,np.nanmedian(v)) for k,v in F.items()}
def auc(x,h):
    r=rankdata(x);return (r[h].sum()-h.sum()*(h.sum()+1)/2)/max(1,h.sum())/max(1,(~h).sum())
rng=np.random.default_rng(2);ud=np.unique(dia);fo=dict(zip(ud,rng.permutation(len(ud))%8));fold=np.array([fo[d] for d in dia])
def Z(ks):M=np.column_stack([FL[k] for k in ks]);return M
def lg(M,h):
    m,s=M.mean(0),M.std(0)+1e-9;A=np.c_[np.ones(len(M)),(M-m)/s];f=lambda b:(np.logaddexp(0,A@b)-h*(A@b)).sum()+1*(b[1:]**2).sum();g=lambda b:A.T@(1/(1+np.exp(-A@b))-h)+2*np.r_[0,b[1:]]
    b=minimize(f,np.zeros(A.shape[1]),jac=g).x;return np.r_[b[0]-(b[1:]*m/s).sum(),b[1:]/s]
def cv(ks,h):
    M=Z(ks);p=np.zeros(n)
    for k in range(8):
        t=fold!=k;b=lg(M[t],h[t]);p[~t]=1/(1+np.exp(-b[0]-M[~t]@b[1:]))
    return p
sup=(rg>=10)&(me>=20)
T=dict(granizo=me>=25,gr5=me>=50,supercelda=sup,intensa=q>=50)
if __name__=='__main__':
    print('n',n,'dias',len(ud),{k:int(v.sum()) for k,v in T.items()})
    print('AUC de cada dato:');
    for k in F:print(f'{k:6}',' '.join(f'{t}={auc(FL[k],h):.2f}' for t,h in T.items()))
    for t in('granizo','supercelda','intensa'):print(t,'nivel actual AUC',round(auc(a(lambda p:p['p']['pel'][t]['c']),T[t]),3))
