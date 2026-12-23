from aj import *
import json
blo={e['i']:e['c'] for e in json.load(open('sel.json'))};B=np.array([blo[p['sc']] for p in R]);ub=np.unique(B)
def folds(s):
    r=np.random.default_rng(s);f=dict(zip(ub,r.permutation(len(ub))%8));return np.array([f[b] for b in B])
import aj;aj.fold=folds(3)
FL['lento']=np.clip(FL['vel'],10,70)
FL['reps']=(FL['veces']>=3)*1.
LIM={}
for k in('sobre','ray','ship','shear','lr','rot3','mmh','ancho','cape','pw'):
    lo,hi=np.percentile(FL[k],[2,98]);LIM[k]=(lo,hi);FL[k]=np.clip(FL[k],lo,hi)
print({k:(round(float(a),2),round(float(b),2),round(float(np.median(FL[k])),2)) for k,(a,b) in LIM.items()})
S_=dict(granizo=['sobre','ray','ship','shear','lr'],supercelda=['sobre','ray','rot3','shear','lr'],intensa=['mmh','ancho','sobre','ray','lento'],gr5=['sobre','ray','ship','shear','lr'])
CO=dict(granizo=(.08,.2,.4),supercelda=(.07,.2,.4),intensa=(.12,.25,.5),gr5=(.01,.05,.1))
out={}
for t,ks in S_.items():
    for ex in([],['hayot'],['reps'],['uv'],['salto']):
        p=cv(ks+ex,T[t]);print(t,ex,round(auc(p,T[t]),3),round(-np.mean(np.log(np.where(T[t],p,1-p))),4))
    p=cv(ks,T[t]);h=T[t];c=np.digitize(p,CO[t]);print('  niveles',[(i,int((c==i).sum()),round(h[c==i].mean()*100,1)) for i in range(4)],'casos en media+ %.0f%%'%((h&(c>=2)).sum()/h.sum()*100));out[t]=lg(Z(ks),h);print('  pesos',dict(zip(['k']+ks,out[t].round(3))))
# tamano: en las que tienen granizo
m=me>=15;ks=['sobre','ray','ship','shear','lr'];M=np.c_[np.ones(n),Z(ks)];y=np.log(me/10)
pr=np.zeros(n)
for k in range(8):
    t=m&(aj.fold!=k);pr[aj.fold==k]=M[aj.fold==k]@np.linalg.lstsq(M[t],y[t],rcond=None)[0]
b=np.linalg.lstsq(M[m],y[m],rcond=None)[0];e=np.exp(pr);print('tam pesos',b.round(3),'corr',np.corrcoef(pr[m],y[m])[0,1].round(2),'resid sd',(y[m]-pr[m]).std().round(2))
for a_,b_ in((0,2),(2,2.5),(2.5,3),(3,4),(4,9)):
    q_=m&(e>=a_)&(e<b_);print((a_,b_),q_.sum(),np.percentile(me[q_]/10,[10,50,90]).round(1) if q_.sum() else '')
old=a(lambda p:nn(p['p']['pel']['cm'],0));print('actual corr',np.corrcoef(old[m],y[m])[0,1].round(2),'medio actual',old[m].mean().round(2),'radar',(me[m]/10).mean().round(2))
