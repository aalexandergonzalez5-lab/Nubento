import numpy as np,glob,sys
from concurrent.futures import ProcessPoolExecutor
import os as _o
K=bool(_o.environ.get('KL'))
P=np.array([1000,925,850,700,600,500,400,300,250,200.] if K else [1000,975,950,925,900,850,800,700,600,500,400,300,250,200.]);F=np.load('fijok.npz' if K else 'fijo.npz');Z0=F['z'];Rd=287.05;g=9.80665
NB=int((P>=700).sum());I850=int(np.where(P==850)[0][0])
def es(T):return 6.112*np.exp(17.67*(T-273.15)/(T-29.65))
def rs(T,p):e=np.minimum(es(T),p*.5);return .622*e/(p-e)
def the(T,w,p):
    w=np.maximum(w,1e-5);e=p*w/(.622+w);l=np.log(e/6.112);td=243.5*l/(17.67-l)+273.15;td=np.minimum(td,T);tl=1/(1/(td-56)+np.log(T/td)/800)+56
    return T*(1000/p)**(.2854*(1-.28*w))*np.exp((3.376/tl-.00254)*w*1000*(1+.81*w)),tl
def sube(T,w,p,N,cin=False):
    """CAPE virtual (y CIN) de una parcela (T,w,p) contra el entorno N=(ps,niveles T,q,z,suelo)"""
    te,tl=the(T,w,p);pl=p*(tl/T)**(1/.2854);Tp=T.copy();c=np.zeros_like(T);ci=np.zeros_like(T);b0=None;pp=p.copy();z0=None
    tv=lambda T,w:T*(1+.61*w)
    for q in np.arange(1000,199,-25.):
        v=p>=q;pn=np.minimum(np.full_like(p,q),pp)
        # seca hasta el LCL, despues pseudoadiabatica
        d=pn>=pl;Td=T*(pn/p)**.2854
        a=pp.copy();a=np.where(pp>pl,np.minimum(pp,np.maximum(pl,pn)),pp);Tm=np.where(pp>pl,T*(a/p)**.2854,Tp)
        dp=pn-a
        for _ in range(1):
            def f(Tx,px):
                r=rs(Tx,px);L=2.501e6;return (Rd*Tx+L*r)/(1005+L*L*r*.622/(Rd*Tx*Tx))/px
            k1=f(Tm,a);k2=f(Tm+k1*dp/2,a+dp/2);Tm=Tm+k2*dp
        Tn=np.where(d,Td,Tm);wn=np.where(d,w,rs(Tn,pn));Te,qe,ze=N(pn);B=(tv(Tn,wn)-tv(Te,qe))/tv(Te,qe)*g
        if b0 is not None:
            m=(b0+B)/2*np.maximum(0,ze-z0);c+=np.where(v,np.maximum(0,m),0);ci+=np.where(v&(c<50),np.minimum(0,m),0)
        b0,z0,Tp,pp=B,ze,Tn,pn
    return c,ci
def uno(fn):
    return np.savez('c/'+fn[2:],**calc(np.load(fn)))
def calc(d):
    t,q,u,v=(d[k].astype('f8') for k in 'tquv');ps=d['ps']/100.;T2=d['t2'].astype('f8');td=d['d2']-273.15;e=6.112*np.exp(17.67*td/(td+243.5));w2=.622*e/(ps-e);w=q/(1-q)
    # columnas con el suelo abajo
    X=np.log(P);arr=P[:,None,None]<ps-2
    z=np.zeros_like(t);zb=Z0.astype('f8').copy();lp=np.log(ps);Tb=T2*(1+.61*w2)
    for i in range(len(P)):
        tv=t[i]*(1+.61*q[i]);h=Rd/g*(tv+Tb)/2*(lp-X[i]);z[i]=zb+h
        zb=np.where(arr[i],z[i],zb);lp=np.where(arr[i],X[i],lp);Tb=np.where(arr[i],tv,Tb)
    zs=z-Z0
    def N(p):
        lpq=np.log(p);T_,q_,z_=T2.copy(),w2.copy(),np.zeros_like(T2);x0=np.log(ps);A=(T2,w2,np.zeros_like(T2))
        for i in range(len(P)):
            ok=arr[i];s=ok&(lpq<=x0)&(lpq>=X[i]);r=np.where(s,(x0-lpq)/np.maximum(1e-6,x0-X[i]),0)
            for o,a,b in ((T_,A[0],t[i]),(q_,A[1],w[i]),(z_,A[2],zs[i])):o[s]=(a+(b-a)*r)[s]
            A=tuple(np.where(ok,b,a) for a,b in zip(A,(t[i],w[i],zs[i])));x0=np.where(ok,X[i],x0)
        return T_,q_,z_
    # mas inestable de los 250 hPa de abajo
    te2=the(T2,w2,ps)[0];best=te2.copy();bT,bw,bp=T2.copy(),w2.copy(),ps.copy();arr150=np.full_like(te2,-1e9)
    for i in range(NB):
        ok=arr[i]&(ps-P[i]<=250);x=np.where(ok,the(t[i],w[i],P[i])[0],-1e9)
        arr150=np.where(arr[i]&(ps-P[i]<=150)&(P[i]>=850),np.maximum(arr150,x),arr150);m=x>best
        best=np.where(m,x,best);bT=np.where(m,t[i],bT);bw=np.where(m,w[i],bw);bp=np.where(m,P[i],bp)
    mu,_=sube(bT,bw,bp,N)
    # capa mezclada 100 hPa: promedio de theta y w en 5 puntos
    th=0;wm=0
    for k in range(5):
        pk=ps-25*k;a,b,_=N(pk);th=th+a*(1000/pk)**.2854/5;wm=wm+b/5
    Tm=th*(ps/1000)**.2854;ml,cin=sube(Tm,wm,ps.copy(),N)
    # viento
    zz=[np.full_like(T2,10.)];uu=[d['u10'].astype('f8')];vv=[d['v10'].astype('f8')]
    for i in range(len(P)-1):
        ok=arr[i]&(zs[i]>zz[-1]+1);zz.append(np.where(ok,zs[i],zz[-1]));uu.append(np.where(ok,u[i],uu[-1]));vv.append(np.where(ok,v[i],vv[-1]))
    zz,uu,vv=map(np.array,(zz,uu,vv))
    def at(h):
        a,b=uu[0].copy(),vv[0].copy()
        for i in range(len(zz)-1):
            s=(zz[i]<=h)&(zz[i+1]>=h)&(zz[i+1]>zz[i]);r=np.where(s,(h-zz[i])/np.where(s,zz[i+1]-zz[i],1),0)
            a=np.where(s,uu[i]+r*(uu[i+1]-uu[i]),a);b=np.where(s,vv[i]+r*(vv[i+1]-vv[i]),b)
        return a,b
    H=np.arange(0,6001,250.);H[0]=10;W=[at(h) for h in H];U=np.array([x[0] for x in W]);V=np.array([x[1] for x in W])
    mu_,mv_=np.trapezoid(U,H,axis=0)/5990,np.trapezoid(V,H,axis=0)/5990;cu,cv=U[22:].mean(0)-U[:3].mean(0),V[22:].mean(0)-V[:3].mean(0);s=np.maximum(1,np.hypot(cu,cv))
    sx,sy=mu_-7.5*cv/s,mv_+7.5*cu/s
    def srh(n):return -sum((U[i+1]-sx)*(V[i]-sy)-(U[i]-sx)*(V[i+1]-sy) for i in range(n))
    o=dict(mu=mu,ml=ml,cin=cin,lcl=125*np.maximum(0,T2-d['d2']),h1=srh(4),h3=srh(12),s1=np.hypot(U[4]-U[0],V[4]-V[0]),s6=np.hypot(U[24]-U[0],V[24]-V[0]),suelo=te2-arr150,td=td,pp=d['pp']*1000,v850=-np.where(arr[I850],v[I850],np.nan))
    return {k:x.astype('f4') for k,x in o.items()}
if __name__=='__main__':
    import os;os.makedirs('c',exist_ok=True);fs=[f for f in sorted(glob.glob('e/*.npz')) if not os.path.exists('c/'+f[2:])]
    with ProcessPoolExecutor(4) as ex:list(ex.map(uno,fs))
    print(len(fs))
