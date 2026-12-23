/**
 * Para dónde va cada tormenta. La nube no sirve para saberlo: arriba el viento estira el yunque y la imagen «se mueve» para ese lado
 * aunque la tormenta vaya para otro. Acá manda la parte activa (los rayos, celdas-rayos.ts), y como una medición sola es ruidosa se
 * junta con dos cosas:
 *  - el viento que la empuja: el medio entre 850 y 250 hPa de los modelos, con un desvío a la izquierda de la cortante, como en el
 *    hemisferio sur (la idea es de Bunkers y otros 2000; acá el desvío es chico porque vale para cualquier tormenta);
 *  - lo que midieron las tormentas de alrededor, ahora y en los 20 minutos anteriores.
 * Se promedia lo que cada una se aparta del viento, con la mediana geométrica: una medición disparatada no arrastra al resto.
 *
 * Distancias y pesos: criterio de Nubento, elegidos probando cinco días con tormentas en Argentina (docs/seguimiento.md).
 */
import { celdasRayos, type CeldaRayos } from './celdas-rayos.ts';

type V = [number, number];
type P = { lon: number; lat: number };
/** Viento en 850, 700, 500 y 250 hPa (m/s, este y norte); null: no hay. */
export type VientoEn = (lon: number, lat: number) => [V, V, V, V] | null;
const MIN = 60_000, KM = 111.32;
const PESO_NIVEL = [0.2, 0.3, 0.3, 0.2], IZQUIERDA_MS = 3;
/** Hasta dónde pesan las vecinas (km, desvío de la campana), y cuánto vale el viento solo frente a la medición propia. */
const RADIO_KM = 60, PESO_VIENTO = 0.6, OLVIDO_MIN = 20;

const aV = (m: { kmh: number; heading: number }): V => [(m.kmh / 3.6) * Math.sin((m.heading * Math.PI) / 180), (m.kmh / 3.6) * Math.cos((m.heading * Math.PI) / 180)];
export const deV = ([x, y]: V) => ({ kmh: Math.round(Math.hypot(x, y) * 3.6), heading: Math.round((Math.atan2(x, y) * 180) / Math.PI + 360) % 360 });
const km = (a: P, b: P) => Math.hypot((a.lon - b.lon) * KM * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * KM);

/** Lo que el viento solo haría con una tormenta. */
function empuje(w: ReturnType<VientoEn>): V | null {
  // En la cordillera los niveles bajos quedan bajo tierra: valen los que hay.
  const ns = w ? [0, 1, 2, 3].filter((n) => Number.isFinite(w[n][0] + w[n][1])) : [];
  if (!w || ns.length < 2) return null;
  const p = ns.reduce((a, n) => a + PESO_NIVEL[n], 0), m = [0, 1].map((i) => ns.reduce((a, n) => a + w[n][i] * PESO_NIVEL[n], 0) / p);
  const lo = w[ns[0]], hi = w[ns.includes(2) && ns[0] < 2 ? 2 : ns[ns.length - 1]], s = [hi[0] - lo[0], hi[1] - lo[1]], n = Math.hypot(s[0], s[1]) || 1;
  return [m[0] - (s[1] / n) * IZQUIERDA_MS, m[1] + (s[0] / n) * IZQUIERDA_MS];
}

/** Rumbo de una tormenta en `p`. `vecinas`: las mediciones que hay, con los minutos que pasaron; `propia`: la suya. null: no hay con qué. */
export function rumboEn(p: P, vecinas: { c: CeldaRayos; min: number }[], viento: VientoEn, propia: CeldaRayos | null = null): { kmh: number; heading: number } | null {
  const e = empuje(viento(p.lon, p.lat)), xs: { v: V; w: number }[] = e ? [{ v: [0, 0], w: PESO_VIENTO }] : [];
  for (const { c, min } of vecinas) {
    const med = c.medido, d = med ? km(p, c) : Infinity;
    if (!med || d > 3 * RADIO_KM) continue;
    const m = aV(med), q = e && (empuje(viento(c.lon, c.lat)) ?? e);
    xs.push({ v: q ? [m[0] - q[0], m[1] - q[1]] : m, w: c === propia ? 1 : Math.exp((-d * d) / (2 * RADIO_KM ** 2) - min / OLVIDO_MIN) });
  }
  if (!xs.length) return null;
  let v: V = [0, 0];
  for (let i = 0; i < 12; i++) {
    let a = 0, b = 0, s = 0;
    for (const x of xs) {
      const u = x.w / Math.max(2, Math.hypot(x.v[0] - v[0], x.v[1] - v[1]));
      a += u * x.v[0];
      b += u * x.v[1];
      s += u;
    }
    v = [a / s, b / s];
  }
  return deV(e ? [e[0] + v[0], e[1] + v[1]] : v);
}

/** Dos zonas de rayos más cerca que esto son la misma tormenta: el GLM ubica cada rayo con unos 10 km de error. */
export const JUNTAR_KM = 25;
/** Hasta dónde cuenta un rayo para una zona (km), como en celdas-rayos.ts. */
const CUENTA_KM = 22;
/** Junta las zonas pegadas alrededor de la que más rayos tiene. Los rayos se cuentan de nuevo, una sola vez cada uno. */
export function juntar(cs: CeldaRayos[], fl: P2[], t: number): CeldaRayos[] {
  const gs: CeldaRayos[][] = [];
  for (const c of [...cs].sort((a, b) => b.perMin - a.perMin)) {
    const g = gs.map((x) => ({ x, d: km(x[0], c) })).filter((x) => x.d < JUNTAR_KM).sort((a, b) => a.d - b.d)[0];
    if (g) g.x.push(c);
    else gs.push([c]);
  }
  return gs.map((g) => unir(g, fl, t));
}
/** Varias zonas de rayos hechas una sola tormenta; la primera es la de más rayos. */
export function unir<C extends CeldaRayos>(g: C[], fl: P2[], t: number): C {
  if (g.length < 2) return g[0];
  const w = g.reduce((a, c) => a + c.perMin, 0) || 1, de = (f: (c: C) => number) => g.reduce((a, c) => a + f(c) * c.perMin, 0) / w;
  const p = { lon: de((c) => c.lon), lat: de((c) => c.lat) };
  const n = fl.filter((f) => f.t > t - 10 * MIN && f.t <= t && Math.abs(f.lat - p.lat) < 0.8 && g.some((c) => km(c, f) <= CUENTA_KM)).length;
  return { ...g[0], ...p, r: Math.min(35, Math.max(...g.map((c) => km(p, c) + c.r * 0.7), g[0].r)), perMin: Math.max(g[0].perMin, n / 10), tend: de((c) => c.tend ?? 0), motion: g.find((c) => c.motion)?.motion ?? null, medido: g.find((c) => c.medido)?.medido ?? null };
}

/** Las celdas con rayos de toda la región a una hora, cada una con su rumbo. */
export class Celdas {
  private rayos: (desde: number, hasta: number) => P2[] | null;
  private viento: VientoEn;
  /** `cs`: las zonas sueltas, con las que se mide el rumbo. `js`: las tormentas, con las pegadas ya juntas. */
  private crudas = new Map<number, { cs: CeldaRayos[]; js: CeldaRayos[] }>();
  constructor(rayos: (desde: number, hasta: number) => P2[] | null, viento: VientoEn = () => null) {
    this.rayos = rayos;
    this.viento = viento;
  }

  private medir(t: number): { cs: CeldaRayos[]; js: CeldaRayos[] } | null {
    const k = Math.round(t / MIN), ya = this.crudas.get(k);
    if (ya) return ya;
    const fl = this.rayos(t - 25 * MIN, t) ?? this.rayos(t - 10 * MIN, t);
    if (!fl) return null;
    const cs = celdasRayos(fl, t).map((c) => ({ ...c, medido: c.motion }));
    const r = { cs, js: juntar(cs, fl, t) };
    this.crudas.set(k, r);
    while (this.crudas.size > 40) this.crudas.delete(this.crudas.keys().next().value!);
    return r;
  }

  private vecinas(t: number) {
    return [0, 10, 20].flatMap((min) => (this.medir(t - min * MIN)?.cs ?? []).map((c) => ({ c, min })));
  }

  /** null: faltan los rayos. */
  en(t: number): CeldaRayos[] | null {
    const cs = this.medir(t)?.js;
    if (!cs) return null;
    const vs = this.vecinas(t), hace10 = this.medir(t - 10 * MIN)?.js ?? [];
    return cs.map((c) => {
      const motion = rumboEn(c, vs, this.viento, c), [x, y] = motion ? aV(motion) : [0, 0];
      // Dónde estaba hace 10 minutos.
      const p = { lon: c.lon - (x * 0.6) / (KM * Math.cos((c.lat * Math.PI) / 180)), lat: c.lat - (y * 0.6) / KM };
      const a = hace10.map((v) => ({ v, d: km(p, v) })).sort((q, r) => q.d - r.d)[0];
      return { ...c, motion, antes: a && a.d < 25 ? a.v.perMin : null };
    });
  }

  /** Una nube sin celda propia: el viento y las de alrededor. */
  rumbo(p: P, t: number) {
    return rumboEn(p, this.vecinas(t), this.viento);
  }
}
type P2 = P & { t: number };
