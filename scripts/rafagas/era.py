import json,os,sys,time,datetime as D,numpy as np
from concurrent.futures import ThreadPoolExecutor
import baja
Z='1959-2023_01_10-6h-240x121_equiangular_with_poles_conservative.zarr'
baja.B='https://storage.googleapis.com/weatherbench2/datasets/era5/'+Z+'/'
M=json.load(open(f'm_{Z}.json'))['metadata'];ty=lambda k:M[k+'/.zarray']['dtype']
lat=np.frombuffer(baja.todo('latitude/0'),ty('latitude'));lon=np.frombuffer(baja.todo('longitude/0'),ty('longitude'));lev=np.frombuffer(baja.todo('level/0'),ty('level'))
h0=D.datetime(1959,1,1);G={}
for e in json.load(open('sel.json')):
    # el aire de antes de la tormenta: la hora de 6 en 6 anterior al pico
    n=int((e['t']/60-(h0-D.datetime(1970,1,1)).total_seconds()/3600-1)//6);G.setdefault(n//8,[]).append((e['i'],n%8,e['lat'],e['lon']))
def una(c):
    if os.path.exists(f'k/{c}.json'):return
    o={}
    for v,s,pl in [('temperature','t',1),('specific_humidity','q',1),('u_component_of_wind','u',1),('v_component_of_wind','v',1),('geopotential','z',1),('2m_temperature','t2',0),('2m_dewpoint_temperature','d2',0),('surface_pressure','ps',0)]:
        a=np.frombuffer(baja.todo(f'{v}/{c}.0.0.0' if pl else f'{v}/{c}.0.0'),'<f4').reshape((8,13,240,121) if pl else (8,240,121))
        for i,k,la,lo in G[c]:o.setdefault(i,{})[s]=np.asarray(a[k,...,abs(lon-(lo%360)).argmin(),abs(lat-la).argmin()]).tolist()
    json.dump(o,open(f'k/{c}.json','w'))
t0=time.time()
with ThreadPoolExecutor(12) as ex:list(ex.map(una,G))
r={}
for c in G:r.update(json.load(open(f'k/{c}.json')))
json.dump(dict(lev=lev.tolist(),d=r),open('era.json','w'));print(len(G),len(r),round(time.time()-t0))
