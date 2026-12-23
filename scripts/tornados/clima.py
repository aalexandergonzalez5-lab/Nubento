import baja,campos,json,random,os,sys,time,datetime as D,numpy as np
from concurrent.futures import ThreadPoolExecutor
B0=baja.B.replace('1959-2023_01_10-full_37-1h-0p25deg-chunk-1.zarr','1959-2023_01_10-6h-240x121_equiangular_with_poles_conservative.zarr')
baja.B=B0
M=json.load(open('m_1959-2023_01_10-6h-240x121_equiangular_with_poles_conservative.zarr.json'))['metadata'];ty=lambda k:M[k+'/.zarray']['dtype']
lat=np.frombuffer(baja.todo('latitude/0'),ty('latitude'));lon=np.frombuffer(baja.todo('longitude/0'),ty('longitude'));lev=np.frombuffer(baja.todo('level/0'),ty('level'))
P=[1000,925,850,700,600,500,400,300,250,200];iy=np.where((lat<=-16)&(lat>=-46))[0];ix=np.where((lon>=286)&(lon<=316))[0]
def una(c):
    fn=f'k/{c}.npz'
    if os.path.exists(fn):return
    d={}
    for v,s,pl in [('temperature','t',1),('specific_humidity','q',1),('u_component_of_wind','u',1),('v_component_of_wind','v',1),('10m_u_component_of_wind','u10',0),('10m_v_component_of_wind','v10',0),('2m_temperature','t2',0),('2m_dewpoint_temperature','d2',0),('surface_pressure','ps',0),('total_precipitation_6hr','pp',0)]:
        a=np.frombuffer(baja.todo(f'{v}/{c}.0.0.0' if pl else f'{v}/{c}.0.0'),'<f4').reshape((8,13,240,121) if pl else (8,240,121))
        if pl:a=a[:,[int(np.where(lev==n)[0][0]) for n in P]]
        d[s]=np.moveaxis(a[...,ix,:][...,iy],-1,-2)
    np.savez_compressed(fn,**d)
if __name__=='__main__':
    os.makedirs('k',exist_ok=True);random.seed(3);h0=D.datetime(1959,1,1);cs=set()
    # repartidos en el año: 10 de cada mes, 1991-2020
    for m in range(1,13):
        n=0
        while n<int(sys.argv[1]):
            t=D.datetime(random.randint(1991,2020),m,random.randint(1,28));c=int((t-h0).total_seconds()//21600)//8
            if c not in cs:cs.add(c);n+=1
    z=np.frombuffer(baja.todo('geopotential_at_surface/0.0'),'<f4').reshape(240,121)[ix][:,iy].T/9.80665;m=np.frombuffer(baja.todo('land_sea_mask/0.0'),'<f4').reshape(240,121)[ix][:,iy].T
    np.savez('fijok.npz',lat=lat[iy],lon=lon[ix]-360,z=z,m=m);t0=time.time()
    with ThreadPoolExecutor(16) as ex:list(ex.map(una,cs))
    json.dump(sorted(cs),open('k.json','w'));print(len(cs),round(time.time()-t0),'s')
