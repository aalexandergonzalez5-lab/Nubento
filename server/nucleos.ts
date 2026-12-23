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
  salto: boolean;
  clase: Clase;
  pel: Peligros;
  /** Cada peligro en los seis niveles del mapa. */
  rg: ReturnType<typeof gradosVivos>;
}
const CON_GRADO = ['granizo', 'rafagas', 'supercelda', 'lluvia'] as const;
/** Hasta cuándo se proyecta, y desde cuándo se baja un escalón porque ya es menos seguro (minutos). */
export const VIENE_MIN = 120;
const SEGURO_MIN = 90;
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
    if (cs.length === 1 && !s.big) return [nucleo({ ...s, lon: cs[0].lon, lat: cs[0].lat }, cs[0].r, cs[0].motion ?? rumbo, pel)];
    return cs.map((c) => {
      // Lo que el satélite ya vio de ese núcleo (server/providers/goes/partes.ts), con los rayos de este minuto.
      const p = (s.partes ?? []).map((x) => ({ x, km: distKm(x.lon, x.lat, c.lon, c.lat) })).filter((x) => x.km <= PARTE_KM).sort((a, b) => a.km - b.km)[0]?.x;
      if (p) return { ...nucleo({ ...p, hull: s.hull, lon: c.lon, lat: c.lat, perMin: c.perMin, motion: c.motion ?? p.motion ?? rumbo, prestado: !c.motion && (!p.motion || p.prestado) }, c.r, c.motion ?? p.motion ?? rumbo, pel), id: s.id };
      const cerca = (lon: number, lat: number) => distKm(lon, lat, c.lon, c.lat) <= TOPE_KM;
      const ts = (s.topes ?? []).filter((t) => cerca(t[0], t[1])), uv = s.uv && cerca(s.lon, s.lat) ? s.uv : null;
      const ot = ts.length ? { n: ts.length, minC: s.ot?.minC ?? s.minC, maxDiffK: Math.max(...ts.map((t) => t[2])) } : null;
      const motion = c.motion ?? rumbo;
      return nucleo({
        ...s, lon: c.lon, lat: c.lat, perMin: c.perMin, big: false, ot, uv, motion, prestado: !c.motion,
        // El salto y el enfriamiento son de toda la nube: no se sabe de qué celda.
        jump: null, cool: null, signals: [...(ot ? (['ot'] as const) : []), ...(uv ? (['uv'] as const) : [])],
      }, c.r, motion, pel);
    });
  });
}
const nucleo = (s: SatStorm, r: number, motion: Nucleo['motion'], pel: (s: SatStorm, r: number) => Peligros): Nucleo => {
  const p = pel(s, r), clase = claseDe(s, p), salto = s.signals.includes('salto');
  return { id: s.id, lon: s.lon, lat: s.lat, r, motion, perMin: s.perMin, salto, clase, pel: p, rg: gradosVivos(p, clase, salto) };
};

/** Minutos que tarda en llegar a un lugar si sigue igual (0: ya está ahí). null: no pasa por ahí. */
export function llegaEn(n: Pick<Nucleo, 'lon' | 'lat' | 'r' | 'motion'>, lon: number, lat: number): number | null {
  const km = distKm(n.lon, n.lat, lon, lat), r = n.r + MARGEN_KM;
  if (km <= r) return 0;
  if (!n.motion || n.motion.kmh < 10) return null;
  const a = ((bearing(n.lon, n.lat, lon, lat) - n.motion.heading) * Math.PI) / 180, along = km * Math.cos(a);
  if (along <= 0 || Math.abs(km * Math.sin(a)) > r + along * ABRE) return null;
  const min = Math.max(1, Math.round(((along - r) / n.motion.kmh) * 60));
  return min <= VIENE_MIN ? min : null;
}
const menos = <T extends Chance | Grado>(c: T, min: number): T => (min > SEGURO_MIN && c ? c - 1 : c) as T;

/** Lo que traen las tormentas que ya están o llegan a un lugar. `id`: solo las de esa nube. */
export function vivoEn(ns: Nucleo[], lon: number, lat: number, id?: number): Vivo | null {
  const xs = ns.flatMap((n) => {
    const eta = id === undefined || n.id === id ? llegaEn(n, lon, lat) : null;
    return eta === null ? [] : [{ n, eta }];
  }).sort((a, b) => b.n.clase - a.n.clase || a.eta - b.eta);
  if (!xs.length) return null;
  const { n, eta } = xs[0], max = (f: (p: Peligros) => Chance) => Math.max(...xs.map((x) => menos(f(x.n.pel), x.eta))) as Chance;
  const g = max((p) => p.granizo.c), abajo = [...new Set(xs.flatMap((x) => x.n.pel.abajo ?? []))].slice(0, 3);
  return {
    id: n.id, clase: n.clase, eta, km: Math.max(0, Math.round(distKm(n.lon, n.lat, lon, lat) - n.r)), hacia: Math.round(bearing(lon, lat, n.lon, n.lat)), rayosMin: n.perMin, salto: n.salto, ...(abajo.length ? { abajo } : {}),
    granizo: { c: g, tam: Math.max(1, ...xs.filter((x) => menos(x.n.pel.granizo.c, x.eta) === g).map((x) => x.n.pel.granizo.tam)) as Vivo['granizo']['tam'] },
    rafagas: { c: max((p) => p.rafagas.c), kmh: n.pel.rafagas.kmh }, supercelda: { c: max((p) => p.supercelda.c) }, lluvia: max((p) => p.intensa?.c ?? 0),
    r: Object.fromEntries(CON_GRADO.map((q) => [q, Math.max(...xs.map((x) => menos(x.n.rg[q], x.eta)))])) as Vivo['r'],
  };
}

/** La que llega antes a un lugar o, si no viene ninguna, la más cercana. */
export function nucleoCerca(ns: Nucleo[], lon: number, lat: number): CercaResponse['t'] {
  const n = ns.map((x) => ({ x, eta: llegaEn(x, lon, lat), km: Math.max(0, distKm(x.lon, x.lat, lon, lat) - x.r) })).filter((y) => y.eta !== null || y.km <= CERCA_KM)
    .sort((a, b) => (a.eta ?? 1e4) - (b.eta ?? 1e4) || a.km - b.km)[0];
  return n ? { clase: n.x.clase, km: Math.round(n.km), hacia: Math.round(bearing(lon, lat, n.x.lon, n.x.lat)), mov: n.x.motion && { kmh: Math.round(n.x.motion.kmh), heading: Math.round(n.x.motion.heading) }, eta: n.eta } : null;
}

/** Lo mismo para todo el mapa de riesgo. */
export function riesgoVivo(ns: Nucleo[], hora: number): RiesgoVivoResponse {
  const N = CAJA.ni * CAJA.nj, g = Object.fromEntries(VIVAS.map((k) => [k, Buffer.alloc(N)])) as Record<(typeof VIVAS)[number], Buffer>;
  for (const n of ns) {
    const alc = n.r + MARGEN_KM + (n.motion ? (n.motion.kmh * VIENE_MIN) / 60 : 0) * (1 + ABRE), dj = alc / 110, di = dj / Math.cos((n.lat * Math.PI) / 180);
    const [i0, i1] = [n.lon - di, n.lon + di].map((x) => (x - CAJA.oeste) / CAJA.paso), [j0, j1] = [n.lat + dj, n.lat - dj].map((y) => (CAJA.norte - y) / CAJA.paso);
    for (let j = Math.max(0, Math.floor(j0)); j <= Math.min(CAJA.nj - 1, j1); j++)
      for (let i = Math.max(0, Math.floor(i0)); i <= Math.min(CAJA.ni - 1, i1); i++) {
        const eta = llegaEn(n, lonDe(i), latDe(j)), k = j * CAJA.ni + i;
        if (eta === null) continue;
        const sube = (c: keyof typeof g, v: number) => { if (v > g[c][k]) g[c][k] = v; };
        sube('tormenta', 3);
        sube('granizo', menos(n.pel.granizo.c, eta));
        sube('tam', n.pel.granizo.tam);
        sube('rafagas', menos(n.pel.rafagas.c, eta));
        sube('supercelda', menos(n.pel.supercelda.c, eta));
        sube('lluvia', menos(n.pel.intensa?.c ?? 0, eta));
        for (const q of CON_GRADO) sube(`r${q}`, menos(n.rg[q], eta));
      }
  }
  return { hora: new Date(hora).toISOString(), capas: Object.fromEntries(VIVAS.map((k) => [k, g[k].toString('base64')])) as RiesgoVivoResponse['capas'] };
}
