from fin import *
from scipy.optimize import linprog
print('======')
lon=a(lambda p:p['p']['lon']-29);oe=lon<-95
for t in('granizo','supercelda','intensa'):
    ks=S_[t];M=Z(ks)
    for nom,tr in(('ajusta este, prueba oeste',~oe),('ajusta oeste, prueba este',oe)):
        b=lg(M[tr],T[t][tr]);p=1/(1+np.exp(-b[0]-M[~tr]@b[1:]));h=T[t][~tr];c=np.digitize(p,CO[t]);print(t,nom,round(auc(p,h),3),'dado',p.mean().round(3),'real',h.mean().round(3),[(i,int((c==i).sum()),round(h[c==i].mean()*100) if (c==i).any() else None) for i in range(4)],b.round(2))
# solo con aire como el argentino
g=(FL['lr']>=6.5)&(FL['shear']>=12)
for t in('granizo','supercelda','intensa'):
    p=cv(S_[t],T[t]);c=np.digitize(p,CO[t]);print('aire tipo pampa',t,g.sum(),round(auc(p[g],T[t][g]),3),[(i,int((g&(c==i)).sum()),round(T[t][g&(c==i)].mean()*100) if (g&(c==i)).any() else None) for i in range(4)])
def qr(M,y,q):
    n_,k=M.shape;from scipy.sparse import hstack,identity,csr_matrix
    r=linprog(np.r_[np.zeros(k),np.full(n_,q),np.full(n_,1-q)],A_eq=hstack([csr_matrix(M),identity(n_),-identity(n_)]),b_eq=y,bounds=[(None,None)]*k+[(0,None)]*(2*n_),method='highs');return r.x[:k]
ks=S_['granizo'];M=np.c_[np.ones(n),Z(ks)];y=np.log(np.maximum(me,4)/10)
import time;t0=time.time()
for q in(.5,.9):
    pr=np.zeros(n)
    for k in range(4):
        t=(aj.fold%4)!=k;pr[~t]=M[~t]@qr(M[t],y[t],q)
    b=qr(M,y,q);e=np.exp(pr);print('cuantil',q,b.round(3),'debajo %.2f'%(y<=pr).mean(),round(time.time()-t0))
    for u,v in((0,1),(1,2),(2,3),(3,4),(4,5),(5,9)):
        m=(e>=u)&(e<v);print('  ',(u,v),m.sum(),np.percentile(me[m]/10,[10,50,90,97]).round(1) if m.any() else '','debajo %.2f'%(me[m]/10<=e[m]).mean() if m.any() else '')
