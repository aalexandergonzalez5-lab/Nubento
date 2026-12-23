import json,numpy as np
for o in('n0','n5','n6'):
    R=json.load(open(o+".json"));
    if o=="n0":
        import aj;U=json.load(open("u.json"));d=set(id(x) for x in aj.propias(U));R=[r for r,u in zip(R,U) if id(u) in d]
    n=len(R);print("==",o,n)
    for k in('granizo','supercelda','intensa'):
        c=np.array([r['p'][k]['c'] for r in R]);old=np.array([r['o'][k]['c'] for r in R]);t=''
        if o=='n0':
            h=np.array([{'granizo':r['mesh']>=25,'supercelda':r['rg']>=10 and r['mesh']>=20,'intensa':r['qpe']>=50}[k] for r in R])
            t=('nuevo',[round(h[c==i].mean()*100) for i in range(4)],'antes',[round(h[old==i].mean()*100) for i in range(4)],'casos en media+: antes %.0f%% ahora %.0f%%'%((h&(old>=2)).sum()/h.sum()*100,(h&(c>=2)).sum()/h.sum()*100))
        print(k,'%',(np.bincount(c,minlength=4)*100/n).round(1),'antes',(np.bincount(old,minlength=4)*100/n).round(1),*t)
    print('clase',(np.bincount([r['c'] for r in R],minlength=4)*100/n).round(1),'antes',(np.bincount([r['c0'] for r in R],minlength=4)*100/n).round(1),'grado granizo',np.bincount([r['g']['granizo'] for r in R],minlength=7)*100//n,'super',np.bincount([r['g']['supercelda'] for r in R],minlength=7)*100//n)
    cm=np.array([r['p']['cm'] for r in R]);g=np.array([r['p']['granizo']['c'] for r in R]);print('cm',np.percentile(cm,[10,50,90,99]),'con media+',np.percentile(cm[g>=2],[10,50,90]),'tam',np.bincount([r['p']['granizo']['tam'] for r in R]))
    if o=='n0':m=np.array([r['mesh']/10 for r in R]);d=np.array([r['p']['cmDe'] for r in R]);print('bajo cm %.2f bajo cmDe %.2f; con media+: %.2f %.2f'%((m<=cm).mean(),(m<=d).mean(),(m<=cm)[g>=2].mean(),(m<=d)[g>=2].mean()))
    f=[r for r in R if -61.9<r['lon']<-60 and -32.3<r['lat']<-30.8]
    if o!='n0':print('Santa Fe',[(r['p']['granizo']['c'],r['p']['cm'],r['p']['supercelda']['c'],r['p']['intensa']['c'],r['c']) for r in f][-14:])
R=json.load(open('n0.json'));m=np.array([r['mesh'] for r in R])
for t in(1,2,3):
    g=np.array([r['p']['granizo']['tam']==t for r in R]);print('tam',t,g.sum(),'>=20mm %.0f >=50mm %.1f'%((m[g]>=20).mean()*100,(m[g]>=50).mean()*100),'mediana',np.median(m[g]))
for o in('n5','n6'):R=json.load(open(o+'.json'));print(o,np.bincount([r['p']['granizo']['tam'] for r in R])*100//len(R),[(r['p']['granizo']['tam'],r['p']['cmDe'],r['p']['cm']) for r in R if r['p']['granizo']['c']==3][:12])
