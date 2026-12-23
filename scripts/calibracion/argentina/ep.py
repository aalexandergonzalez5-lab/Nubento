import csv,re,io,sys,json,requests,datetime as D,collections
from concurrent.futures import ProcessPoolExecutor
B='https://noaa-global-hourly-pds.s3.amazonaws.com/'
TS=re.compile(r'(?<!VC)(?<![A-Z])[-+]?TS(RA|GR|GS|RAGR|GRRA|RAGS|DZ)?(?=\s)');GR=re.compile(r'(?<![A-Z])[-+]?(TS|SH)(RA)?GR(RA)?(?=\s)')
def lee(k):
    for n in range(3):
        try:t=requests.get(B+k,timeout=60).text;break
        except Exception:t=''
    O={}
    for r in csv.DictReader(io.StringIO(t)):
        rem=r.get('REM') or '';met=re.search(r'(METAR|SPECI).*',rem);ts=gr=False;src=''
        if met:
            m=re.split(r'\b(TEMPO|BECMG|NOSIG|RMK|FM\d|PROB)',met.group(0))[0]+' ';ts=bool(TS.search(m));gr=bool(GR.search(m));src='M' if gr else ''
        for f in('MW1','MW2','MW3','AW1','AW2'):
            c=(r.get(f)or'').split(',')[0]
            if f[0]=='M':
                if c in('95','97','96','99'):ts=True
                if c in('96','99','89','90'):gr=True;src+='S'+c
        if ts or gr:
            q=D.datetime.fromisoformat(r['DATE']).timestamp()/60;g=lambda s:None if s.startswith('+9999') or s.startswith('9999') else int(s.split(',')[0])/10
            O.setdefault(q,[False,'',None,None]);o=O[q];o[0]|=gr;o[1]+=src;o[2]=g(r.get('TMP')or'+9999');o[3]=g(r.get('DEW')or'+9999');meta=(float(r['LATITUDE'] or 0),float(r['LONGITUDE'] or 0),float(r['ELEVATION'] or 0),r['NAME'])
    E=[]
    for q in sorted(O):
        if E and q-E[-1]['fin']<=180:e=E[-1]
        else:e=dict(st=k[5:10],t=q,fin=q,n=0,gr=[],src='',lat=meta[0],lon=meta[1],alt=meta[2],nom=meta[3]);E.append(e)
        e['fin']=q;e['n']+=1
        if O[q][0]:e['gr'].append(q);e['src']+=O[q][1]
    return E
if __name__=='__main__':
    K=[]
    for y in range(2018,2023):K+=re.findall('<Key>([^<]*)</Key>',requests.get(B+f'?list-type=2&prefix={y}/87',timeout=40).text)
    with ProcessPoolExecutor(14) as x:E=[e for r in x.map(lee,K,chunksize=2) for e in r]
    json.dump(E,open('ep.json','w'));g=[e for e in E if e['gr']];print(len(K),'episodios',len(E),'granizo',len(g))
    print(collections.Counter(re.sub(r'(..)\1+',r'\1',e['src'])[:9] for e in g).most_common(12));print(collections.Counter(e['nom'][:18] for e in g).most_common(40));print(collections.Counter(D.datetime.fromtimestamp(e['t']*60).month for e in g))
