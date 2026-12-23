"""Índice de supercelda contra la regla anterior: los 76 casos y las tormentas de las horas de control (docs/superceldas.md)."""
import numpy as np
from ana import C, L, M, Z, ctl, lat, lon, mf

n = lambda d, k, m: np.minimum(m, np.maximum(0, d[k]))
nuevo = lambda d: n(d, 'mu', 4000) / 1000 * n(d, 'h3', 1e9) / 100 * n(d, 's6', 30) / 20 * (d['s6'] >= 10)
viejo = lambda d: np.where((d['mu'] >= 1000) & (d['s6'] >= 20), 1.0, 0.0)
casos = [(L(c[1].replace(minute=0)), abs(lat - c[2]).argmin(), abs(lon - c[3]).argmin()) for c in C]
control = [L(t) for t in ctl]


def ev(f):
    a = np.array([np.nan_to_num(f(d))[i, j] for d, i, j in casos])
    b = np.concatenate([np.nan_to_num(f(d))[(mf(d['pp'], 7) >= .5) & (mf(d['mu'], 7) >= 100) & M & (lat[:, None] <= -24) & (Z < 1000)] for d in control])
    return a, b


a0, b0 = ev(viejo)
a, b = ev(nuevo)
print('anterior: marca', (b0 > 0).mean().round(4), 'reconoce', (a0 > 0).mean().round(2))
for u in (2.3, 6, 12, 20):
    print('nuevo desde', u, 'marca', (b >= u).mean().round(4), 'reconoce', (a >= u).mean().round(2))
g = np.random.default_rng(0)
o = [((a[i] >= 2.3).mean() - (a0[i] > 0).mean()) for i in g.integers(0, len(a), (4000, len(a)))]
print('diferencia, intervalo del 95 %', np.percentile(o, [2.5, 97.5]).round(3))
