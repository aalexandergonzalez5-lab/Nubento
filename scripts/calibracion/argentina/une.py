import json,glob,math,numpy as np
X={e['i']:e for e in json.load(open('sel.json'))};O={}
for f in glob.glob('o*.json'):
    for p in json.load(open(f)):O.setdefault(p['sc'],[]).append(p)
import os
hechos=[i for i in X if os.path.exists(f'b/{i}.json') and os.path.exists(f'k/{i}.bin')]
RAN=dict(sobre=(-4.6,.9,-1.5),rayos=(.1,3.63,1.45),lapso=(5.04,8.29,6.07),ship=(0,.91,.37))
W=dict(k=-8.66,sobre=.294,rayos=.943,ship=1.099,lapso=.72)
F=[]
for i in hechos:
    e=X[i];c=[]
    for p in O.get(i,[]):
        q=p['p'];d=math.hypot((q['lon']-e['lon'])*111.3*math.cos(math.radians(e['lat'])),(q['lat']-e['lat'])*111.3);c.append((d,p))
    c=[x for x in c if x[0]<=45]
    if not c:F.append(dict(i=i,gr=e['gr'],hay=0));continue
    d,p=max(c,key=lambda x:x[1]['p']['perMin']);q=p['p'];s=q['pel'].get('sobre');o=q['ot']
    F.append(dict(i=i,gr=e['gr'],hay=1,dist=d,st=e['st'],mes=e['t'][:7],lat=e['lat'],lon=e['lon'],sobre=s if s is not None else(0 if o else None),rayos=math.log1p(q['perMin']/(4 if q['big'] else 1)),big=q['big'],ship=math.sqrt(max(0,p['d'].get('ship') or 0)),lapso=p['d'].get('lr75'),fzl=p['d'].get('fzl'),corte=p['d']['shear'],cape=p['d']['cape'],pwat=p['d']['pwat'],ot=int(bool(o)),dK=o['maxDiffK'] if o else 0,uv=int(bool(q['uv'])),frio=-q['minC'],alt=q['pel'].get('altura'),trop=p['n']['trop'],t2=p['d'].get('t2'),enf=-(q['cool'] or {}).get('dC',0) if q['cool'] else 0,c=q['pel']['granizo']['c'],nube=p['nube']))
json.dump(F,open('f.json','w'));g=[f for f in F if f['gr']];n=[f for f in F if not f['gr']]
print(len(F),'granizo',len(g),'con tormenta cerca',sum(f['hay'] for f in g),'| otras',len(n),sum(f['hay'] for f in n))
