import io,contextlib
with contextlib.redirect_stdout(io.StringIO()):exec(open('fit.py').read())
um=[]
for f in F:
    o=Er['d'][str(f['i'])];al=st[f['i']]['alt'];z=np.array(o['z'])/9.80665-al;s=np.argsort(z);z=z[s];g=np.arange(100,6001,250);um.append(np.hypot(np.interp(g,z,np.array(o['u'])[s]).mean(),np.interp(g,z,np.array(o['v'])[s]).mean()))
um=np.array(um);V=y/3.6
def auc_cv(c):
    Z,_,_=Zs(c);p=np.zeros(n)
    for q in range(8):tr=fold!=q;p[~tr]=Z[~tr]@lg(Z[tr],hi[tr],w[tr])
    return au(p,hi)
print('AUC viento medio 0-6',round(auc_cv([WI**2,S,L,um**2]),3),'850',round(auc_cv([WI**2,S,L,(A['u850']/3.6)**2]),3))
from scipy.optimize import minimize
lib={
 'constante':(lambda b,i:np.full(len(i),b[0]),[8.]),
 'solo aire':(lambda b,i:np.sqrt(np.maximum(1,b[0]+b[1]*WI[i]**2)),[30,.1]),
 'suma':(lambda b,i:np.sqrt(np.maximum(1,b[0]*10+b[1]*WI[i]**2+b[2]*10*S[i]+b[3]*10*L[i]+b[4]*um[i]**2)),[5,.1,.5,1,.2]),
 'producto':(lambda b,i:np.sqrt(np.maximum(1,(b[0]*10+b[1]*WI[i]**2)*np.clip(1+b[2]*S[i]+b[3]*L[i],.05,9)+b[4]*um[i]**2)),[5,.1,.08,.3,.2])}
def pin(q,i,v,w):
    e=V[i]-v;return (w[i]*np.maximum(q*e,(q-1)*e)).mean()
al=np.arange(n)
for q in(.5,.75,.9,.95):
    for k,(f,b0) in lib.items():
        c=0
        for h in range(8):
            tr=np.where(fold!=h)[0];te=np.where(fold==h)[0]
            r=minimize(lambda b:pin(q,tr,f(b,tr),w),b0,method='Nelder-Mead',options=dict(maxiter=1500,xatol=1e-3,fatol=1e-5))
            c+=pin(q,te,f(r.x,te),w)*len(te)/n
        r=minimize(lambda b:pin(q,al,f(b,al),w),b0,method='Nelder-Mead',options=dict(maxiter=4000,xatol=1e-4,fatol=1e-6))
        v=f(r.x,al);print(q,k,'pérdida',round(c*3.6,2),'cubre',round((w*(V<=v)).sum()/w.sum(),2),'AUC',round(au(v,hi),2) if k!='constante' else '',r.x.round(3))
