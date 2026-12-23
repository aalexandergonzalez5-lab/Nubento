exec(open('/tmp/claude-0/s/024347663969/scratchpad/et3.py').read().split("print(len(V)")[0])
m=e<=90;V=[v for v,q in zip(V,m) if q];X,e,o,y,d=X[m],e[m],o[m],y[m],d[m]
s=np.array([np.log(sum(h[1] for h in x['hay'])) for x in V])
A=np.c_[np.clip(X[:,3],-1.5,1.5),np.clip(X[:,6],0,1),np.clip(X[:,7],0,1.5),np.clip(s,-.5,4)]
def fit(m):
    w=1/np.array([np.sum(d[m]==q) for q in d[m]]);w*=len(w)/w.sum();return LR(C=1e3).fit(A[m],y[m],w)
p=np.zeros(len(y))
for k in set(d):p[d==k]=fit(d!=k).predict_proba(A[d==k])[:,1]
print('auc dia aparte %.3f'%auc(y,p),[(a,int(((p>=a)&(p<b)).sum()),round(y[(p>=a)&(p<b)].mean()*100)) for a,b in((0,.35),(.35,.5),(.5,.6),(.6,.7),(.7,1))])
for k in set(d):
    q=d==k;print(k,[(a,int(((p>=a)&(p<b)&q).sum()),round(y[(p>=a)&(p<b)&q].mean()*100)) for a,b in((0,.35),(.35,.6),(.6,1))])
f=fit(d==d);print(f.intercept_,f.coef_)
for a,b in((1,20),(20,40),(40,60),(60,91)):
    q=(e>=a)&(e<b)&y&(p>=.5);print(a,b,q.sum(),*['%s: %.0f%%'%(n,np.mean((o[q]>=e[q]*u)&(o[q]<=e[q]+v))*100) for n,u,v in(('.67/12',.67,12),('.6/15',.6,15),('.5/20',.5,20))])
