import numpy as np,json,baja,re
from scipy.ndimage import gaussian_filter as gf,zoom
from skimage import measure
z=np.load('cor.npz');lat,lon=z['lat'],z['lon'];land=(z['m']>.4)&(z['z']<1200)
d=((z['I']>=1)&z['W']).any(1).mean(0)*land
o=np.argsort(lat);d=d[o];land=land[o];lat=lat[o]
e=gf(d,1.0)/np.maximum(.35,gf(land.astype(float),1.0))
# a 0.25
gy=np.arange(-45,-17.9,.25);gx=np.arange(-74,-44.9,.25)
from scipy.interpolate import RegularGridInterpolator as RG
Y,X=np.meshgrid(gy,gx,indexing='ij');E=RG((lat,lon),e,bounds_error=False,fill_value=0)((Y,X))
C=baja.casos();R=np.zeros_like(E)
for c in C:R+=np.exp(-(((X-c[3])*np.cos(np.radians(c[2])))**2+(Y-c[2])**2)/(2*1.6**2))
Sx=.5*E/E.max()+.5*R/R.max()
for u in (.25,.3,.35,.4,.45,.5,.55):
    q=[Sx[abs(gy-c[2]).argmin(),abs(gx-c[3]).argmin()]>=u for c in C];print(u,round(np.mean(q),2),round((Sx>=u).mean(),3))
P={}
for n,u in (('a',.35),('b',.55)):
    P[n]=[[[round(float(gx[0]+.25*x),1),round(float(gy[0]+.25*y),1)] for y,x in measure.approximate_polygon(c,.6)] for c in measure.find_contours(np.pad(Sx,1),u) if len(c)>40]
    print(n,[len(x) for x in P[n]],P[n])
json.dump(P,open('cor.json','w'))
for c in C:print(c[0],c[1]-baja.D.timedelta(hours=3),round(c[2],2),round(c[3],2),c[4],c[5],c[6],sep='|')
