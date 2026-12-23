import json,os,io,re,sys,gzip,struct,random,time,numpy as np,h5py,requests,datetime as D
from PIL import Image
from concurrent.futures import ProcessPoolExecutor
Image.MAX_IMAGE_PIXELS=None
G='https://noaa-goes16.s3.amazonaws.com/';M='https://noaa-mrms-pds.s3.amazonaws.com/';ses=requests.Session();SH=29.
STEP=.025;W,H=1160,1520;LON=-76+(np.arange(W)+.5)*STEP-SH;LAT=18+(np.arange(H)+.5)*STEP
def get(u):
    for k in range(4):
        try:
            r=ses.get(u,timeout=40)
            if r.status_code==200:return r.content
        except Exception:pass
        time.sleep(1+k)
    raise RuntimeError(u[-60:])
def lista(b,p):return re.findall('<Key>([^<]*)</Key>',get(b+'?list-type=2&prefix='+p).decode())
def idx():
    re_,rp,Hh,l0=6378137.,6356752.31414,42164160.,np.radians(-75.);la=np.radians(LAT)[:,None];lo=np.radians(LON)[None,:];e2=1-(rp/re_)**2
    fc=np.arctan((rp/re_)**2*np.tan(la));rc=rp/np.sqrt(1-e2*np.cos(fc)**2);sx=Hh-rc*np.cos(fc)*np.cos(lo-l0);sy=-rc*np.cos(fc)*np.sin(lo-l0);sz=rc*np.sin(fc)+0*lo
    return np.arcsin(-sy/np.sqrt(sx**2+sy**2+sz**2)),np.arctan(sz/sx)
AX,AY=idx()
ini=lambda k:D.datetime.strptime(re.search(r'_s(\d{13})',k)[1],'%Y%j%H%M%S')
def ir(k):
    with h5py.File(io.BytesIO(get(G+k))) as f:
        v=f['CMI'];z=v[:].astype('f4');z[z>65000]=np.nan;z=z*v.attrs['scale_factor'][0]+v.attrs['add_offset'][0]
        j=np.round((AX-f['x'].attrs['add_offset'][0])/f['x'].attrs['scale_factor'][0]).astype(int);i=np.round((AY-f['y'].attrs['add_offset'][0])/f['y'].attrs['scale_factor'][0]).astype(int)
        ok=(i>=0)&(j>=0)&(i<z.shape[0])&(j<z.shape[1]);o=np.where(ok,z[np.clip(i,0,z.shape[0]-1),np.clip(j,0,z.shape[1]-1)],np.nan)
    return np.where(np.isfinite(o),np.clip(np.round((np.nan_to_num(o,nan=200)-160)/.7)+1,1,255),0).astype('u1')
def mrms(pr,t):
    ks=lista(M,f'CONUS/{pr}/{t:%Y%m%d}/MRMS_{pr}_{t:%Y%m%d-%H}');k=min(ks,key=lambda k:abs((D.datetime.strptime(k[-24:-9],'%Y%m%d-%H%M%S')-t).total_seconds()))
    b=gzip.decompress(get(M+k));p=16
    while b[p:p+4]!=b'7777':
        n,s=struct.unpack('>IB',b[p:p+5])
        if s==5:
            assert struct.unpack('>H',b[p+9:p+11])[0]==41;R=struct.unpack('>f',b[p+11:p+15])[0];sg=lambda x:-(x&0x7fff) if x&0x8000 else x;E_,De=(sg(x) for x in struct.unpack('>HH',b[p+15:p+19]))
        if s==7:im=np.array(Image.open(io.BytesIO(b[p+5:p+n]))).astype('f4')
        p+=n
    if im.shape==(7000,14000):im=im.reshape(3500,2,7000,2).max((1,3))
    assert im.shape==(3500,7000);a=((R+im*2.**E_)/10.**De)[::-1]  # de sur (20) a norte
    # maximo por celda de 0,025: bloques de 5 (0,05) y de vuelta al doble
    a=a[:3500,int((LON[0]-STEP/2+130)*100+.5):][:, :2900].reshape(700,5,580,5).max((1,3));o=np.full((H,W),-1.,'f4');q=np.repeat(np.repeat(a,2,0),2,1);o[80:80+1400]=q[:1400];return o
def una(e):
    fn=f'x/{e["i"]}.npz'
    if os.path.exists(fn):return 1
    try:
        t=D.datetime.fromisoformat(e['t']);ks=[]
        for h in (t-D.timedelta(hours=1),t):
            for m in '36':ks+=lista(G,f'ABI-L2-CMIPC/{h:%Y/%j/%H}/OR_ABI-L2-CMIPC-M{m}C13_')
        ks=sorted(set(ks),key=ini);T=[t-D.timedelta(minutes=m) for m in(30,20,10,0)];el=[min(ks,key=lambda k:abs((ini(k)-x).total_seconds())) for x in T]
        if any(abs((ini(k)-x).total_seconds())>200 for k,x in zip(el,T)):return 0
        d={f'ir{n}':ir(k) for n,k in enumerate(el)};ep=D.datetime(1970,1,1);d['ts']=np.array([(ini(k)-ep).total_seconds()+150 for k in el]);fin=ep+D.timedelta(seconds=d['ts'][-1]);g=[]
        de=fin-D.timedelta(minutes=36)
        for h in sorted({x.replace(minute=0,second=0) for x in(de,fin)}):g+=lista(G,f'GLM-L2-LCFA/{h:%Y/%j/%H}/')
        g=[k for k in sorted(set(g)) if de<=ini(k)<fin];d['ng']=len(g);L=[]
        for k in g:
            with h5py.File(io.BytesIO(get(G+k))) as f:
                la,lo=f['flash_lat'][:],f['flash_lon'][:];m=(la>18)&(la<56)&(lo>-105)&(lo<-76);L.append(np.c_[lo[m]+SH,-la[m],np.full(m.sum(),(ini(k)-ep).total_seconds()+10)])
        d['fl']=np.concatenate(L);q=fin+D.timedelta(minutes=40)
        for n,pr in(('mesh','MESH_Max_60min_00.50'),('rot','RotationTrackML60min_00.50'),('qpe','RadarOnly_QPE_01H_00.00')):d[n]=mrms(pr,q)
        np.savez_compressed(fn,**d);return 1
    except Exception as x:print(e['i'],repr(x)[:150],flush=True);return 0
if __name__=='__main__':
    random.seed(11);X=[];dd=[]
    # tramos de 2 dias (los de ERA5), de marzo a octubre de 2021 y 2022; en cada dia, una tarde y una noche
    h0=D.datetime(1959,1,1)
    while len(dd)<60:
        a=D.datetime(random.choice([2021,2022]),3,1)+D.timedelta(days=random.randint(0,243));c=(a-h0).days//2
        if c not in dd:dd.append(c)
    for c in dd:
        for n in(0,1):
            for h in(random.choice([19,20,21,22,23]),random.choice([0,1,2,3,4])):X.append(dict(i=len(X),c=c,t=(h0+D.timedelta(days=2*c+n,hours=h,minutes=random.choice([1,11,21,31,41]))).isoformat()))
    json.dump(X,open('sel.json','w'));Y=X[:int(sys.argv[1])] if len(sys.argv)>1 else X;t0=time.time()
    with ProcessPoolExecutor(int(sys.argv[2]) if len(sys.argv)>2 else 10) as ex:r=list(ex.map(una,Y))
    print(sum(r),len(r),round(time.time()-t0),'s')
