import json,os,numpy as np
X=json.load(open('sel.json'));Er=json.load(open('era.json'));lev=np.array(Er['lev']);Er=Er['d'];F=[]
yy,xx=np.mgrid[-45:46,-45:46];
qs=lambda td,p:(lambda e:622*e/(p-e))(6.112*np.exp(17.67*td/(td+243.5)))
for e in X:
    fn=f'x/{e["i"]}.npz'
    if not os.path.exists(fn):continue
    d=np.load(fn)
    if 'b' not in d or 'a' not in d:continue
    r=np.hypot(yy*2.7,xx*2.15);b,a=d['b'],d['a']
    if np.isnan(b[r<60]).mean()>.05:continue
    c=np.where(r<=25,b,999);m=np.nanmin(c);i,j=np.unravel_index(np.nanargmin(c),c.shape);rr=np.hypot((yy-yy[i,j])*2.7,(xx-xx[i,j])*2.15);an=b[(rr>9)&(rr<22)]
    fl=d['fl'];D=np.hypot((fl[:,0]-e['lat'])*111.2,(fl[:,1]-e['lon'])*111.2*np.cos(np.radians(e['lat']))) if len(fl) else np.array([])
    o=Er[str(e['i'])];p=lev;ok=p<o['ps']/100-5;t=np.array(o['t'])[ok]-273.15;q=np.array(o['q'])[ok]*1000;q=q/(1-q/1000);z=np.array(o['z'])[ok]/9.80665-e['alt'];u=np.array(o['u'])[ok];v=np.array(o['v'])[ok];pp=p[ok]
    s=np.argsort(z);z,t,q,u,v,pp=(k[s] for k in(z,t,q,u,v,pp));k=np.where(t>0)[0]
    if not len(k) or k[-1]+1>=len(t):continue
    k=k[-1];h=z[k]+(z[k+1]-z[k])*t[k]/(t[k]-t[k+1]);hm=h/1000;at=lambda y,zz:np.interp(zz,z,y)
    ga=e['T']/hm;ql=qs(e['Td'],o['ps']/100)*.93;qm=at(q,h);wi=max(0,hm*min(1,ql/12)*(ga*ga-30+ql-2*qm))**.5*5*.5144
    U=lambda zz:float(np.hypot(at(u,zz),at(v,zz)));tr=t[pp<=400].min();ztr=z[np.where(t==tr)[0][0]]/1000
    # aire descendente: bulbo humedo aproximado en el nivel de 0 C
    F.append(dict(i=e['i'],v=e['v'],w=e['w'],mn=m-273.15,ot=float(np.nanmean(an))-m,sob=tr-(m-273.15),dm=float(m-np.nanmin(np.where(r<=25,a,999))),are=int((b[r<75]<221).sum()),gr=float(np.nanstd(b[r<25])),
      f15=(D<15).sum()*2/10,f30=(D<30).sum()*2/10,hm=hm,ga=ga,ql=ql,qm=qm,wi=wi*3.6,u500=U(5500)*3.6,u700=U(3000)*3.6,u850=U(1300)*3.6,sh=float(np.hypot(at(u,6000)-u[0],at(v,6000)-v[0]))*3.6,dd=e['T']-e['Td'],T=e['T'],lap=(at(t,2500)-at(t,5500))/3,ztr=ztr,baj=e['baj'] or np.nan,hora=(e['t']/60-3)%24))
json.dump(F,open('feat.json','w'),default=float);K=[k for k in F[0] if k not in('i','v','w')];A={k:np.array([f[k] for f in F],float) for k in F[0]}
from scipy.stats import rankdata
W=A['w'];y=A['v'];hi=y>=70;print(len(y),hi.sum())
def wc(x,y,w):
    g=np.isfinite(x);x,y,w=x[g],y[g],w[g];mx,my=np.average(x,weights=w),np.average(y,weights=w);return np.average((x-mx)*(y-my),weights=w)/np.sqrt(np.average((x-mx)**2,weights=w)*np.average((y-my)**2,weights=w))
def auc(x):
    g=np.isfinite(x);x=x[g];h=hi[g];r=rankdata(x);return (r[h].sum()-h.sum()*(h.sum()+1)/2)/h.sum()/(~h).sum()
for k in K:print(f'{k:5} r={wc(A[k],y,W):+.2f} AUC70={auc(A[k]):.2f} med común={np.nanmedian(A[k][~hi]):.1f} fuerte={np.nanmedian(A[k][hi]):.1f}')
