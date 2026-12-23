import json,os,io,re,sys,time,random,numpy as np,h5py,requests,datetime as D
from concurrent.futures import ProcessPoolExecutor
B='https://noaa-goes16.s3.amazonaws.com/';ses=requests.Session()
STEP=.025;W,H=1160,1520;LON=-76+(np.arange(W)+.5)*STEP;LAT=-18-(np.arange(H)+.5)*STEP
def get(u,h=None):
    for k in range(4):
        try:
            r=ses.get(u,headers=h or {},timeout=40)
            if r.status_code in(200,206):return r
        except Exception:pass
        time.sleep(1+k)
    raise RuntimeError(u[-60:])
def lista(p):return re.findall('<Key>([^<]*)</Key>',get(B+'?list-type=2&prefix='+p).text)
class R(io.RawIOBase):
    Z=524288
    def __init__(s,k):
        s.k=k;s.p=0;r=get(B+k,{'Range':f'bytes=0-{s.Z-1}'});s.n=int(r.headers['Content-Range'].split('/')[1]);s.c={0:r.content}
    def seekable(s):return True
    def readable(s):return True
    def seek(s,o,w=0):s.p=o if w==0 else s.p+o if w==1 else s.n+o;return s.p
    def tell(s):return s.p
    def readinto(s,b):
        n=min(len(b),s.n-s.p);o=0
        while o<n:
            q,a=divmod(s.p,s.Z)
            if q not in s.c:s.c[q]=get(B+s.k,{'Range':f'bytes={q*s.Z}-{min(s.n,(q+1)*s.Z)-1}'}).content
            m=min(n-o,s.Z-a);b[o:o+m]=s.c[q][a:a+m];o+=m;s.p+=m
        return n
def xy(la,lo):
    re_,rp,Hh,l0=6378137.,6356752.31414,42164160.,np.radians(-75.);la=np.radians(la)[:,None];lo=np.radians(lo)[None,:];e2=1-(rp/re_)**2
    fc=np.arctan((rp/re_)**2*np.tan(la));rc=rp/np.sqrt(1-e2*np.cos(fc)**2);sx=Hh-rc*np.cos(fc)*np.cos(lo-l0);sy=-rc*np.cos(fc)*np.sin(lo-l0);sz=rc*np.sin(fc)+0*lo
    return np.arcsin(-sy/np.sqrt(sx**2+sy**2+sz**2)),np.arctan(sz/sx)
ini=lambda k:D.datetime.strptime(re.search(r'_s(\d{13})',k)[1],'%Y%j%H%M%S');ep=D.datetime(1970,1,1)
def una(e):
    fn=f'x/{e["i"]}.npz'
    if os.path.exists(fn):return 1
    try:
        t=D.datetime.fromisoformat(e['t']);ks=[]
        for h in {t-D.timedelta(hours=1),t}:
            for m in '346':ks+=lista(f'ABI-L2-CMIPF/{h:%Y/%j/%H}/OR_ABI-L2-CMIPF-M{m}C13_')
        # el barrido pasa por aca unos 7 minutos despues de empezar
        ks=[k for k in sorted(set(ks),key=ini) if ini(k)<=t-D.timedelta(minutes=5)][-4:]
        if len(ks)<4 or (t-ini(ks[-1])).total_seconds()>1500:return 0
        X=np.where(abs(LON-e['lon'])<3)[0];Y=np.where(abs(LAT-e['lat'])<2.6)[0];AX,AY=xy(LAT[Y],LON[X]);d=dict(x0=X[0],y0=Y[0])
        for n,k in enumerate(ks):
            with h5py.File(R(k)) as f:
                v=f['CMI'];j=np.round((AX-f['x'].attrs['add_offset'][0])/f['x'].attrs['scale_factor'][0]).astype(int);i=np.round((AY-f['y'].attrs['add_offset'][0])/f['y'].attrs['scale_factor'][0]).astype(int)
                a,b=i.min(),j.min();z=v[a:i.max()+1,b:j.max()+1].astype('f4');z[z>65000]=np.nan;z=z*v.attrs['scale_factor'][0]+v.attrs['add_offset'][0];o=z[i-a,j-b]
            d[f'ir{n}']=np.where(np.isfinite(o),np.clip(np.round((np.nan_to_num(o,nan=200)-160)/.7)+1,1,255),0).astype('u1')
        d['ts']=np.array([(ini(k)-ep).total_seconds()+450 for k in ks]);fin=ini(ks[-1])+D.timedelta(minutes=7.5);de=fin-D.timedelta(minutes=22);g=[]
        for h in sorted({x.replace(minute=0,second=0) for x in(de,fin)}):g+=lista(f'GLM-L2-LCFA/{h:%Y/%j/%H}/')
        g=[k for k in sorted(set(g)) if de<=ini(k)<fin];L=[];d['ng']=len(g)
        for k in g:
            with h5py.File(io.BytesIO(get(B+k).content)) as f:
                la,lo=f['flash_lat'][:],f['flash_lon'][:];m=(abs(la-e['lat'])<2.6)&(abs(lo-e['lon'])<3);L.append(np.c_[lo[m],la[m],np.full(m.sum(),(ini(k)-ep).total_seconds()+10)])
        d['fl']=np.concatenate(L) if L else np.zeros((0,3));np.savez_compressed(fn,**d);return 1
    except Exception as x:print(e['i'],repr(x)[:150],flush=True);return 0
if __name__=='__main__':
    X=json.load(open('sel.json'));X=X[:int(sys.argv[1])] if len(sys.argv)>1 else X;t0=time.time()
    with ProcessPoolExecutor(16) as ex:r=list(ex.map(una,X))
    print(sum(r),len(r),round(time.time()-t0),'s')
