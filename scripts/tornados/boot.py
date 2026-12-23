from fit import *
R=evalua(C,ctl);rg=np.random.default_rng(0);X=[R['stp actual'],R['sud ce0.5 h3 se1'],R['stp sin suelo']]
o=[]
for _ in range(300):
    i=rg.integers(0,len(C),len(C));o.append([auc(np.r_[np.ones(len(i)),np.zeros(6000)],np.r_[a[i],rg.choice(b,6000)]) for a,b in X])
o=np.array(o);print('nuevo-actual',np.percentile(o[:,1]-o[:,0],[2.5,50,97.5]).round(3),'nuevo-sinsuelo',np.percentile(o[:,1]-o[:,2],[2.5,50,97.5]).round(3))
a,b=X[1]
for u in (.5,.75,1,1.25,1.5,1.8,2,2.5,3,3.5):print(u,'tornados',round((a>=u).mean(),2),'tormentas',round((b>=u).mean(),3),'veces',round((a>=u).mean()/(b>=u).mean(),1))
A=[c for c in C]
print('F2+',[ (c[6],round(float(x),1)) for c,x in zip(C,a) if str(c[6])[:2] in('F2','F3','F4')])
IX2={'regla de hoy (punto)':lambda d:(stp(d)>=1)&(d['mu']>=1000)&(d['s6']>=20)}
h=np.array([bool(IX2['regla de hoy (punto)'](L(c[1].replace(minute=0)))[abs(lat-c[2]).argmin(),abs(lon-c[3]).argmin()]) for c in C]);print('regla de hoy en el punto',h.sum(),'de',len(h))
hm=np.array([mf((lambda d:IX2['regla de hoy (punto)'](d).astype(float))(L(c[1].replace(minute=0))),7)[abs(lat-c[2]).argmin(),abs(lon-c[3]).argmin()] for c in C]);print('a 75 km',hm.sum())
