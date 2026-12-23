import json,struct,sys,os,datetime as D,random,threading
import numpy as np,requests,openpyxl
from numcodecs import blosc
from concurrent.futures import ThreadPoolExecutor
blosc.use_threads=False
B='https://storage.googleapis.com/weatherbench2/datasets/era5/1959-2023_01_10-full_37-1h-0p25deg-chunk-1.zarr/'
L=threading.local();tot=[0]
def rng(k,a,b):
    if not hasattr(L,'s'):L.s=requests.Session()
    for i in range(4):
        try:
            r=L.s.get(B+k,headers={'Range':f'bytes={a}-{b-1}'},timeout=40);r.raise_for_status();tot[0]+=len(r.content);return r.content
        except Exception as e:
            if i==3:raise
def todo(k):
    r=requests.get(B+k,timeout=40);r.raise_for_status();return blosc.decompress(r.content)
def rows(k,rs):
    """rs: lista de (byte0,byte1) sin comprimir"""
    h=rng(k,0,16+4*1024);nb,bs,cb=struct.unpack('<III',h[4:16]);n=-(-nb//bs)
    if h[2]&2: raise SystemExit('memcpy')
    st=struct.unpack(f'<{n}I',h[16:16+4*n]);en=dict(zip(sorted(st),sorted(st)[1:]+[cb]))
    need=sorted({i for a,b in rs for i in range(a//bs,(b-1)//bs+1)});out={}
    # bloques seguidos en un pedido
    g=[]
    for i in need:
        if g and st[i]==en[st[g[-1][-1]]]:g[-1].append(i)
        else:g.append([i])
    for q in g:
        a=st[q[0]];raw=rng(k,a,en[st[q[-1]]])
        for i in q:
            c=raw[st[i]-a:en[st[i]]-a];u=min(bs,nb-i*bs)
            out[i]=blosc.decompress(h[:4]+struct.pack('<IIII',u,bs,20+len(c),20)+c)
    r=[]
    for a,b in rs:
        x=b''.join(out[i] for i in range(a//bs,(b-1)//bs+1));o=a//bs*bs;r.append(x[a-o:b-o])
    return r
lat=np.frombuffer(todo('latitude/0'),json.load(open('full.json'))['metadata']['latitude/.zarray']['dtype']);lev=np.frombuffer(todo('level/0'),'<i8');lon=np.frombuffer(todo('longitude/0'),json.load(open('full.json'))['metadata']['longitude/.zarray']['dtype'])
NIV=[1000,975,950,925,900,850,800,700,600,500,400,300,250,200]
iy=np.where((lat<=-20)&(lat>=-43))[0];y0,y1=iy[0],iy[-1]+1;ix=np.where((lon>=360-72)&(lon<=360-46))[0]
def campo(k,pl):
    f=lambda b:np.frombuffer(b,'<f4').reshape(-1,1440)[:,ix]
    if not pl:return f(rows(k,[(y0*5760,y1*5760)])[0])
    ls=[int(np.where(lev==n)[0][0]) for n in NIV];P=721*5760
    return np.stack([f(b) for b in rows(k,[(l*P+y0*5760,l*P+y1*5760) for l in ls])])
def bajar(t):
    fn=f'e/{t:%Y%m%d%H}.npz'
    if os.path.exists(fn):return
    n=int((t-D.datetime(1959,1,1)).total_seconds()//3600);d={}
    for v,s,pl in [('temperature','t',1),('specific_humidity','q',1),('u_component_of_wind','u',1),('v_component_of_wind','v',1),('10m_u_component_of_wind','u10',0),('10m_v_component_of_wind','v10',0),('2m_temperature','t2',0),('2m_dewpoint_temperature','d2',0),('surface_pressure','ps',0),('total_precipitation','pp',0)]:
        d[s]=campo(f'{v}/{n}.0.0.0' if pl else f'{v}/{n}.0.0',pl)
    np.savez_compressed(fn,**{k:x.astype('f4') for k,x in d.items()})
def casos():
    o=[]
    for r in list(openpyxl.load_workbook('zn/t.xlsx',data_only=True).active.iter_rows(values_only=True))[2:]:
        if not isinstance(r[1],D.datetime) or not isinstance(r[4],(int,float)):continue
        lt,ut=r[2],r[3]
        if isinstance(ut,D.datetime):ut=ut.time()
        if not isinstance(ut,D.time):print('sin hora',r[:9]);continue
        d=r[1]+D.timedelta(hours=ut.hour,minutes=ut.minute)
        if isinstance(lt,D.time) and ut<lt:d+=D.timedelta(days=1)
        o.append((r[0],d,r[4],r[5],r[6],r[7],r[8]))
    return o
if __name__=='__main__':
    os.makedirs('e',exist_ok=True);cs=casos();print(len(cs),lat[y0],lat[y1-1],len(ix))
    random.seed(1);T=[c[1].replace(minute=0) for c in cs];T=sorted(set(T));ctl=[]
    for t in T:
        while True:
            y=random.randint(1991,2020);x=t.replace(year=y,day=min(28,t.day))+D.timedelta(days=random.randint(-15,15))
            if all(abs((x-z).days)>1 for z in T):ctl.append(x);break
    json.dump([x.isoformat() for x in ctl],open('ctl.json','w'))
    z=todo('geopotential_at_surface/0.0') ;m=todo('land_sea_mask/0.0')
    np.savez('fijo.npz',lat=lat[y0:y1],lon=lon[ix]-360,z=np.frombuffer(z,'<f4').reshape(721,1440)[y0:y1][:,ix]/9.80665,m=np.frombuffer(m,'<f4').reshape(721,1440)[y0:y1][:,ix])
    L0=(T+ctl)[:int(sys.argv[1])] if len(sys.argv)>1 else T+ctl
    import time;t0=time.time()
    with ThreadPoolExecutor(16) as ex:
        for f in [ex.submit(bajar,t) for t in L0]:
            try:f.result()
            except Exception as e:print('ERR',repr(e)[:150])
    print(len(L0),'horas',round(time.time()-t0),'s',tot[0]>>20,'MB')
