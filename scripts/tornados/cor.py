import os;os.environ['KL']='1'
import numpy as np,json,glob
from concurrent.futures import ProcessPoolExecutor
import campos
F=campos.F;lat,lon=F['lat'],F['lon']
def f(fn):
    d=np.load(fn);n=[]
    for h in range(8):
        a={k:d[k][h] for k in d.files};a['pp']=a['pp']
        ps=a['ps']/100.;q=np.full_like(ps,np.nan)
        for i,p in enumerate(campos.P):q=np.where(np.isnan(q)&(ps>p),a['q'][i],q)
        e=np.minimum(ps*q/(.622+.378*q),campos.es(a['t2'])*.999);l=np.log(np.maximum(e,.01)/6.112);a['d2']=243.5*l/(17.67-l)+273.15
        c=campos.calc(a);ix=np.sqrt(np.minimum(3000,c['mu'])/1000)*(c['mu']>=100)*(2000-np.clip(c['lcl'],1000,2000))/1000*np.maximum(0,c['h3'])/170*np.minimum(30,c['s6'])/20
        n.append((np.nan_to_num(ix),(c['pp']>=1)&(c['mu']>=100)))
    return fn,np.array([x[0] for x in n]),np.array([x[1] for x in n])
if __name__=='__main__':
    with ProcessPoolExecutor(4) as ex:R=list(ex.map(f,sorted(glob.glob('k/*.npz'))))
    I=np.array([r[1] for r in R]);W=np.array([r[2] for r in R]);np.savez('cor.npz',I=I,W=W,c=[int(r[0][2:-4]) for r in R],lat=lat,lon=lon,m=F['m'],z=F['z'])
    for u in (1,2,3):
        d=((I>=u)&W).any((1,)) .mean(0)/2*365 # dias/año aprox: ventanas de 2 dias
        print('umbral',u);print('       '+' '.join(f'{x:4.0f}' for x in lon))
        for j in np.argsort(-lat):print(f'{lat[j]:6.1f} '+' '.join(f'{d[j,i]:4.0f}' if F['m'][j,i]>.4 and F['z'][j,i]<1500 else '   .' for i in range(len(lon))))
