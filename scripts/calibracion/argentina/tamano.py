import io,contextlib,sys
with contextlib.redirect_stdout(io.StringIO()):
    from fz import *
from scipy.sparse import hstack,identity,csr_matrix
def qr(M,y,q):
    n_,k=M.shape;r=linprog(np.r_[np.zeros(k),np.full(n_,q),np.full(n_,1-q)],A_eq=hstack([csr_matrix(M),identity(n_),-identity(n_)]),b_eq=y,bounds=[(None,None)]*k+[(0,None)]*(2*n_),method='highs');return r.x[:k]
pin=lambda y,p,q:np.mean(np.maximum(q*(y-p),(q-1)*(y-p)))
VI=dict(comun=(-1.774,.003,.489,.428,.128),hasta=(-1.311,.05,.361,.458,.227))
q=float(sys.argv[1]);nom=sys.argv[2];ks=BA+['fzl']
for de,m in(('todas',np.ones(n,bool)),):
    y=np.log(np.maximum(me[m],4)/10);M=np.c_[np.ones(m.sum()),Z(ks)[m]];old=M[:,:5]@np.array(VI[nom]);f=aj.fold[m]%4;pr=np.zeros(m.sum())
    for k in range(4):t=f!=k;pr[~t]=M[~t]@qr(M[t],y[t],q)
    print(nom,de,m.sum(),'pinball viejo %.4f nuevo %.4f'%(pin(y,old,q),pin(y,pr,q)),dict(zip(['k']+ks,qr(M,y,q).round(3))))
    g=me[m]>=25
    for a_,b_ in((-9,-2),(-2,-.5),(-.5,.5),(.5,1),(1,9)):
        z=g&(F['sobre'][m]>=a_)&(F['sobre'][m]<b_);print('  tope',a_,b_,z.sum(),'radar p50,p90',np.percentile(me[m][z]/10,[50,90]).round(1),'viejo',np.exp(np.median(old[z])).round(1),'nuevo',np.exp(np.median(pr[z])).round(1))
