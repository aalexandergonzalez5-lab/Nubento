import json,random,re,datetime as D
random.seed(7);E=json.load(open('ep.json'));f=lambda e:-42<e['lat']<-21 and e['alt']<1600
g=[e for e in E if e['gr'] and f(e)];st={e['st'] for e in g};c=random.sample([e for e in E if not e['gr'] and f(e) and e['st'] in st],480);h0=D.datetime(1959,1,1)
X=[]
for e in g+c:
    # hora del informe con granizo; en las otras, una hora cualquiera del episodio
    t=e['gr'][0] if e['gr'] else e['t']+random.random()*(e['fin']-e['t']);T=D.datetime(1970,1,1)+D.timedelta(minutes=t)
    X.append(dict(i=len(X),t=T.isoformat(),lat=e['lat'],lon=e['lon'],st=e['st'],nom=e['nom'],gr=int(bool(e['gr'])),src=e['src'],c=(T-h0).days//2))
json.dump(X,open('sel.json','w'));print(len(X),len({x['c'] for x in X}))
