import json,glob,numpy as np
R=[x for g in glob.glob('/tmp/claude-0/s/024347663969/scratchpad/et5-*.json') for x in json.load(open(g)) if x['v'] and x['v'][0]>0 and x['v'][1]]
o=np.array([np.nan if x['ob'] is None else x['ob'] for x in R]);e=np.array([x['v'][0] for x in R]);y=o<=e*1.35+20
for a,b in((1,15),(15,30),(30,45),(45,61),(61,91)):
    q=y&(e>=a)&(e<b);d=o[q]-e[q];print(a,b,q.sum(),'mediana dif',np.median(d),end=' ')
    for w in(15,20,30):
        best=max(((np.mean((d>=s)&(d<=s+w)),s) for s in range(-40,20)));print(f'ancho {w}: {best[0]*100:.0f}% desde {best[1]}',end=' | ')
    print('centrada 20: %.0f%%  a 15 min de la hora: %.0f%%'%(np.mean(abs(d)<=10)*100,np.mean(abs(d)<=15)*100))
c=e+np.where(e<15,8,np.where(e>45,-4,0));w=np.where(e<=30,15,20);a=np.maximum(0,np.round((c-w/2)/5)*5)
for lo,hi in((11,31),(31,61),(11,61)):
    q=y&(e>=lo)&(e<hi);print(lo,hi,'en el rato %.0f%%'%(np.mean((o[q]>=a[q])&(o[q]<=a[q]+w[q]))*100),'a 10 min o menos del rato %.0f%%'%(np.mean((o[q]>=a[q]-10)&(o[q]<=a[q]+w[q]+10))*100))
q=y&(e<=10);print('<=10 en 20 min',np.mean(o[q]<=20))
q=y&(e>60);print('>60: entre 45 y 105',np.mean((o[q]>=45)&(o[q]<=105)))
