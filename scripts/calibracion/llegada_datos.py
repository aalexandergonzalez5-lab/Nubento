import json,glob,numpy as np
from sklearn.linear_model import LogisticRegression as LR
from sklearn.metrics import roc_auc_score as auc
V=[dict(x,d=f[-15:-5]) for f in sorted(glob.glob('/tmp/claude-0/s/024347663969/scratchpad/et2-*.json')) for x in json.load(open(f)) if x['hay'] and x['hay'][0][0]>0]
def F(x):
    e,p,r,a,b,an,v,med,lado,km=x['hay'][0]
    al=(e/60*v)+r+10;an_=lado/(r+10+al*.2)
    t5=np.log((a+.3)/(b+.3)); t15=np.log((p+.3)/(an+.3)) if an else 0
    return [np.log(e),np.log(p),min(3,len(x['hay'])),t5,t15,float(not an),an_,abs(np.log(v/50)),med,np.log(sum(h[1] for h in x['hay']))]
N=['eta','rayos','cuantas','t5','t15','nueva','lado','vel','med','suma']
X=np.array([F(x) for x in V]);e=np.array([x['hay'][0][0] for x in V]);o=np.array([np.nan if x['ob'] is None else x['ob'] for x in V]);y=o<=e*1.35+20;d=np.array([x['d'] for x in V])
print(len(V),{k:int((d==k).sum()) for k in set(d)},y.mean())
mu,sd=X.mean(0),X.std(0);Z=(X-mu)/sd
def cv(c):
    p=np.zeros(len(V))
    for k in set(d):
        m=d!=k;w=1/np.array([np.sum(d[m]==q) for q in d[m]]);w*=len(w)/w.sum();p[~m]=LR().fit(Z[m][:,c],y[m],w).predict_proba(Z[~m][:,c])[:,1]
    return p
for c in([0],[0,1],[0,1,2],[0,1,2,3],[0,1,2,3,4,5],[0,1,2,3,6],[0,1,2,3,6,7],range(10),[0,3,6,7,9],[0,3,4,6,7,9]):
    c=list(c);p=cv(c);print([N[i] for i in c],'%.3f'%auc(y,p),[(a,int(((p>=a)&(p<b)).sum()),round(y[(p>=a)&(p<b)].mean()*100)) for a,b in((0,.3),(.3,.45),(.45,.6),(.6,.7),(.7,1)) if ((p>=a)&(p<b)).sum()])
c=[0,3,6,7,9];w=1/np.array([np.sum(d==q) for q in d]);w*=len(w)/w.sum();m=LR().fit(X[:,c],y,w);print(m.intercept_,dict(zip([N[i] for i in c],m.coef_[0].round(3))))
# horario: con que rango se acierta
for a,b in((1,15),(15,30),(30,45),(45,60),(60,90),(90,121)):
    q=(e>=a)&(e<b)&y;er=(o-e)[q];print(a,b,q.sum(),'dif 10/25/50/75/90',np.percentile(er,[10,25,50,75,90]).round())
# por tormenta sola que se apaga
r5=np.array([(x['hay'][0][3]+.05)/(x['hay'][0][4]+.05) for x in V]);t15=np.array([x['hay'][0][1]/x['hay'][0][5] if x['hay'][0][5] else np.nan for x in V]);n1=np.array([len(x['hay'])==1 for x in V])
for nm,q in(('se apaga: 5<.7 y 15<.8',(r5<.7)&(t15<.8)),('5<.6 y 15<.6',(r5<.6)&(t15<.6)),('estable',(r5>=.7)&(t15>=.8)),('crece',(r5>1.2)&(t15>1.25))):print(nm,q.sum(),'%.0f%%'%(y[q].mean()*100),'cerca(<45)',(q&(e<45)).sum(),'%.0f%%'%(y[q&(e<45)].mean()*100),'sola',(q&n1).sum(),'%.0f%%'%(y[q&n1].mean()*100))
