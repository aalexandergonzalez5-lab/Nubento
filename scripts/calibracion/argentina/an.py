import json,numpy as np,math
F=[f for f in json.load(open('f.json')) if f['hay']];F=[f for f in F if not f['big']] if 0 else F
RAN=dict(sobre=(-4.6,.9,-1.5),rayos=(.1,3.63,1.45),lapso=(5.04,8.29,6.07),ship=(0,.91,.37));W=dict(k=-8.66,sobre=.294,rayos=.943,ship=1.099,lapso=.72)
y=np.array([f['gr'] for f in F])>0;st=np.array([f['st'] for f in F])
D={k:np.array([np.nan if f.get(k) is None else f[k] for f in F],float) for k in('sobre','rayos','ship','lapso','fzl','corte','cape','pwat','ot','dK','uv','frio','alt','trop','t2','enf','dist','big','nube','lat')}
for k,(a,b,m) in RAN.items():D[k+'_c']=np.clip(np.where(np.isfinite(D[k]),D[k],m),a,b)
D['fzl']/=1000;D['dK']/=10;D['frio']/=10;D['pwat']/=10;D['dist']/=10;D['corte']/=10;D['cape']=np.sqrt(np.maximum(0,D['cape']))/10
eta=W['k']+sum(W[k]*D[k+'_c'] for k in RAN)
def auc(s,y):
    from scipy.stats import rankdata
    g=np.isfinite(s);s,yy=s[g],y[g];r=rankdata(s);n=yy.sum();return (r[yy].sum()-n*(n+1)/2)/n/(~yy).sum()
print('n',len(y),'granizo',y.sum())
print('mediana con/sin y AUC');[print(f'{k:9}{np.nanmedian(D[k][y]):7.2f}{np.nanmedian(D[k][~y]):7.2f}  {auc(D[k],y):.3f}') for k in('sobre','rayos','ship','lapso','fzl','corte','cape','pwat','ot','dK','uv','frio','alt','trop','t2','enf','dist')]
print('cuenta actual AUC',round(auc(eta,y),3))
def fit(X,y,l=.5,off=0):
    w=np.zeros(X.shape[1]);R=np.eye(len(w))*l;R[0,0]=0
    for _ in range(40):
        p=1/(1+np.exp(-(off+X@w)));H=(X*(p*(1-p))[:,None]).T@X+R;s=np.linalg.solve(H,X.T@(y-p)-R@w);w+=s
        if abs(s).max()<1e-7:break
    p=1/(1+np.exp(-(off+X@w)));return w,np.sqrt(np.diag(np.linalg.inv((X*(p*(1-p))[:,None]).T@X+R)))
ss=sorted(set(st));rng=np.random.default_rng(1);per=rng.permutation(len(ss));fo=[np.isin(st,[ss[i] for i in per[k::8]]) for k in range(8)]
def cv(ks,nom=''):
    X=np.column_stack([np.ones(len(y))]+[np.nan_to_num(D[k],nan=np.nanmedian(D[k])) for k in ks]);o=np.zeros(len(y))
    for f in fo:o[f]=X[f]@fit(X[~f],y[~f])[0]
    w,e=fit(X,y);ll=np.mean(np.where(y,np.logaddexp(0,-o),np.logaddexp(0,o)));print(f'{nom:26} auc {auc(o,y):.3f} ll {ll:.4f} ',' '.join(f'{k}={a:+.2f}±{b:.2f}' for k,a,b in zip(ks,w[1:],e[1:])));return o
D['eta']=eta;D['ext']=np.where(np.isfinite(D['sobre']),D['sobre'],-1.5)
base=['rayos_c','ship_c','lapso_c']
cv(['eta'],'actual reescalada');cv(['eta','sobre_c'],'actual + tope');cv(base,'sin tope');cv(base+['sobre_c'],'con tope');cv(base+['ext'],'tope sin limite')
for k in('ot','dK','uv','frio','alt','enf','fzl','corte','cape','pwat','t2','trop','dist'):cv(base+['sobre_c',k],'+'+k)
cv(['rayos_c','sobre_c','lapso_c','fzl'],'fzl en vez de ship');cv(['rayos_c','sobre_c','fzl','corte','lapso_c','cape'],'aire suelto')
print('por tope: n, % con granizo, lo que daria la cuenta (reescalada)');X=np.column_stack([np.ones(len(y)),eta]);p=1/(1+np.exp(-X@fit(X,y)[0]))
for a,b in((-9,-4),(-4,-3),(-3,-2),(-2,-1),(-1,0),(0,.6),(.6,1.2),(1.2,9)):
    m=(D['ext']>=a)&(D['ext']<b);print(a,b,m.sum(),round(100*y[m].mean()) if m.any() else '',round(100*p[m].mean()) if m.any() else '')
print('#### nube sobre el 0');D['nub0']=D['alt']-D['fzl'];D['mes']=np.array([int(f['mes'][5:]) for f in F]);D['src']=0*y
for nom,m in(('todo',y>-1),('calido: SHIP>=.1',D['ship']**2>=.1),('nov-mar',np.isin(D['mes'],[11,12,1,2,3])),('norte de 36S',D['lat']>-36),('con tormenta <=25km',D['dist']<=2.5)):
    print(nom,m.sum(),y[m].sum(),{k:round(auc(D[k][m],y[m]),2) for k in('sobre','alt','nub0','fzl','rayos','lapso','corte','pwat','ship','ot')})
cv(base+['nub0'],'+nube sobre 0');cv(['rayos_c','lapso_c','corte','nub0'],'sin ship');cv(['rayos_c','lapso_c','corte','fzl','sobre_c'],'fzl+corte');cv(['rayos_c','lapso_c','corte','fzl'],'fzl+corte sin tope');cv(['eta','fzl','corte'],'actual + fzl + corte');cv(['eta','fzl'],'actual + fzl');cv(['eta','fzl','dist'],'actual+fzl+dist')
