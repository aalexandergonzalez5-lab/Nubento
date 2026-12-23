/**
 * Lo que está pasando ahora, para sumarlo al riesgo de los modelos: la parte activa de cada tormenta (celdas de rayos del
 * GLM con las señales del tope que tienen encima), qué puede traer y a qué lugares llega si sigue igual.
 * Criterio de Nubento (docs/peligros.md): una estimación por satélite, no un aviso oficial.
 */
import type { SatStorm } from '../shared/tormentas-sat.ts';
import { claseDe, gradosVivos, type Clase, type Peligros } from '../shared/peligros.ts';
import type { Vivo } from '../shared/inicio.ts';
import { CAJA, CERCA_KM, latDe, lonDe, VIVAS, type CercaResponse, type RiesgoVivoResponse } from '../shared/riesgo.ts';
import type { Chance, Grado } from '../shared/modelos.ts';
import type { CeldaRayos } from './celdas-rayos.ts';
import { bearing, distKm, distToHull } from './push/reglas.ts';

export interface Nucleo {
  /** La tormenta (nube) a la que pertenece. */
  id: number;
  lon: number;
  lat: number;
  /** Radio de la zona activa (km). */
  r: number;
  motion: { kmh: number; heading: number } | null;
  perMin: number;
  /** Cómo vienen los rayos (celdas-rayos.ts) y si se está debilitando. */
  tend: number;
  baja: boolean;
  salto: boolean;
  clase: Clase;
  pel: Peligros;
  /** Cada peligro en los seis niveles del mapa. */
  rg: ReturnType<typeof gradosVivos>;
}
const CON_GRADO = ['granizo', 'rafagas', 'supercelda', 'lluvia'] as const;
/** Hasta cuándo se proyecta: más lejos, llegaba menos de 4 de cada 10 (docs/seguimiento.md). */
export const VIENE_MIN = 90;
/** Desde cuándo se baja un escalón porque ya es menos seguro (minutos). */
const SEGURO_MIN = 45;
/** Se debilita: los rayos de los últimos 5 min son menos del 70 % de los de antes, y tiene menos del 80 % de los de hace 10 min. */
const BAJA_5 = Math.log(0.7), BAJA_10 = 0.8;
/** Con esta chance se dice «viene» (llegaron 7 de cada 10); con menos de la otra, no se dice nada (1 de cada 4). */
const FIRME = 0.6, PUEDE = 0.35;
/** Margen alrededor de la zona activa, y cuánto se abre el camino por cada km que avanza. */
const MARGEN_KM = 10, ABRE = 0.2;
/** Un tope que sobresale cuenta para la celda que tiene a esta distancia o menos. */
const TOPE_KM = 30;
/** Un núcleo de la imagen es la celda de ahora si está a esta distancia o menos (la imagen tiene unos minutos). */
const PARTE_KM = 25;

/** `pel`: qué puede traer una tormenta en ese lugar (con el ambiente de los modelos ahí). */
export function nucleosDe(storms: SatStorm[], celdas: CeldaRayos[], pel: (s: SatStorm, r: number) => Peligros): Nucleo[] {
  const ns = storms.filter((s) => s.flashes10), de = new Map<SatStorm, CeldaRayos[]>();
  for (const c of celdas) {
    const x = ns.map((s) => ({ s, km: distToHull(c.lon, c.lat, s.hull, s.cx, s.cy) })).filter((y) => y.km <= 15).sort((a, b) => a.km - b.km)[0];
    if (x) de.set(x.s, [...(de.get(x.s) ?? []), c]);
  }
  return ns.flatMap((s): Nucleo[] => {
    const cs = de.get(s) ?? [];
    // Muy pocos rayos para armar una celda: vale la nube entera si es chica; de una enorme no se sabe dónde está lo activo.
    if (!cs.length) return s.big ? [] : [nucleo(s, 12, s.motion, pel)];
    const rumbo = [...cs].sort((a, b) => b.perMin - a.perMin).find((c) => c.motion)?.motion ?? (s.big ? null : s.motion);
    // Una nube chica con una sola celda: las señales de la nube son de esa celda.
    if (cs.length === 1 && !s.big) return [nucleo({ ...s, lon: cs[0].lon, lat: cs[0].lat, perMin: cs[0].perMin }, cs[0].r, cs[0].motion ?? rumbo, pel, cs[0])];
    return cs.map((c) => {
      // Lo que el satélite ya vio de ese núcleo (server/providers/goes/partes.ts), con los rayos de este minuto.
      const p = (s.partes ?? []).map((x) => ({ x, km: distKm(x.lon, x.lat, c.lon, c.lat) })).filter((x) => x.km <= PARTE_KM).sort((a, b) => a.km - b.km)[0]?.x;
      if (p) return { ...nucleo({ ...p, hull: s.hull, lon: c.lon, lat: c.lat, perMin: c.perMin, motion: c.motion ?? p.motion ?? rumbo, prestado: !c.motion && (!p.motion || p.prestado) }, c.r, c.motion ?? p.motion ?? rumbo, pel, c), id: s.id };
      const cerca = (lon: number, lat: number) => distKm(lon, lat, c.lon, c.lat) <= TOPE_KM;
      const ts = (s.topes ?? []).filter((t) => cerca(t[0], t[1])), uv = s.uv && cerca(s.lon, s.lat) ? s.uv : null;
      const ot = ts.length ? { n: ts.length, minC: s.ot?.minC ?? s.minC, maxDiffK: Math.max(...ts.map((t) => t[2])) } : null;
      const motion = c.motion ?? rumbo;
      return nucleo({
        ...s, lon: c.lon, lat: c.lat, perMin: c.perMin, big: false, ot, uv, motion, prestado: !c.motion,
        // El salto y el enfriamiento son de toda la nube: no se sabe de qué celda.
        jump: null, cool: null, signals: [...(ot ? (['ot'] as const) : []), ...(uv ? (['uv'] as const) : [])],
      }, c.r, motion, pel, c);
    });
  });
}
const nucleo = (s: SatStorm, r: number, motion: Nucleo['motion'], pel: (s: SatStorm, r: number) => Peligros, c?: CeldaRayos): Nucleo => {
  const p = pel(s, r), clase = claseDe(s, p), salto = s.signals.includes('salto'), tend = c?.tend ?? 0;
  return { id: s.id, lon: s.lon, lat: s.lat, r, motion, perMin: s.perMin, tend, baja: !salto && tend < BAJA_5 && c?.antes != null && c.perMin < BAJA_10 * c.antes, salto, clase, pel: p, rg: gradosVivos(p, clase, salto) };
};

type Va = Pick<Nucleo, 'lon' | 'lat' | 'r' | 'motion'>;
/** Minutos que tarda en llegar a un lugar si sigue igual (0: ya está ahí) y qué tan al costado queda (0: de frente; 1: en el borde). null: no pasa por ahí. */
function pasa(n: Va, lon: number, lat: number): { eta: number; lado: number } | null {
  const km = distKm(n.lon, n.lat, lon, lat), r = n.r + MARGEN_KM;
  if (km <= r) return { eta: 0, lado: 0 };
  if (!n.motion || n.motion.kmh < 10) return null;
  const a = ((bearing(n.lon, n.lat, lon, lat) - n.motion.heading) * Math.PI) / 180, along = km * Math.cos(a), lado = Math.abs(km * Math.sin(a)) / (r + along * ABRE);
  if (along <= 0 || lado > 1) return null;
  const eta = Math.max(1, Math.round(((along - r) / n.motion.kmh) * 60));
  return eta <= VIENE_MIN ? { eta, lado } : null;
}
export const llegaEn = (n: Va, lon: number, lat: number): number | null => pasa(n, lon, lat)?.eta ?? null;

/**
 * Qué chance hay de que llegue de verdad (0 a 1), ajustada con 3977 casos de cuatro días con tormentas en Argentina: pesa cuántos rayos
 * traen todas las que apuntan ahí (`suma`), si van en aumento, si viene de frente y si su velocidad es la normal (docs/seguimiento.md).
 */
function chanceDe(n: Pick<Nucleo, 'motion' | 'tend'>, lado: number, suma: number): number {
  const cl = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
  const z = -0.233 + 0.278 * cl(n.tend, -1.5, 1.5) - 0.961 * lado - 1.086 * Math.min(1.5, Math.abs(Math.log((n.motion?.kmh ?? 50) / 50))) + 0.53 * cl(Math.log(Math.max(0.1, suma)), -0.5, 4);
  return 1 / (1 + Math.exp(-z));
}
/** Escalones que se bajan por lo inseguro: todavía falta mucho, o no es seguro que llegue. */
const menos = <T extends Chance | Grado>(c: T, x: { eta: number; ch: number }): T => Math.max(0, c - (x.eta > SEGURO_MIN ? 1 : 0) - (x.eta && x.ch < FIRME ? 1 : 0)) as T;

/** Los núcleos que ya están o podrían llegar a un lugar, con su chance. */
function llegan(ns: Nucleo[], lon: number, lat: number) {
  const xs = ns.flatMap((n) => { const p = pasa(n, lon, lat); return p ? [{ n, ...p }] : []; }), suma = xs.reduce((a, x) => a + x.n.perMin, 0);
  return xs.map((x) => ({ ...x, ch: x.eta ? chanceDe(x.n, x.lado, suma) : 1 })).filter((x) => x.ch >= PUEDE);
}

/** Lo que traen las tormentas que ya están o llegan a un lugar. `id`: solo las de esa nube. */
export function vivoEn(ns: Nucleo[], lon: number, lat: number, id?: number): Vivo | null {
  const xs = llegan(ns, lon, lat).filter((x) => id === undefined || x.n.id === id).sort((a, b) => b.n.clase - a.n.clase || a.eta - b.eta);
  if (!xs.length) return null;
  const { n, eta, ch } = xs[0], max = (f: (p: Peligros) => Chance) => Math.max(...xs.map((x) => menos(f(x.n.pel), x))) as Chance;
  const g = max((p) => p.granizo.c), abajo = [...new Set(xs.flatMap((x) => x.n.pel.abajo ?? []))].slice(0, 3);
  return {
    id: n.id, clase: n.clase, eta, firme: !eta || (ch >= FIRME && !n.baja), baja: n.baja, km: Math.max(0, Math.round(distKm(n.lon, n.lat, lon, lat) - n.r)), hacia: Math.round(bearing(lon, lat, n.lon, n.lat)), rayosMin: n.perMin, salto: n.salto, ...(abajo.length ? { abajo } : {}),
    granizo: { c: g, tam: Math.max(1, ...xs.filter((x) => menos(x.n.pel.granizo.c, x) === g).map((x) => x.n.pel.granizo.tam)) as Vivo['granizo']['tam'], ...(xs.some((x) => x.n.pel.granizo.frio) && { frio: true }) },
    rafagas: { c: max((p) => p.rafagas.c), kmh: n.pel.rafagas.kmh }, supercelda: { c: max((p) => p.supercelda.c) }, lluvia: max((p) => p.intensa?.c ?? 0),
    r: Object.fromEntries(CON_GRADO.map((q) => [q, Math.max(...xs.map((x) => menos(x.n.rg[q], x)))])) as Vivo['r'],
  };
}

/** La parte activa de una nube más cercana a un lugar: km hasta ella (0: encima) y rumbo. null: no se sabe dónde está. */
export function activaDe(ns: Nucleo[], lon: number, lat: number, id: number): { km: number; hacia: number } | null {
  const x = ns.filter((n) => n.id === id).map((n) => ({ n, km: Math.max(0, distKm(n.lon, n.lat, lon, lat) - n.r) })).sort((a, b) => a.km - b.km)[0];
  return x ? { km: x.km, hacia: bearing(lon, lat, x.n.lon, x.n.lat) } : null;
}

/** La que llega antes a un lugar o, si no viene ninguna, la más cercana. */
export function nucleoCerca(ns: Nucleo[], lon: number, lat: number): CercaResponse['t'] {
  const va = new Map(llegan(ns, lon, lat).map((x) => [x.n, x]));
  const n = ns.map((x) => ({ x, v: va.get(x), km: Math.max(0, distKm(x.lon, x.lat, lon, lat) - x.r) })).filter((y) => y.v || y.km <= CERCA_KM)
    .sort((a, b) => (a.v?.eta ?? 1e4) - (b.v?.eta ?? 1e4) || a.km - b.km)[0];
  return n ? { clase: n.x.clase, km: Math.round(n.km), hacia: Math.round(bearing(lon, lat, n.x.lon, n.x.lat)), mov: n.x.motion && { kmh: Math.round(n.x.motion.kmh), heading: Math.round(n.x.motion.heading) }, eta: n.v?.eta ?? null, firme: !!n.v && (!n.v.eta || (n.v.ch >= FIRME && !n.x.baja)), baja: n.x.baja } : null;
}

/** Lo mismo para todo el mapa de riesgo. */
export function riesgoVivo(ns: Nucleo[], hora: number): RiesgoVivoResponse {
  const N = CAJA.ni * CAJA.nj, g = Object.fromEntries(VIVAS.map((k) => [k, Buffer.alloc(N)])) as Record<(typeof VIVAS)[number], Buffer>;
  const suma = new Float32Array(N), xs: { n: Nucleo; k: number; eta: number; lado: number }[] = [];
  for (const n of ns) {
    const alc = n.r + MARGEN_KM + (n.motion ? (n.motion.kmh * VIENE_MIN) / 60 : 0) * (1 + ABRE), dj = alc / 110, di = dj / Math.cos((n.lat * Math.PI) / 180);
    const [i0, i1] = [n.lon - di, n.lon + di].map((x) => (x - CAJA.oeste) / CAJA.paso), [j0, j1] = [n.lat + dj, n.lat - dj].map((y) => (CAJA.norte - y) / CAJA.paso);
    for (let j = Math.max(0, Math.floor(j0)); j <= Math.min(CAJA.nj - 1, j1); j++)
      for (let i = Math.max(0, Math.floor(i0)); i <= Math.min(CAJA.ni - 1, i1); i++) {
        const p = pasa(n, lonDe(i), latDe(j)), k = j * CAJA.ni + i;
        if (p) xs.push({ n, k, ...p }), (suma[k] += n.perMin);
      }
  }
  for (const { n, k, eta, lado } of xs) {
    const x = { eta, ch: eta ? chanceDe(n, lado, suma[k]) : 1 };
    if (x.ch < PUEDE) continue;
    const sube = (c: keyof typeof g, v: number) => { if (v > g[c][k]) g[c][k] = v; };
    sube('tormenta', menos(3, x));
    sube('granizo', menos(n.pel.granizo.c, x));
    sube('tam', n.pel.granizo.tam);
    sube('rafagas', menos(n.pel.rafagas.c, x));
    sube('supercelda', menos(n.pel.supercelda.c, x));
    sube('lluvia', menos(n.pel.intensa?.c ?? 0, x));
    for (const q of CON_GRADO) sube(`r${q}`, menos(n.rg[q], x));
  }
  return { hora: new Date(hora).toISOString(), capas: Object.fromEntries(VIVAS.map((k) => [k, g[k].toString('base64')])) as RiesgoVivoResponse['capas'] };
}
