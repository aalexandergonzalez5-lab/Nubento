import json,random
random.seed(5);E=[e for e in json.load(open('ep.json')) if e[9]]
co={}
import csv
for e in {x[0] for x in E}:
    for y in range(2018,2023):
        try:r=next(csv.DictReader(open(f'../isd/{e}_{y}.csv',encoding='latin1')));co[e]=(float(r['LATITUDE']),float(r['LONGITUDE']),float(r['ELEVATION']));break
        except Exception:pass
a=[e for e in E if e[3]>=70];b=random.sample([e for e in E if e[3]<70],260)
X=[dict(i=i,st=e[0],v=e[3],t=e[8],T=e[9][0],Td=e[9][1],baj=e[6],lat=co[e[0]][0],lon=co[e[0]][1],alt=co[e[0]][2],w=(1 if e[3]>=70 else (len(E)-len(a))/260)) for i,e in enumerate(a+b)]
print(len(E),len(a),len(X));json.dump(X,open('sel.json','w'))
