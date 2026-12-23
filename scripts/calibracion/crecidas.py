"""Arma server/providers/rios/crecidas.json: la altura mas alta de cada 3 dias desde el 1 de julio, en las crecidas de 1982-83, 1997-98 y 2015-16.
Uso: python3 crecidas.py CARPETA, con los archivos {id}_{anio}.json bajados de la API del INA (obs/puntual/observaciones, de julio a septiembre siguiente).
En 1997 las series de Paso de los Libres (72) y Concordia (79) traen un tramo identico: no se usan."""
import datetime as D, json, sys
S = sys.argv[1].rstrip('/') + '/'
out = {}
for i in (19, 29, 30, 34, 72, 79):
    L = []
    for y in (1982, 1997, 2015):
        if y == 1997 and i in (72, 79): continue
        d = {}
        for q in json.load(open(S + f'{i}_{y}.json')):
            if q['valor'] is None: continue
            k = ((D.datetime.fromisoformat(q['timestart'].replace('Z', '+00:00')) - D.timedelta(hours=3)).date() - D.date(y, 7, 1)).days
            if 0 <= k < 456: d[k] = max(d.get(k, -9), q['valor'])
        m = max(d, key=lambda k: d[k]); x = []
        for g in range(152):
            v = [d[k] for k in (g * 3, g * 3 + 1, g * 3 + 2) if k in d]; x.append(round(max(v), 2) if v else None)
        L.append(dict(n=f'{y}-{(y + 1) % 100:02d}', max=round(d[m], 2), dia=(D.date(y, 7, 1) + D.timedelta(m)).isoformat(), x=x))
    out[f'ina-{i}'] = L
print('{\n' + ',\n'.join(f'"{k}": ' + json.dumps(v, separators=(',', ':')) for k, v in out.items()) + '\n}')
