import numpy as np,json,datetime as D,sys
from scipy.ndimage import maximum_filter as mf
import baja
F=np.load('fijo.npz');lat,lon,M=F['lat'],F['lon'],F['m']>.5;Z=F['z']
def stp(d,cap='mu',h='h1',div=150):
    c=np.minimum(3000,d[cap])/1500;l=(2000-np.clip(d['lcl'],1000,2000))/1000;s=np.minimum(30,d['s6'])/20*(d['s6']>=12.5)
    return c*l*np.maximum(0,d[h])/div*s*(d['suelo']>=-3)
def L(t):return dict(np.load(f'c/{t:%Y%m%d%H}.npz'))
C=baja.casos();ctl=[D.datetime.fromisoformat(x) for x in json.load(open('ctl.json'))]
if __name__=='__main__':
    K=['mu','ml','cin','lcl','h1','h3','s1','s6','suelo','td','pp','v850']
    A=[]
    for c in C:
        t=c[1].replace(minute=0);d=L(t);d['stp']=stp(d);d['stpml']=stp(d,'ml');i,j=abs(lat-c[2]).argmin(),abs(lon-c[3]).argmin();A.append([d[k][i,j] for k in K+['stp','stpml']]+[mf(d['stp'],7)[i,j],mf(d['pp'],7)[i,j],mf(d['mu'],7)[i,j]])
    A=np.array(A);
    B=[]
    for t in ctl:
        d=L(t);d['stp']=stp(d);d['stpml']=stp(d,'ml');st=(mf(d['pp'],7)>=.5)&(mf(d['mu'],7)>=100)&M&(d['mu']>=100)&(lat[:,None]<=-24)&(Z<1000);B.append(np.array([d[k][st] for k in K+['stp','stpml']]+[mf(d['stp'],7)[st]]))
    B=np.concatenate(B,1).T
    print(len(A),'tornados',B.shape,'celdas con tormenta')
    for n,k in enumerate(K+['stp','stpml','stpmax']):print(k.ljust(7),'TOR',np.nanpercentile(A[:,n],[10,25,50,75,90]).round(2),'  CTL',np.nanpercentile(B[:,n],[10,25,50,75,90]).round(2))
    print('sin lluvia ERA5 cerca',(A[:,-2]<.5).sum(),'sin CAPE',(A[:,-1]<100).sum())
