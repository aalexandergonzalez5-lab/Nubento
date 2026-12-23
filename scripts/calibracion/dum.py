from fin import *
import pickle
print('=====')
lon=a(lambda p:p['p']['lon']-29);la=a(lambda p:-p['p']['lat']);rg_=(lon>-95)*1+(la>37)*2;print(np.bincount(rg_))
sg=a(lambda p:len(p['p']['signals']))>0
D=np.column_stack([(rg_==k)*1. for k in(1,2,3)])-.25
CO=dict(granizo=(.08,.2,.4),supercelda=(.07,.2,.4),intensa=(.12,.25,.5),gr5=(.01,.05,.1));W={}
for t,ks in S_.items():
    M=Z(ks);h=T[t];p=np.zeros(n)
    for k in range(8):
        m=aj.fold!=k;b=lg(np.c_[M,D][m],h[m]);r=b[1+len(ks):];b0=b[0]-.25*r.sum()+ .25*r.sum();p[~m]=1/(1+np.exp(-b[0]-M[~m]@b[1:1+len(ks)]))
    b=lg(np.c_[M,D],h);W[t]=b[:1+len(ks)];print(t,round(auc(p,h),3),'dado',p.mean().round(3),'real',h.mean().round(3),dict(zip(['k']+ks,b.round(3))),'reg',b[1+len(ks):].round(2))
    c=np.digitize(p,CO[t]);print('   niveles',[(i,int((c==i).sum()),round(h[c==i].mean()*100)) for i in range(4)]);g=(FL['lr']>=6.5)&(FL['shear']>=12)
    print('   pampa',[(i,int((g&(c==i)).sum()),round(h[g&(c==i)].mean()*100) if (g&(c==i)).any() else None) for i in range(4)],'alta con senal %d %.0f, sin %d %.0f'%(((c==3)&sg).sum(),h[(c==3)&sg].mean()*100,((c==3)&~sg).sum(),h[(c==3)&~sg].mean()*100))
pickle.dump(W,open('W.pkl','wb'))
