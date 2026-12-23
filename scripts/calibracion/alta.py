from dum import *
print('#####');sig=[set(p['p']['signals']) for p in R];per=a(lambda p:p['p']['perMin']);ti=np.array([bool(s&{'ot','uv'}) for s in sig]);sa=np.array(['salto' in s for s in sig])
for t in('granizo','supercelda'):
    ks=S_[t];M=Z(ks);p=np.zeros(n)
    for k in range(8):m=aj.fold!=k;b=lg(np.c_[M,D][m],T[t][m]);p[~m]=1/(1+np.exp(-b[0]-M[~m]@b[1:1+len(ks)]))
    h=T[t]
    for nom,g in(('p>=.5 tope',(p>=.5)&ti),('p>=.5 solo salto',(p>=.5)&sa&~ti),('p>=.5 nada',(p>=.5)&~sa&~ti),('.3-.5 <5 rayos sin tope',(p>=.3)&(p<.5)&(per<5)&~ti),('.3-.5 resto',(p>=.3)&(p<.5)&((per>=5)|ti)),('.2-.3',(p>=.2)&(p<.3))):print(t,nom,g.sum(),'%.0f%%'%(h[g].mean()*100))
