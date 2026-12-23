import json,os,io,re,sys,time,numpy as np,h5py,requests,datetime as D
from concurrent.futures import ProcessPoolExecutor
B='https://noaa-goes16.s3.amazonaws.com/'
ses=requests.Session()
def lista(p):
    return re.findall('<Key>([^<]*)</Key>',ses.get(B+'?list-type=2&prefix='+p,timeout=30).text)
class R(io.RawIOBase):
    def __init__(s,k):
        s.k=k;s.p=0;s.c={};r=ses.get(B+k,headers={'Range':'bytes=0-524287'},timeout=30);s.n=int(r.headers['Content-Range'].split('/')[1]);s.Z=524288;s.c[0]=r.content
    def seekable(s):return True
    def readable(s):return True
    def seek(s,o,w=0):s.p=o if w==0 else s.p+o if w==1 else s.n+o;return s.p
    def tell(s):return s.p
    def readinto(s,b):
        n=min(len(b),s.n-s.p);out=0
        while out<n:
            q,o=divmod(s.p,s.Z)
            if q not in s.c:s.c[q]=ses.get(B+s.k,headers={'Range':f'bytes={q*s.Z}-{min(s.n,(q+1)*s.Z)-1}'},timeout=30).content
            m=min(n-out,s.Z-o);b[out:out+m]=s.c[q][o:o+m];out+=m;s.p+=m
        return n
def xy(lat,lon):
    re_,rp,H,l0=6378137.,6356752.31414,42164160.,np.radians(-75.);e2=1-(rp/re_)**2;la=np.radians(lat);lo=np.radians(lon)
    fc=np.arctan((rp/re_)**2*np.tan(la));rc=rp/np.sqrt(1-e2*np.cos(fc)**2);sx=H-rc*np.cos(fc)*np.cos(lo-l0);sy=-rc*np.cos(fc)*np.sin(lo-l0);sz=rc*np.sin(fc)
    return np.arcsin(-sy/np.sqrt(sx**2+sy**2+sz**2)),np.arctan(sz/sx)
ini=lambda k:D.datetime.strptime(re.search(r'_s(\d{13})',k)[1],'%Y%j%H%M%S')
def una(e):
    fn=f'x/{e["i"]}.npz'
    if os.path.exists(fn):return 1
    try:
        t=D.datetime.fromtimestamp(e['t']*60,D.UTC).replace(tzinfo=None);d={}
        ks=[]
        for h in (t-D.timedelta(hours=1),t):
            ks+=[k for m in('3','4','6') for k in lista(f'ABI-L2-CMIPF/{h:%Y/%j/%H}/OR_ABI-L2-CMIPF-M{m}C13_')]
        ks.sort(key=ini);a=[k for k in ks if ini(k)<=t-D.timedelta(minutes=3)]
        if not a:return 0
        k1=a[-1];an=[k for k in a if ini(k)<=ini(k1)-D.timedelta(minutes=14)];X,Y=xy(e['lat'],e['lon'])
        for n,k in(('b',k1),('a',an[-1] if an else None)):
            if not k:continue
            with h5py.File(R(k)) as f:
                v=f['CMI'];j=round((X-f['x'].attrs['add_offset'][0])/f['x'].attrs['scale_factor'][0]);i=round((Y-f['y'].attrs['add_offset'][0])/f['y'].attrs['scale_factor'][0])
                z=v[i-45:i+46,j-45:j+46].astype(float);z[z>65000]=np.nan
                d[n]=(z*v.attrs['scale_factor'][0]+v.attrs['add_offset'][0]).astype('f4');d['t'+n]=(ini(k)-t).total_seconds()/60
        g=[]
        for h in {(t-D.timedelta(minutes=10)).replace(minute=0),t.replace(minute=0)}:g+=lista(f'GLM-L2-LCFA/{h:%Y/%j/%H}/')
        g=[k for k in sorted(set(g)) if t-D.timedelta(minutes=10)<=ini(k)<t][::2];L=[]
        for k in g:
            with h5py.File(io.BytesIO(ses.get(B+k,timeout=30).content)) as f:
                la,lo=f['flash_lat'][:],f['flash_lon'][:]
                m=(abs(la-e['lat'])<1)&(abs(lo-e['lon'])<1.2);L.append(np.c_[la[m],lo[m]])
        d['fl']=np.concatenate(L) if L else np.zeros((0,2));d['ng']=len(g);np.savez_compressed(fn,**d);return 1
    except Exception as x:
        print(e['i'],repr(x)[:120],flush=True);return 0
if __name__=='__main__':
    X=json.load(open('sel.json'));X=X[:int(sys.argv[1])] if len(sys.argv)>1 else X;t0=time.time()
    with ProcessPoolExecutor(14) as ex:r=list(ex.map(una,X))
    print(sum(r),len(r),round(time.time()-t0),'s')
