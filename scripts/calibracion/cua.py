from dum import *
from reg import qr
print('#####')
sup={}
CO=dict(granizo=(.1,.3,.5),supercelda=(.1,.3,.5),intensa=(.12,.25,.5))
ks=S_['granizo'];M=np.c_[np.ones(n),Z(ks),D];y=np.log(np.maximum(me,4)/10)
from concurrent.futures import ProcessPoolExecutor
def f(a_):q,k=a_;t=(aj.fold%4)!=k;return qr(M[t],y[t],q)
if __name__=='__main__':
    with ProcessPoolExecutor(4) as ex:o=list(ex.map(f,[(q,k) for q in(.5,.9) for k in(0,1,2,3,9)]))
    for w,q in enumerate((.5,.9)):
        b=o[w*5+4];pr=np.zeros(n)
        for k in range(4):m=(aj.fold%4)==k;pr[m]=M[m][:,:6]@o[w*5+k][:6]
        W[f'cm{int(q*10)}']=b[:6];e=np.exp(pr);print(q,b[:6].round(3),'debajo %.2f'%(y<=pr).mean(),[(u,int(((e>=u)&(e<v)).sum()),round(float((me/10<=e)[(e>=u)&(e<v)].mean()),2)) for u,v in((1,2),(2,3),(3,4),(4,5),(5,9)) if ((e>=u)&(e<v)).any()])
    pickle.dump(W,open('W.pkl','wb'));print({k:v.round(3).tolist() for k,v in W.items()});print('medios',{k:round(float(FL[k].mean()),2) for k in('sobre','ray','ship','shear','lr','rot3','mmh','ancho','lento')},LIM)
