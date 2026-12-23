import csv,re,sys,glob,concurrent.futures as f,datetime as D,json
sys.path=[p for p in sys.path if p]
TS=re.compile(r'(?<!VC)(?<![A-Z])[-+]?TS(RA|GR|GS|RAGR|GRRA|DZ)?(?=\s)')
W=re.compile(r'\b(?:\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b')
def lee(p):
    O=[]
    for r in csv.DictReader(open(p,encoding='latin1')):
        rem=r.get('REM') or '';met=re.search(r'(METAR|SPECI).*',rem)
        ts=False;v=g=None
        if met:
            m=re.split(r'\b(TEMPO|BECMG|NOSIG|RMK|FM\d|PROB)',met.group(0))[0];ts=bool(TS.search(m));w=W.search(m)
            if w:v=int(w[1])*1.852;g=int(w[2])*1.852 if w[2] else None
        w=(r.get('WND') or '').split(',')
        if v is None and len(w)>3 and w[3]!='9999' and w[4]in'15':v=int(w[3])*.36
        o=(r.get('OC1') or '').split(',')
        if g is None and o[0] not in('','9999'):g=int(o[0])*.36
        for k in('MW1','MW2'):
            c=(r.get(k)or'').split(',')[0]
            if c in('95','96','97','98','99'):ts=True
        t=(r.get('TMP')or'+9999').split(',')[0];d=(r.get('DEW')or'+9999').split(',')[0]
        t=None if '9999'in t else int(t)/10;d=None if '9999'in d else int(d)/10
        O.append((D.datetime.fromisoformat(r['DATE']).timestamp()/60,ts,v or 0,g or 0,t,d))
    O.sort(key=lambda z:z[0]);E=[];n=len(O);i=0
    idx=[k for k,x in enumerate(O) if x[1]]
    grp=[]
    for k in idx:
        if grp and O[k][0]-O[grp[-1][-1]][0]<=180:grp[-1].append(k)
        else:grp.append([k])
    for q in grp:
        a,b=O[q[0]][0]-65,O[q[-1]][0]+65
        x=[z for z in O[max(0,q[0]-8):q[-1]+8] if a<=z[0]<=b]
        antes=[z for z in O[max(0,q[0]-10):q[0]] if a-120<=z[0]<=O[q[0]][0]-30 and z[4] is not None and z[5] is not None]
        ds=[z[4] for z in x if z[4] is not None]
        pk=max(x,key=lambda z:max(z[2],z[3]));E.append((p[-14:-9] if 0 else p.split('/')[-1][:5],O[q[0]][0],b-a-130,max(max(z[2],z[3]) for z in x),max(z[3] for z in x),antes and max(z[4]-z[5] for z in antes) or None,antes and ds and max(z[4] for z in antes)-min(ds) or None,sum(1 for z in x if z[1]),pk[0],[max(z[4] for z in antes),max(z[5] for z in antes)] if antes else None))
    return E,n
if __name__=='__main__':
    with f.ProcessPoolExecutor(4) as x:R=list(x.map(lee,[f for y in range(2018,2023) for f in glob.glob('../isd/*_%d.csv'%y)]))
    E=[e for r in R for e in r[0]];json.dump(E,open('ep.json','w'))
    import numpy as np
    A=np.array([e[3] for e in E]);print(sum(r[1] for r in R),'informes',len(A),'episodios')
    print('percentiles 10 25 50 75 90 95 99 99.5',np.percentile(A,[10,25,50,75,90,95,99,99.5]).round());print({u:round(float((A>=u).mean()*100),2) for u in(40,50,60,70,80,93,110,121)})
    for n,k,c in(('depresion',5,(0,2,5,8,12,16,40)),('bajon',6,(-5,1,3,5,7,9,12,30))):
        for a,b in zip(c,c[1:]):
            y=np.array([e[3] for e in E if e[k] is not None and a<=e[k]<b]); 
            if len(y)>30:print(n,a,b,len(y),np.percentile(y,[50,75,90,95,99]).round(),'>=60',round((y>=60).mean()*100,1),'>=93',round((y>=93).mean()*100,1))
