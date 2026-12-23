import io,contextlib
with contextlib.redirect_stdout(io.StringIO()):exec(open('fit2.py').read())
print('rayos 15 km p50/90/99',np.percentile(A['f15'],[50,90,99]),'WI med',np.average(WI,weights=w).round(1),'um',np.average(um,weights=w).round(1),'S',np.average(S,weights=w).round(1))
f,b0=lib['producto'];B={}
for q in(.5,.9):
    r=minimize(lambda b:pin(q,al,f(b,al),w),b0,method='Nelder-Mead',options=dict(maxiter=6000,xatol=1e-5,fatol=1e-7));B[q]=r.x;v=f(r.x,al)*3.6;print(q,r.x.round(3),'común',np.percentile(v[~hi],[10,50,90]).round(),'fuerte',np.percentile(v[hi],[10,50,90]).round())
# probabilidad de 70 km/h: la misma energía, por una logística; y el grado por cv
U=f(B[.9],al)
def P(U,tr,w):
    Z=np.c_[np.ones(len(tr)),U[tr]];g=lambda b:(w[tr]*(np.logaddexp(0,Z@b)-hi[tr]*(Z@b))).sum();return minimize(g,[-6,.2],method='Nelder-Mead').x
b=P(U,al,w);print('logística sobre la de 90 %',b.round(3))
p=np.zeros(n)
for h in range(8):
    tr=np.where(fold!=h)[0];r=minimize(lambda b:pin(.9,tr,f(b,tr),w),b0,method='Nelder-Mead',options=dict(maxiter=2500,xatol=1e-3,fatol=1e-5)).x;u=f(r,al);c=P(u,tr,w);t=fold==h;p[t]=1/(1+np.exp(-c[0]-c[1]*u[t]))
print('AUC fuera de muestra',round(au(p,hi),3))
h93=y>=93
for a,z in((0,.03),(.03,.07),(.07,.15),(.15,.3),(.3,1)):
    m=(p>=a)&(p<z);print(a,z,'tormentas %',round(w[m].sum()/w.sum()*100,1),'n',m.sum(),'con 70+: %',round((w*hi)[m].sum()/w[m].sum()*100,1),'93+: %',round((w*h93)[m].sum()/w[m].sum()*100,1),'v90',np.round(-(b[0]-np.log(a/(1-a)))/b[1]*3.6) if a else '')
