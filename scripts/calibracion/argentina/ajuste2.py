import io,contextlib
with contextlib.redirect_stdout(io.StringIO()):
    from fz import *
lon=a(lambda p:p['p']['lon']-29);la=a(lambda p:-p['p']['lat']);rg_=(lon>-95)*1+(la>37)*2;D=np.column_stack([(rg_==k)*1. for k in(1,2,3)])-.25;D0=D*0
sg=a(lambda p:bool(p['p']['ot'] or p['p']['uv']))>0;r5=np.expm1(FL['ray'])>=5
sh=F['ship']**2;sh=np.where(np.isfinite(sh),sh,0);dj=np.where(sh>=.3,3,np.where((sh>=.2)|((FL['lr']>=7)&(sh>=.1)),2,1));prop=np.where(sg,3,np.where(r5,2,1))
ag=a(lambda p:nn(p['p']['pel']['sobre']))
VJ=dict(k=-8.66,w=[.294,.943,1.099,.72])
def niv(p):return np.minimum(np.minimum(np.digitize(p,(.1,.3,.5)),prop),dj)
def ta(nom,p,h,sel=None):
    c=niv(p);print('  ',nom,'auc %.3f'%auc(p,h),'dado %.3f real %.3f'%(p.mean(),h.mean()),'niveles',[(i,int((c==i).sum()),round(100*h[c==i].mean())) for i in range(4)],'>=4cm',[round(100*(me>=40)[c==i].mean()) for i in range(4)],'captados media+ %d%%'%(100*(h&(c>=2)).sum()/h.sum()));return c
h=me>=25;pv=1/(1+np.exp(-VJ['k']-Z(BA)@np.array(VJ['w'])));ta('vieja',pv,h)
h=me>=25;h4=me>=40;R_={}
def corre(ks,h):
    M=Z(ks);p=np.zeros(n)
    for k in range(8):m=aj.fold!=k;b=lg(np.c_[M,D][m],h[m]);p[~m]=1/(1+np.exp(-b[0]-M[~m]@b[1:1+len(ks)]))
    b=lg(np.c_[M,D],h);return p,b[:1+len(ks)]
pwr=np.where(np.isfinite(F['pw']),F['pw'],43);apw=np.array([f['pwat'] or 0 for f in A])
ks=BA+['fzl'];p,w=corre(ks,h);p4,w4=corre(ks,h4);c=niv(p)
nc=np.exp(np.c_[np.ones(n),Z(ks)]@np.array([-1.271,.008,.488,.449,.117,-.121]));nh=np.exp(np.c_[np.ones(n),Z(ks)]@np.array([-.279,.056,.342,.587,.272,-.339]))
R5=lambda v:np.minimum(6,np.maximum(.5,np.round(v*2)/2));z=R5(nh);x=np.minimum(z,R5(nc));g=c>=2
for t in(1,2):
    m=g&((p4>=.1)==(t==2));print('tam',t,m.sum(),'cmDe',np.bincount((x[m]*2).astype(int)),'cm',np.bincount((z[m]*2).astype(int)),'radar p50 p90',np.percentile(me[m]/10,[50,90]).round(1))
    for a_,b_ in((-9,-1.5),(-1.5,0),(0,.8),(.8,9)):
        q=g&(FL['sobre']>=a_)&(FL['sobre']<b_)
        if t==2:print('  tope',a_,b_,q.sum(),'>=2.5 %d%% >=4 %d%%'%(100*h[q].mean(),100*h4[q].mean()),'dice grande %d%%'%(100*(p4[q]>=.1).mean()))
print('muy grande');h5=me>=50
for nom,q in(('todas alta',c==3),('cmDe>=3.5',(c==3)&(x>=3.5)),('cmDe>=4',(c==3)&(x>=4)),('p4>=.2',(c==3)&(p4>=.2)),('p4>=.3',(c==3)&(p4>=.3)),('p4>=.4',(c==3)&(p4>=.4)),('p4>=.5',(c==3)&(p4>=.5)),('p4>=.4 sin alta',(c==2)&(p4>=.4))):print(nom,q.sum(),'>=4 %.0f >=5 %.0f'%(100*h4[q].mean(),100*h5[q].mean()) if q.any() else '')
print('final');q=(p4>=.1)|(x>2)
for t in(False,True):m=g&(q==t);print(t,m.sum(),'>=2.5 %.0f >=4 %.0f'%(100*h[m].mean(),100*h4[m].mean()))
