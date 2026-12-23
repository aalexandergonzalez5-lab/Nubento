import json,glob,numpy as np
O=[p for f in glob.glob('o[0-9]*.json') for p in json.load(open(f))];by={}
for p in O:by.setdefault(p['sc'],[]).append(p)
R=[]
for sc,ps in by.items():
    d=np.load(f'x/{sc}.npz');A={k:d[k] for k in('mesh','rot','qpe')};H,W=A['mesh'].shape
    # rotacion que cae sobre granizo del radar (MESH) a una celda o menos: saca el ruido del borde
    for p in ps:
        q=p['p'];la=-q['lat'];m=q.get('motion') or dict(kmh=0,heading=0);h=np.radians(m['heading']);c=np.cos(np.radians(la));rad=max(12,min(20,q.get('r') or 12));S=np.zeros((0,2),int);msk={}
        j0,i0=(la-18)/.025,(q['lon']+76)/.025;b=[]
        for t in(-15,0,15,30):
            km=m['kmh']*t/60;jj=j0-(km*np.cos(h))/111.3/.025;ii=i0+(km*np.sin(h))/111.3/c/.025   # espejado: norte de aca = sur alla
            a,e=int(max(0,jj-9)),int(min(H,jj+10));f,g=int(max(0,ii-10)),int(min(W,ii+11))
            if e-a<3 or g-f<3:continue
            y,x=np.mgrid[a:e,f:g];o=np.hypot((y-jj)*2.78,(x-ii)*2.78*c)<=rad;b.append([A[k][a:e,f:g][o] for k in('mesh','rot','qpe')])
        if len(b)<4 or max((z[2]>=0).mean() for z in b)<.9:continue
        me,ro,qp=(np.concatenate([z[k] for z in b]) for k in range(3))
        p['mesh']=float(me.max());p['rot']=float(ro.max());p['rotg']=float(max([0,*ro[me>=6]]));p['qpe']=float(qp.max());p['area']=float((me>=20).mean());R.append(p)
json.dump(R,open('u.json','w'));print(len(O),len(R),len(by))
