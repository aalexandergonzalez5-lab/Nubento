import baja,json,collections,datetime
C=baja.casos();P=json.load(open('cor.json'))
def ch(r,n=2):
    r=r[:-1]
    for _ in range(n):
        o=[]
        for i in range(len(r)):
            a,b=r[i],r[(i+1)%len(r)];o+=[[a[0]*.75+b[0]*.25,a[1]*.75+b[1]*.25],[a[0]*.25+b[0]*.75,a[1]*.25+b[1]*.75]]
        r=o
    return [[round(x,2),round(y,2)] for x,y in r+[r[0]]]
fix={'Sanchez (Buenos Aires)':'Sánchez','CANGUÇU (Rio Grande do Sul)':'Canguçu','SAO GABRIEL (Río Grande do Sul)':'São Gabriel','VILLA RUMIPAL (Calamuchita)':'Villa Rumipal','CAFFERATA (General López)':'Cafferata','CHASCOMÚS (Buenos Aires)':'Chascomús','Ls Cumbre (Cordoba)':'La Cumbre','Cordoba':'Córdoba','Estacion Lopez (Benito Juarez)':'Estación López','Santa Rosa (San Pedro, Misiones)':'San Pedro','Paraje Boqueron (Mercedes)':'Paraje Boquerón','Tilisarao (San Luis)':'Tilisarao','San Miguel de Tucuman':'San Miguel de Tucumán','Lanus (Buenos Aires)':'Lanús','Rio Tala (San Pedro)':'Río Tala','Loberia (Necochea)':'Lobería','Venticinco de Mayo (Florida)':'25 de Mayo','Villa Ortuzar (Buenos Aires)':'Villa Ortúzar','General Rodriguez (Buenos Aires)':'General Rodríguez','Classon (Iriondo)':'Clason','Chapicuy (Paysandu)':'Chapicuy','Juanico (Canelones)':'Juanicó','Cordoba (Cordoba)':'Córdoba','Machacai (Chaco)':'Machagai','Armstrong y Salto Grande (Belgrano)':'Armstrong y Salto Grande','Rojas-Pergamino':'Rojas y Pergamino'}
pais={'Argentina':'Argentina','Uruguay':'Uruguay','Brasil':'Brasil','Paraguay':'Paraguay'}
T=[]
for c in C:
    t=c[1]-datetime.timedelta(hours=3)
    n=fix.get(c[4],c[4].split(' (')[0]);f=str(c[6]);T.append([t.strftime('%Y-%m-%d'),t.hour,round(c[3],2),round(c[2],2),n,c[5],int(f[1]) if f[:1]=='F' else -1])
T.sort()
o='''/**
 * Corredor de tornados de Sudamérica y tornados registrados. Archivo hecho con `scripts/tornados/`: no se edita a mano.
 * Tornados: Veloso-Aguila (2024), «Tornado Reports in Southeast South America», https://doi.org/10.5281/zenodo.10476311, CC BY 4.0
 * (nombres de lugar corregidos). Corredor: mitad esos reportes, mitad cuántos días el ambiente fue favorable con tormenta en el
 * reanálisis ERA5 (Copernicus) de 1991 a 2020. Ver docs/tornados.md.
 */
/** Fecha y hora argentina, lon, lat, lugar, país y escala Fujita (−1: no se sabe). */
export type Tornado = [string, number, number, number, string, string, number];
export const TORNADOS: Tornado[] = [
'''+''.join('  '+json.dumps(t,ensure_ascii=False).replace("'","’").replace('"',"'")+',\n' for t in T)+'''];
/** La zona del corredor y su parte principal: anillos de [lon, lat]. */
export const CORREDOR: [number, number][] = '''+json.dumps(ch(P['a'][0]))+''';
export const CORREDOR_NUCLEO: [number, number][] = '''+json.dumps(ch(P['b'][0]))+''';
'''
open('../../src/inicio/tornados-datos.ts','w').write(o)
