"""
Tormenta de ejemplo de las imágenes de referencia del radar (src/radar/escena/*.webp). Es INVENTADA: una supercelda
dibujada con números sobre el AMBA, no una tormenta real ni una captura de otro programa.

Se arma como la vería un radar ubicado en Ezeiza: cada valor se calcula por celda del haz (0,5° × 300 m) y después se
pasa a píxeles. Es del hemisferio sur: el gancho queda al noroeste y el giro es horario.

Salida: 4 imágenes sin pérdida; cada canal (R, G, B) es un campo de 0 a 255 (0 = sin dato). Los rangos están en
src/radar/escena.ts. Uso: python3 scripts/escena-radar.py src/radar/escena   (necesita numpy y Pillow)
"""
import sys
import numpy as np
from PIL import Image

W, H, KM = 798, 498, 0.1756  # km por píxel (zoom 6,93)
RADAR = ((-58.5358 + 58.46) * 91.53, (-34.8222 + 34.65) * 111.2)  # km desde el centro de la imagen
MESO = (-47.0, 20.0)  # centro del giro
ESC = 0.84


def ruido(x, y, semilla):
    """Ruido de valor suave, de 0 a 1."""
    t = np.random.default_rng(semilla).random((256, 256))
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - i, y - j
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    g = lambda a, b: t[(j + b) % 256, (i + a) % 256]
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy


def fbm(x, y, esc, semilla, octavas=4):
    v, a, s = 0, 0.5, 0
    for k in range(octavas):
        v = v + a * ruido(x / esc * 2**k + 9 * k, y / esc * 2**k + 5 * k, semilla + k)
        s += a
        a *= 0.55
    return v / s


def suave(p, n=8):
    """Curva cerrada que pasa por los puntos (Catmull-Rom)."""
    p = np.array(p, float)
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = []
    for i in range(len(p)):
        a, b, c, d = p[i - 1], p[i], p[(i + 1) % len(p)], p[(i + 2) % len(p)]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return np.concatenate(out)


def dist(x, y, p, cerrada=True):
    """Distancia con signo a un polígono (positiva adentro), o a una línea si no es cerrada."""
    q = np.roll(p, -1, 0) if cerrada else p[1:]
    d, dentro = np.full(x.shape, 1e9), np.zeros(x.shape, bool)
    for (ax, ay), (bx, by) in zip(p if cerrada else p[:-1], q):
        ex, ey = bx - ax, by - ay
        t = np.clip(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey + 1e-9), 0, 1)
        d = np.minimum(d, np.hypot(x - ax - t * ex, y - ay - t * ey))
        if cerrada and ay != by:
            dentro ^= ((ay > y) != (by > y)) & (x < ex * (y - ay) / ey + ax)
    return np.where(dentro, d, -d) if cerrada else d


# Contornos de reflectividad (km desde el giro; x al este, y al norte). Van del borde débil al núcleo de granizo.
NIVEL = [
    (6, [(-13, -4), (0, -1.2), (14, 4), (30, 13), (50, 17), (72, 11), (90, -6), (96, -30), (84, -54), (56, -65), (24, -66), (0, -58), (-10, -44), (-15, -24)]),
    (20, [(-10.5, -5.5), (0, -2.4), (14, 0.5), (30, 6), (48, 8.5), (66, 2), (80, -13), (82, -34), (66, -50), (40, -56), (14, -55), (-3, -45), (-9, -24)]),
    (33, [(-8.6, -6.4), (0, -3.6), (13, -2.6), (30, -0.5), (46, 1), (60, -7), (68, -20), (64, -35), (48, -43), (28, -48), (10, -48), (0, -39), (-6, -22)]),
    (44, [(-7.4, -7), (0, -4.6), (11, -4.6), (26, -4), (41, -4), (52, -12), (55, -23), (45, -34), (30, -41), (14, -43), (4, -36), (-4, -21)]),
    (53, [(-6.2, -7.6), (0, -5.6), (10, -6.4), (22, -7), (34, -8), (42, -14), (41, -23), (31, -30), (19, -37), (10, -37), (4, -29), (-2, -18)]),
    (63, [(-4, -9), (3, -7.4), (10, -9), (14, -13), (12, -17.5), (6, -18.5), (0, -14.5)]),
]


# Las distancias a cada contorno se calculan una vez en una grilla de 0,4 km y después se leen de ahí (mucho más rápido).
PASO, X0, Y0 = 0.4, -70.0, -110.0
_gx, _gy = np.meshgrid(X0 + PASO * np.arange(560), Y0 + PASO * np.arange(420))
SDF = [dist(_gx, _gy, suave(p, 5)).astype(np.float32) for _, p in NIVEL]


def leer(f, x, y):
    fx, fy = np.clip((x - X0) / PASO, 0, 558), np.clip((y - Y0) / PASO, 0, 418)
    i, j = fx.astype(int), fy.astype(int)
    tx, ty = fx - i, fy - j
    return (f[j, i] * (1 - tx) + f[j, i + 1] * tx) * (1 - ty) + (f[j + 1, i] * (1 - tx) + f[j + 1, i + 1] * tx) * ty


def zeta(x, y, colmax=False):
    """Reflectividad (dBZ) en km. `colmax`: el máximo de toda la columna (la muesca queda tapada por el eco de altura)."""
    dx, dy = (x - MESO[0]) / ESC, (y - MESO[1]) / ESC
    # Bordes deshilachados: se corre el dibujo con ruido, más donde el eco es débil.
    lejos = np.clip(np.hypot(dx - 8, dy + 12) / 45, 0.12, 1.3)
    u = dx + (fbm(dx, dy, 9, 1) - 0.5) * 15 * lejos
    v = dy + (fbm(dx, dy, 9, 7) - 0.5) * 13 * lejos
    d = [leer(f, u, v - (1.8 if colmax else 0)) for f in SDF]
    z = np.where(d[0] > 0, 0.0, -20.0)
    for k, (niv, _) in enumerate(NIVEL):
        arriba = NIVEL[k + 1][0] if k + 1 < len(NIVEL) else 70
        otro = -d[k + 1] if k + 1 < len(NIVEL) else 6 - np.minimum(d[k], 5.9)
        f = np.clip(d[k] / (d[k] + np.maximum(otro, 1e-3)), 0, 1)
        z = np.where(d[k] > 0, niv + (arriba - niv) * f, z)
    # Estrías de lluvia estiradas a favor del viento, de gris a grano fino.
    a = np.radians(-17)
    s, t = dx * np.cos(a) + dy * np.sin(a), -dx * np.sin(a) + dy * np.cos(a)
    z = z + np.where(z > 0, (fbm(s / 3.2, t, 2.6, 21) - 0.5) * 17 + (fbm(s, t, 14, 33) - 0.5) * 9, 0)
    # Gancho: sale de la parte de atrás, sube y se enrosca alrededor del giro.
    if not colmax:
        g = suave_abierta([(-3, -11), (-6.6, -7.4), (-7.6, -2.8), (-6.3, 1.8), (-2.8, 4.6), (1.4, 4.7), (4.2, 2.4), (3.6, -0.2), (1.6, -0.6)])
        w = dist(dx + (fbm(dx, dy, 3, 41) - 0.5) * 1.6, dy + (fbm(dx, dy, 3, 47) - 0.5) * 1.6, g, False)
        z = np.maximum(z, 57 - 13 * (w / 1.15) ** 1.5 + (fbm(dx, dy, 1.3, 51) - 0.5) * 9)
        z = np.maximum(z, 66 - 9 * (np.hypot(dx - 2.4, dy - 0.4) / 1.25) ** 2)
    else:
        z = np.maximum(z + np.where(z > 10, 2, 0), 54 - 0.30 * (np.hypot(dx + 0.5, dy) ** 1.9) + (fbm(dx, dy, 2, 51) - 0.5) * 8)
    # Celdas sueltas de la línea de flanco (atrás) y un par de chaparrones.
    for cx, cy, m, r in [(-14, 4, 45, 2.9), (-17.5, 9.5, 36, 2.6), (-14.5, 15, 28, 2.6), (75, 26, 31, 3.6), (81, 21, 24, 3), (-14, -46, 34, 3.4), (22, 24, 21, 3.4)]:
        w = np.hypot((dx - cx) * 0.62 + (fbm(dx, dy, 4, 61) - 0.5) * 4, dy - cy + (fbm(dx, dy, 4, 67) - 0.5) * 4)
        z = np.maximum(z, m - 11 * (w / r) ** 1.7)
    return z


def suave_abierta(p, n=8):
    p = [p[0], *p, p[-1]]
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    P = np.array(p, float)
    return np.concatenate([0.5 * (2 * P[i] + (P[i + 1] - P[i - 1]) * t + (2 * P[i - 1] - 5 * P[i] + 4 * P[i + 1] - P[i + 2]) * t**2 + (3 * P[i] - P[i - 1] - 3 * P[i + 1] + P[i + 2]) * t**3) for i in range(1, len(P) - 2)])


# ---------- grilla polar del radar ----------
AZ, GATE = np.radians(0.5), 0.3
az = np.arange(0, 2 * np.pi, AZ)
rg = (np.arange(400) + 0.5) * GATE
A, R = np.meshgrid(az, rg, indexing='ij')
X, Y = RADAR[0] + R * np.sin(A), RADAR[1] + R * np.cos(A)
grano = lambda s: np.random.default_rng(s).normal(size=X.shape)

z = zeta(X, Y) + grano(1) * 1.1
zm = zeta(X, Y, True) + grano(2) * 0.9
zm = np.maximum(zm, z)
cono = R < 1.6
z[cono] = -20

dx, dy = (X - MESO[0]) / ESC, (Y - MESO[1]) / ESC

# ZDR (dB): gotas grandes en el arco del flanco que mira a la entrada de aire, casi 0 en el granizo.
arco = np.exp(-(((dy + 4.6 - 0.02 * dx) / 1.9) ** 2)) * np.clip((dx + 2) / 6, 0, 1) * np.clip((40 - dx) / 14, 0, 1)
zdr = np.interp(z, [5, 20, 35, 48, 55, 62], [0.3, 0.5, 1.4, 2.5, 1.6, 0.1]) + 2.6 * arco + (fbm(X, Y, 4, 71) - 0.5) * 1.8 + grano(3) * 0.22
restos = np.hypot(dx - 2.4, dy - 0.4) < 1.5
zdr = np.where(restos, grano(4) * 0.8, zdr)

# Velocidad (m/s, + se aleja): viento de fondo del oeste-noroeste, el giro horario y el aire que baja atrás del gancho.
ux, uy = np.sin(A), np.cos(A)
vel = 7 + 0.12 * R
wx, wy = vel * 0.93, -vel * 0.34
d = np.hypot(dx, dy) + 1e-6
vt = np.where(d < 2.3, 29 * d / 2.3, 29 * (2.3 / d) ** 1.15)
wx, wy = wx + vt * dy / d, wy - vt * dx / d
baja = np.exp(-(((dx - 7) / 6) ** 2) - ((dy + 14) / 6) ** 2)
wx, wy = wx + baja * (dx - 7) * 1.5, wy + baja * (dy + 14) * 1.5
v = wx * ux + wy * uy + (fbm(X, Y, 5, 81) - 0.5) * 5 + grano(5) * 0.7
srv = v - (14 * ux * 0.95 - 14 * uy * 0.31)
# Cerca del radar el aire claro (insectos, polvo) también da velocidad, con agujeros.
claro = (z < 5) & (R < 34) & (np.random.default_rng(9).random(X.shape) < np.clip(1.15 - R / 34, 0, 0.92)) & (R > 1.6)

# Rotación y divergencia (10⁻³ s⁻¹) en la escala calibrada con MRMS (ROT_RANGE).
sucio = fbm(X, Y, 3.2, 91)
g2 = lambda cx, cy, sx, sy: np.exp(-(((dx - cx) / sx) ** 2) - ((dy - cy) / sy) ** 2)
azs = 12.5 * g2(0.4, 0.3, 2.5, 2.3) + 5.5 * g2(-5, -5, 2.0, 4.6) + 4 * g2(9, -5.4, 7, 1.3) + np.maximum(0, sucio - 0.62) * 24
div = 11 * g2(7, -14, 4.2, 3.6) + 5.4 * g2(24, -20, 5, 3.4) + 4.6 * g2(-6.5, -9, 1.8, 4.5) + np.maximum(0, fbm(X, Y, 3.4, 97) - 0.62) * 24

# Lluvia acumulada en 1 h: la tormenta pasando por encima desde el oeste-noroeste (~50 km/h).
acc = np.zeros_like(z)
for k in range(24):
    zk = np.minimum(zeta(X + k * 2.05, Y - k * 0.67), 53)
    acc += np.where(zk > 5, (10 ** (zk / 10) / 300) ** (1 / 1.4), 0) * 2.5 / 60

# ---------- a píxeles ----------
px, py = np.meshgrid((np.arange(W) + 0.5 - W / 2) * KM, (H / 2 - np.arange(H) - 0.5) * KM)
ex, ey = px - RADAR[0], py - RADAR[1]
r, a = np.hypot(ex, ey), np.arctan2(ex, ey) % (2 * np.pi)


def plano(f):
    """Interpola entre celdas del haz (como el suavizado del visor)."""
    fa, fr = a / AZ - 0.0, r / GATE - 0.5
    i, j = np.floor(fa).astype(int), np.clip(np.floor(fr).astype(int), 0, 398)
    ta, tr = fa - i, np.clip(fr - j, 0, 1)
    n = len(az)
    return (f[i % n, j] * (1 - ta) + f[(i + 1) % n, j] * ta) * (1 - tr) + (f[i % n, j + 1] * (1 - ta) + f[(i + 1) % n, j + 1] * ta) * tr


def byte(f, lo, hi, hay):
    return np.where(hay, np.clip(np.round((f - lo) / (hi - lo) * 254) + 1, 1, 255), 0).astype(np.uint8)


Z, ZM = plano(z), plano(zm)
hay = Z > 6
aire = plano(claro.astype(float)) > 0.5
out = {
    'a': (byte(np.round(Z), 0, 75, hay), byte(np.round(ZM), 0, 75, ZM > 6), byte(np.round(plano(zdr) * 10) / 10, -2, 6, hay)),
    'b': (byte(np.round(plano(v)), -32, 32, hay | aire), byte(np.round(plano(srv)), -32, 32, hay | aire), byte(np.round(plano(acc)), 0, 120, plano(acc) > 0.6)),
    'c': (byte(np.round(plano(azs) * 5) / 5, 0, 15, (Z > 15) & (plano(azs) > 2)), byte(np.round(plano(div) * 5) / 5, 0, 15, (Z > 15) & (plano(div) > 2)), np.zeros_like(hay, np.uint8)),
}

# ---------- satélite (GOES: píxeles de ~2 km; se guarda interpolado) ----------
qx, qy = (px - MESO[0]) / ESC, (py - MESO[1]) / ESC
jx, jy = qx + (fbm(px, py, 16, 101) - 0.5) * 20, qy + (fbm(px, py, 16, 107) - 0.5) * 20
yunque = dist(jx, jy, suave([(-20, -8), (-9, 9), (14, 22), (50, 27), (88, 18), (108, -6), (106, -46), (78, -68), (38, -72), (2, -58), (-17, -34)]))
sube = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
borde = sube((yunque + 3) / 26) ** 0.6
cupula = np.exp(-(np.hypot(qx - 5, qy + 11) / 4.4) ** 2)
temp = 21 - borde * 74 - 9 * np.exp(-(np.hypot(qx - 10, qy + 13) / 24) ** 2) - 13 * cupula
temp += 7 * np.exp(-(((np.hypot(qx - 16, qy + 16) - 10) / 4) ** 2)) * sube((qx - 10) / 14) + (fbm(px, py, 9, 111) - 0.5) * 7 * borde
sueltas = np.clip((fbm(px, py, 7, 121) - 0.55) * 4.5, 0, 1) * sube((-yunque - 3) / 10) * sube((26 - qx) / 30)
temp = temp - 22 * sueltas
# Foto: brillo con relieve (sol del oeste, a la tarde); la cúpula que sobresale y sus ondas son lo más rugoso.
ondas = np.sin(np.hypot(qx - 5, qy + 11) * 1.25) * np.exp(-np.hypot(qx - 5, qy + 11) / 13)
fib = fbm(px * 0.95 - py * 0.3, py * 3.2 + px, 13, 131)
alto = 26 * borde + 15 * cupula + 2.6 * ondas + 3 * fib * borde + 7 * sueltas + 2.2 * fbm(px, py, 2.4, 137) * np.exp(-np.hypot(qx - 6, qy + 12) / 20)
gy, gx = np.gradient(alto)
foto = np.clip(0.70 + 0.12 * borde + gx * 0.75 + gy * 0.2, 0.25, 0.98)
opaca = np.clip(sube((yunque + 3) / 9) + sueltas * 1.1, 0, 1)
vapor = np.where(yunque > -30, -26 - 40 * np.clip((yunque + 30) / 40, 0, 1), -26) + 13 * (fbm(px * 0.7 + py * 0.5, py - px * 0.2, 30, 141) - 0.5) + 6 * np.clip((-qx - 6) / 24, 0, 1)
out['d'] = (byte(np.round(temp), -90, 30, np.ones_like(hay)), byte(np.round(foto * 60) / 60, 0, 1, opaca > 0.03), byte(np.round(opaca * 40) / 40, 0, 1, opaca > 0.03))
out['c'] = (out['c'][0], out['c'][1], byte(np.round(vapor), -90, 10, np.ones_like(hay)))

for k, c in out.items():
    Image.fromarray(np.stack(c, -1), 'RGB').save(f'{sys.argv[1]}/campos-{k}.webp', lossless=True, quality=100, method=6)
