import json,os,numpy as np,time,datetime as D
from concurrent.futures import ThreadPoolExecutor
os.environ['KL']='1'
import baja
Z='1959-2023_01_10-6h-240x121_equiangular_with_poles_conservative.zarr'
baja.B='https://storage.googleapis.com/weatherbench2/datasets/era5/'+Z+'/'
M=json.load(open(f'm_{Z}.json'))['metadata'];ty=lambda k:M[k+'/.zarray']['dtype']
lat=np.frombuffer(baja.todo('latitude/0'),ty('latitude'));lon=np.frombuffer(baja.todo('longitude/0'),ty('longitude'));lev=np.frombuffer(baja.todo('level/0'),ty('level'))
h0=D.datetime(1959,1,1);X=json.load(open('sel.json'));G={}
for e in X:
    n=int((D.datetime.fromisoformat(e['t'])-h0).total_seconds()//3600//6);assert n//8==e['c'];G.setdefault(e['c'],[]).append((e['i'],n%8))
# caja de modelos de Nubento, espejada: lat -> -lat, lon -> lon-29
iy=np.where((lat>=13)&(lat<=62))[0];iy=iy[np.argsort(-lat[iy])][::-1];ix=np.where((lon>=360-111)&(lon<=360-72))[0]
NJ,NI=181,141;la=15+np.arange(NJ)*.25;lo=360-80-29+np.arange(NI)*.25
def bil(a):
    y=np.interp(la,lat[iy],np.arange(len(iy)));x=np.interp(lo,lon[ix],np.arange(len(ix)));j=np.minimum(y.astype(int),len(iy)-2);i=np.minimum(x.astype(int),len(ix)-2);fy=(y-j)[:,None];fx=(x-i)[None]
    g=lambda p,q:a[...,j+p,:][...,i+q];return (g(0,0)*(1-fx)+g(0,1)*fx)*(1-fy)+(g(1,0)*(1-fx)+g(1,1)*fx)*fy
z0=np.frombuffer(baja.todo('geopotential_at_surface/0.0'),'<f4').reshape(240,121)[ix][:,iy].T/9.80665
if __name__=='__main__':np.savez('fijok.npz',z=z0)
if not os.path.exists('fijok.npz'):np.savez('fijok.npz',z=z0)
import campos
assert campos.Z0.shape==z0.shape
def una(c):
    d={}
    if all(os.path.exists(f'k/{i}.bin') for i,_ in G[c]):return
    for v,s,pl in [('temperature','t',1),('specific_humidity','q',1),('u_component_of_wind','u',1),('v_component_of_wind','v',1),('geopotential','z',1),('10m_u_component_of_wind','u10',0),('10m_v_component_of_wind','v10',0),('2m_temperature','t2',0),('2m_dewpoint_temperature','d2',0),('surface_pressure','ps',0),('total_column_vapor','pw',0)]:
        a=np.frombuffer(baja.todo(f'{v}/{c}.0.0.0' if pl else f'{v}/{c}.0.0'),'<f4').reshape((8,13,240,121) if pl else (8,240,121))
        d[s]=np.moveaxis(a[...,ix,:][...,iy],-1,-2)
    d['v'],d['v10']=-d['v'],-d['v10'];out=[]
    for i,k in G[c]:out.append((i,{s:a[k] for s,a in d.items()}))
    return out
P=[int(p) for p in campos.P]
def cuenta(o):
    i,d=o;d=dict(d);sp=d['ps']/100;sl=np.argsort(-lev);qs=np.zeros_like(sp);y=np.zeros_like(sp,bool)
    # humedad de abajo: la del primer nivel sobre el suelo (el rocio a 2 m no esta en estos anios); agua: la suma de la columna
    for k in sl:
        m=~y&(lev[k]<sp-1);qs=np.where(m,d['q'][k],qs);y|=m
    ev=qs*sp/(.622+.378*qs);l=np.log(np.maximum(ev,1e-3)/6.112);d['d2']=np.minimum(243.5*l/(17.67-l)+273.15,d['t2']);pw=0*sp;a_,qa=sp,qs
    for k in sl:
        m=lev[k]<a_;pw=np.where(m,pw+(qa+d['q'][k])/2*(a_-lev[k])*100/9.80665,pw);qa=np.where(m,d['q'][k],qa);a_=np.where(m,lev[k],a_)
    d['pw']=pw;e=dict(d)
    for s in 'tquv':e[s]=np.stack([d[s][int(np.where(lev==p)[0][0])] if p in lev else None for p in P])
    e['pp']=0*d['ps'];mu=campos.calc(e)['mu'];T=d['t'];z=d['z']/9.80665;s=np.argsort(-lev);n=len(s)
    # tropopausa: nivel mas frio entre 400 y 70; altura de -20
    a=[k for k in s if 70<=lev[k]<=400];Tt=T[a];kt=Tt.argmin(0);tr=np.take_along_axis(Tt,kt[None],0)[0];ht=np.take_along_axis(z[a],kt[None],0)[0];h20=np.full_like(tr,np.nan)
    for a_,b_ in zip(s[:-1],s[1:]):
        m=(T[a_]>253.15)&(T[b_]<=253.15);h20=np.where(m,z[a_]+(z[b_]-z[a_])*(T[a_]-253.15)/np.where(m,T[a_]-T[b_],1),h20)
    td=d['d2']-273.15;ev=6.112*np.exp(17.67*td/(td+243.5));w2=622*ev/(d['ps']/100-ev)
    L=[mu,z0,d['u10'],d['v10'],d['pw'],d['t2'],w2,tr,ht,h20]+[d[q][int(np.where(lev==p)[0][0])] for q in 'ztquv' for p in(1000,925,850,700,600,500,400,300,250)]
    L=[x/9.80665 if 10<=q<19 else x for q,x in enumerate(L)]
    bil(np.stack(L).astype('f4')).astype('<f4').tofile(f'k/{i}.bin')
if __name__=='__main__':
    os.environ['OMP_NUM_THREADS']='1';t0=time.time()
    from concurrent.futures import ProcessPoolExecutor
    with ThreadPoolExecutor(8) as ex,ProcessPoolExecutor(3) as px:
        fs=[]
        for o in ex.map(una,G):
            for q in o or []:fs.append(px.submit(cuenta,q))
        for f in fs:f.result()
    print(len(os.listdir('k')),round(time.time()-t0),'s')
