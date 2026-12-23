/**
 * Cuentas de un sondeo: altura de cada nivel, parcelas (CAPE, CIN, LCL, LFC, EL), cortante, helicidad, agua precipitable.
 * Fórmulas: Bolton (1980) para el vapor, el LCL y la adiabática húmeda; corrección de temperatura virtual (Doswell y
 * Rasmussen 1994); movimiento de supercelda de Bunkers et al. (2000), con el desvío a la izquierda (hemisferio sur).
 */
import type { Nivel } from './sondeos.ts';

const RD = 287.04, CP = 1005.7, EPS = 0.622, G = 9.80665, K0 = 273.15, KAPPA = RD / CP;
export const es = (tC: number) => 6.112 * Math.exp((17.67 * tC) / (tC + 243.5));
/** Razón de mezcla (kg/kg). */
export const mezcla = (tdC: number, p: number) => (EPS * es(tdC)) / (p - es(tdC));
const virtual = (tC: number, w: number) => ((tC + K0) * (1 + w / EPS)) / (1 + w) - K0;
const rocio = (w: number, p: number) => {
  const l = Math.log((w * p) / (EPS + w) / 6.112);
  return (243.5 * l) / (17.67 - l);
};
/** Presión y temperatura (K) del LCL. */
function lcl(tC: number, tdC: number, p: number) {
  const td = tdC + K0, T = tC + K0, tl = 1 / (1 / (td - 56) + Math.log(T / td) / 800) + 56;
  return { p: Math.min(p, p * (tl / T) ** (1 / KAPPA)), t: Math.min(T, tl) };
}
/** Temperatura potencial equivalente (K): calor y humedad juntos. */
export const thetaE = (tC: number, tdC: number, p: number) => {
  const w = mezcla(tdC, p), L = lcl(tC, tdC, p);
  return (tC + K0) * (1000 / p) ** (0.2854 * (1 - 0.28 * w)) * Math.exp((3376 / L.t - 2.54) * w * (1 + 0.81 * w));
};
/** dT/d(ln p) de la adiabática saturada (K). */
const humeda = (T: number, p: number) => {
  const L = 2.501e6 - 2370 * (T - K0), w = mezcla(T - K0, p);
  return (RD * T + L * w) / (CP + (L * L * w * EPS) / (RD * T * T));
};
/** Sube (o baja) saturado de p0 a p1 (RK4 en ln p). Temperaturas en K. */
export function saturado(T: number, p0: number, p1: number): number {
  const n = Math.max(1, Math.ceil(Math.abs(Math.log(p1 / p0)) / 0.01)), h = Math.log(p1 / p0) / n;
  let x = Math.log(p0);
  for (let i = 0; i < n; i++, x += h) {
    const a = humeda(T, Math.exp(x)), b = humeda(T + (h * a) / 2, Math.exp(x + h / 2)), c = humeda(T + (h * b) / 2, Math.exp(x + h / 2)), d = humeda(T + h * c, Math.exp(x + h));
    T += (h * (a + 2 * b + 2 * c + d)) / 6;
  }
  return T;
}

/** Un punto del perfil ya interpolado. `z`: metros sobre el suelo. */
export interface Punto {
  p: number;
  t: number;
  td: number;
  tv: number;
  z: number;
}
/** Paso del perfil interpolado (hPa). */
const PASO = 5;

/** Perfil parejo cada 5 hPa desde el suelo, interpolado en ln p. Sin al menos 5 niveles completos, vacío. */
export function perfil(ns: Nivel[]): Punto[] {
  const xs = ns.filter((n) => n.t !== null && n.td !== null).sort((a, b) => b.p - a.p) as (Nivel & { t: number; td: number })[];
  if (xs.length < 5) return [];
  const ps = [xs[0].p];
  for (let p = Math.ceil(xs[0].p / PASO) * PASO - PASO; p > xs.at(-1)!.p; p -= PASO) ps.push(p);
  ps.push(xs.at(-1)!.p);
  const out: Punto[] = [];
  let i = 0;
  for (const p of ps) {
    while (i < xs.length - 2 && xs[i + 1].p > p) i++;
    const a = xs[i], b = xs[i + 1], f = Math.log(a.p / p) / Math.log(a.p / b.p);
    const t = a.t + f * (b.t - a.t), td = a.td + f * (b.td - a.td), tv = virtual(t, mezcla(td, p));
    const q = out.at(-1);
    out.push({ p, t, td, tv, z: q ? q.z + ((RD * ((q.tv + tv) / 2 + K0)) / G) * Math.log(q.p / p) : 0 });
  }
  return out;
}
/** Valor a una presión, interpolado en ln p; null fuera del perfil. */
export function enP(ps: Punto[], p: number, k: 't' | 'td' | 'z'): number | null {
  if (!ps.length || p > ps[0].p || p < ps.at(-1)!.p) return null;
  const i = Math.max(1, ps.findIndex((q) => q.p <= p)), a = ps[i - 1], b = ps[i];
  return a[k] + ((b[k] - a[k]) * Math.log(a.p / p)) / Math.log(a.p / b.p);
}

export interface Parcela {
  cape: number;
  cin: number;
  /** Alturas sobre el suelo (m) y presiones (hPa); null si no hay. */
  lcl: number;
  lfc: number | null;
  el: number | null;
  pLcl: number;
  pLfc: number | null;
  pEl: number | null;
  /** Presión de salida, y su recorrido (°C, sin corrección virtual) para dibujarla. */
  p0: number;
  camino: { p: number; t: number; tv: number }[];
}

export function parcela(ps: Punto[], t0: number, td0: number, p0: number): Parcela {
  const L = lcl(t0, td0, p0), w = mezcla(td0, p0), th = (t0 + K0) / p0 ** KAPPA;
  const zDe = (p: number) => enP(ps, p, 'z') ?? 0;
  const camino: { p: number; t: number; tv: number }[] = [];
  let T = L.t, pAnt = L.p;
  const x: { p: number; b: number }[] = [];
  const cual = ps.filter((q) => q.p <= p0);
  for (const q of cual) {
    let t: number, r: number;
    if (q.p >= L.p) {
      t = th * q.p ** KAPPA - K0;
      r = w;
    } else {
      T = saturado(T, pAnt, q.p);
      pAnt = q.p;
      t = T - K0;
      r = mezcla(t, q.p);
    }
    const tv = virtual(t, r);
    camino.push({ p: q.p, t, tv });
    x.push({ p: q.p, b: tv - q.tv });
  }
  // Tramos con flotabilidad positiva por encima del LCL. El LFC es la base del tramo con más energía: si no, una pizca
  // positiva pegada al LCL escondería la tapa que viene después. La CIN suma lo negativo de abajo del LFC.
  let cape = 0, neg = 0, act: { a: number; p0: number; p1: number; neg: number } | null = null;
  const tramos: { a: number; p0: number; p1: number; neg: number }[] = [];
  for (let i = 1; i < x.length; i++) {
    const a = x[i - 1], b = x[i], dl = Math.log(a.p / b.p);
    // Donde cambia de signo se corta el tramo.
    const cruce = a.b * b.b < 0 ? a.p * Math.exp(-dl * (a.b / (a.b - b.b))) : null;
    for (const [pa, ba, pb, bb] of cruce === null ? [[a.p, a.b, b.p, b.b]] : [[a.p, a.b, cruce, 0], [cruce, 0, b.p, b.b]]) {
      const area = RD * ((ba + bb) / 2) * Math.log(pa / pb);
      if (area > 0 && pb < L.p) {
        cape += area;
        if (act) {
          act.a += area;
          act.p1 = pb;
        } else tramos.push((act = { a: area, p0: Math.min(pa, L.p), p1: pb, neg }));
      } else {
        if (area < 0) {
          neg += area;
          act = null;
        }
      }
    }
  }
  const mayor = tramos.length ? tramos.reduce((a, b) => (b.a > a.a ? b : a)) : null;
  const pLfc = mayor?.p0 ?? null, pEl = tramos.at(-1)?.p1 ?? null, cin = mayor?.neg ?? 0;
  return { cape, cin: pLfc === null ? 0 : cin, lcl: zDe(L.p), pLcl: L.p, pLfc, lfc: pLfc === null ? null : zDe(pLfc), pEl, el: pEl === null ? null : zDe(pEl), p0, camino };
}

export interface Cuentas {
  perfil: Punto[];
  /** Parcela de superficie, la mezcla de los 100 hPa más bajos, y la más inestable de los 300 hPa más bajos. null si el globo no pasó los 300 hPa. */
  sup: Parcela | null;
  mez: Parcela | null;
  mas: Parcela | null;
  /** Índice de levantamiento a 500 hPa de la parcela mezclada (°C). */
  li: number | null;
  /** Diferencia de viento entre el suelo y 1 o 6 km (m/s). */
  cort1: number | null;
  cort3: number | null;
  cort6: number | null;
  /** Helicidad relativa 0–3 km (m²/s²) para la supercelda que se desvía a la izquierda; negativa favorece rotación acá. */
  hel3: number | null;
  hel1: number | null;
  /** Viento medio 0–6 km y hacia dónde irían las superceldas de Bunkers (m/s): la que se desvía a la izquierda y a la derecha. */
  media: Rumbo | null;
  izq: Rumbo | null;
  der: Rumbo | null;
  /** Energía de la corriente que baja (J/kg): cuánto puede acelerarse el aire enfriado por la lluvia. */
  dcape: number | null;
  /** Índices clásicos (°C): K, Total de Totales y Showalter. null si la estación está más alta que 850 hPa. */
  k: number | null;
  tt: number | null;
  sho: number | null;
  /** Alturas de −10 y −20 °C (m sobre el suelo). */
  m10: number | null;
  m20: number | null;
  /** Gradiente 700–500 hPa (°C/km), agua precipitable (mm) e isoterma de 0 °C (m sobre el suelo). */
  grad75: number | null;
  /** Temperatura (°C) a la que tendría que llegar el suelo para que las nubes de tormenta arranquen solo por calor. */
  conv: number | null;
  agua: number | null;
  cero: number | null;
}

export interface Rumbo {
  u: number;
  v: number;
}
/** Temperatura de bulbo húmedo (°C): se sube hasta saturar y se vuelve a bajar. */
export function bulbo(tC: number, tdC: number, p: number): number {
  const L = lcl(tC, tdC, p);
  return saturado(L.t, L.p, p) - K0;
}
/** Índice de levantamiento a 500 hPa de una parcela (°C). */
export function levantamiento(ps: Punto[], q: Parcela | null): number | null {
  const a = enP(ps, 500, 't'), i = q ? q.camino.findIndex((c) => c.p <= 500) : -1;
  return a === null || i < 0 || q!.p0 <= 500 ? null : a - q!.camino[i].t;
}
/** Desde el nivel con menos energía entre 700 y 500 hPa, el aire baja saturado hasta el suelo. */
function bajada(ps: Punto[]): number | null {
  const capa = ps.filter((q) => q.p <= 700 && q.p >= 500);
  if (!capa.length || ps[0].p <= 700) return null;
  const m = capa.reduce((a, b) => (thetaE(b.t, b.td, b.p) < thetaE(a.t, a.td, a.p) ? b : a));
  let T = bulbo(m.t, m.td, m.p) + K0, pA = m.p, dA: number | null = null, e = 0;
  for (const q of ps.filter((x) => x.p >= m.p).reverse()) {
    T = saturado(T, pA, q.p);
    const d = q.tv - virtual(T - K0, mezcla(T - K0, q.p));
    if (dA !== null) e += (RD * (d + dA) * Math.log(q.p / pA)) / 2;
    dA = d;
    pA = q.p;
  }
  return Math.max(0, e);
}

/** Viento (u, v en m/s) a cada altura, ordenado; `z` sobre el suelo. */
export function vientos(ns: Nivel[], ps: Punto[]) {
  return ns
    .filter((n) => n.dir !== null && n.v !== null)
    .map((n) => ({ z: enP(ps, n.p, 'z'), u: -n.v! * Math.sin((n.dir! * Math.PI) / 180), v: -n.v! * Math.cos((n.dir! * Math.PI) / 180) }))
    .filter((n): n is { z: number; u: number; v: number } => n.z !== null)
    .sort((a, b) => a.z - b.z);
}
type V = { z: number; u: number; v: number };
export function aZ(vs: V[], z: number): V | null {
  if (vs.length < 2 || vs[0].z > 50 || z > vs.at(-1)!.z) return null;
  if (z <= vs[0].z) return { ...vs[0], z };
  const i = vs.findIndex((q) => q.z >= z), a = vs[i - 1], b = vs[i], f = (z - a.z) / (b.z - a.z || 1);
  return { z, u: a.u + f * (b.u - a.u), v: a.v + f * (b.v - a.v) };
}

export function cuentas(ns: Nivel[]): Cuentas {
  const ps = perfil(ns), vac = { perfil: ps, sup: null, mez: null, mas: null, li: null, cort1: null, cort3: null, cort6: null, hel3: null, hel1: null, media: null, izq: null, der: null, dcape: null, k: null, tt: null, sho: null, m10: null, m20: null, grad75: null, conv: null, agua: null, cero: null };
  if (!ps.length) return vac;
  const s = ps[0], alto = ps.at(-1)!.p <= 300;
  let sup: Parcela | null = null, mez: Parcela | null = null, mas: Parcela | null = null, li: number | null = null, conv: number | null = null;
  if (alto) {
    sup = parcela(ps, s.t, s.td, s.p);
    const capa = ps.filter((q) => q.p >= s.p - 100);
    let th = 0, w = 0, d = 0;
    for (let i = 1; i < capa.length; i++) {
      const a = capa[i - 1], b = capa[i], dp = a.p - b.p;
      th += (dp * ((a.t + K0) * (1000 / a.p) ** KAPPA + (b.t + K0) * (1000 / b.p) ** KAPPA)) / 2;
      w += (dp * (mezcla(a.td, a.p) + mezcla(b.td, b.p))) / 2;
      d += dp;
    }
    // Nivel donde la humedad mezclada alcanzaría a saturar el aire medido (el más alto, para pasar también las inversiones); de ahí se baja en seco hasta el suelo.
    for (let i = 1; d && i < ps.length && ps[i].p >= 400; i++) {
      const a = mezcla(ps[i - 1].t, ps[i - 1].p) - w / d, b = mezcla(ps[i].t, ps[i].p) - w / d;
      if (a >= 0 && b < 0) { const f = a / (a - b), p = ps[i - 1].p + f * (ps[i].p - ps[i - 1].p); conv = (ps[i - 1].t + f * (ps[i].t - ps[i - 1].t) + K0) * (s.p / p) ** KAPPA - K0; }
    }
    if (d) mez = parcela(ps, (th / d) * (s.p / 1000) ** KAPPA - K0, Math.min(rocio(w / d, s.p), (th / d) * (s.p / 1000) ** KAPPA - K0), s.p);
    const m = ps.filter((q) => q.p >= s.p - 300).reduce((a, b) => (thetaE(b.t, b.td, b.p) > thetaE(a.t, a.td, a.p) ? b : a));
    mas = parcela(ps, m.t, m.td, m.p);
    li = levantamiento(ps, mez);
  }
  const vs = vientos(ns, ps), v0 = aZ(vs, 0), v1 = aZ(vs, 1000), v3 = aZ(vs, 3000), v6 = aZ(vs, 6000);
  const dif = (a: V | null, b: V | null) => (a && b ? Math.hypot(b.u - a.u, b.v - a.v) : null);
  let hel3: number | null = null, hel1: number | null = null, izq: Rumbo | null = null, der: Rumbo | null = null, medio: Rumbo | null = null;
  if (v0 && v6) {
    const media = (z0: number, z1: number) => {
      const q = Array.from({ length: Math.round((z1 - z0) / 100) + 1 }, (_, i) => aZ(vs, z0 + i * 100)!);
      return { u: q.reduce((a, b) => a + b.u, 0) / q.length, v: q.reduce((a, b) => a + b.v, 0) / q.length };
    };
    const m = media(0, 6000), a = media(0, 500), b = media(5500, 6000), du = b.u - a.u, dv = b.v - a.v, l = Math.hypot(du, dv);
    medio = m;
    if (l > 0) {
      // 7,5 m/s a la izquierda de la cortante.
      const cu = m.u - (7.5 * dv) / l, cv = m.v + (7.5 * du) / l;
      izq = { u: cu, v: cv };
      der = { u: 2 * m.u - cu, v: 2 * m.v - cv };
      hel3 = 0;
      for (let z = 0; z < 3000; z += 100) {
        if (z === 1000) hel1 = hel3;
        const p = aZ(vs, z)!, q = aZ(vs, z + 100)!;
        hel3 += (q.u - cu) * (p.v - cv) - (p.u - cu) * (q.v - cv);
      }
    }
  }
  const t7 = enP(ps, 700, 't'), t5 = enP(ps, 500, 't'), z7 = enP(ps, 700, 'z'), z5 = enP(ps, 500, 'z');
  let agua: number | null = null;
  if (ps.at(-1)!.p <= 400) {
    agua = 0;
    for (let i = 1; i < ps.length; i++) agua += ((ps[i - 1].p - ps[i].p) * 100 * (mezcla(ps[i - 1].td, ps[i - 1].p) + mezcla(ps[i].td, ps[i].p))) / 2 / G;
  }
  const cruza = (T: number) => {
    if (s.t <= T) return 0;
    for (let i = 1; i < ps.length; i++) if (ps[i].t <= T) return ps[i - 1].z + ((ps[i].z - ps[i - 1].z) * (ps[i - 1].t - T)) / (ps[i - 1].t - ps[i].t);
    return null;
  };
  const t8 = enP(ps, 850, 't'), d8 = enP(ps, 850, 'td'), d7 = enP(ps, 700, 'td');
  const base = t8 !== null && d8 !== null && t5 !== null;
  const k = base && t7 !== null && d7 !== null ? t8 - t5 + d8 - (t7 - d7) : null, tt = base ? t8 + d8 - 2 * t5 : null;
  const sho = base ? levantamiento(ps, parcela(ps, t8, d8, 850)) : null;
  return { perfil: ps, sup, mez, mas, li, cort1: dif(v0, v1), cort3: dif(v0, v3), cort6: dif(v0, v6), hel3, hel1, media: medio, izq, der, dcape: bajada(ps), k, tt, sho, grad75: t7 !== null && t5 !== null ? (t7 - t5) / ((z5! - z7!) / 1000) : null, conv, agua, cero: cruza(0), m10: cruza(-10), m20: cruza(-20) };
}
