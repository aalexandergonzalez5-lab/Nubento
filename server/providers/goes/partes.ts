/**
 * Los núcleos de una nube grande, cada uno como una tormenta aparte. El 23/12/2026 un sistema de 850.000 km² tapaba Entre
 * Ríos y Santa Fe y salía como UNA sola tormenta, con el nombre y las señales de su punto más frío: lo que pasaba en Santa Fe no
 * se nombraba. Acá cada zona con rayos (server/celdas-rayos.ts) lleva sus topes, su salto de rayos, su enfriamiento y su lugar.
 *
 * Un tope que sobresale dura minutos y puede no verse en una imagen: cuentan también los de los últimos 20 minutos.
 * Distancias y tiempos: criterio de Nubento.
 */
import { SAT_GRID as g, satTemp } from '../../../shared/satelite.ts';
import { lightningJump } from '../../../shared/salto-rayos.ts';
import type { OtResponse } from '../../../shared/topes.ts';
import type { SatStorm } from '../../../shared/tormentas-sat.ts';
import type { CeldaRayos } from '../../celdas-rayos.ts';
import { unir } from '../../rumbo.ts';
import { zonasDe } from './zona.ts';

const MIN = 60_000, KM = 111.32;
/** Un tope es de la celda más cercana hasta esta distancia, y de cualquiera que lo tenga encima. */
const TOPE_KM = 30, ENCIMA_KM = 18;
/** Dónde se busca el punto más frío de cada celda, y a qué distancia cuentan sus rayos (km). */
const FRIO_KM = 18, RAYO_KM = 22;
/** El salto de una sola celda pide el ritmo de Schultz (10/min): con pocos rayos, un par del vecino ya parece un salto. */
const SALTO_MIN = 10;
/** Dos zonas de rayos a menos de esto, con el mismo tope y ningún otro, son una sola corriente que sube. */
const MISMO_KM = 40;
const MAX = 40, BINS = 10, BIN = 2 * MIN;
type Tope = OtResponse['tops'][number];
type Mov = { kmh: number; heading: number } | null;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

const dist = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => Math.hypot((a.lon - b.lon) * KM * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * KM);
/** Dónde estaba hace `min` minutos. */
const antes = (p: { lon: number; lat: number }, m: Mov, min: number) => {
  if (!m) return p;
  const km = (m.kmh * min) / 60, a = (m.heading * Math.PI) / 180;
  return { lon: p.lon - (km * Math.sin(a)) / (KM * Math.cos((p.lat * Math.PI) / 180)), lat: p.lat - (km * Math.cos(a)) / KM };
};
/** Píxel más frío a `km` o menos: [índice, kelvin]. */
function masFrio(ir: Uint8Array, p: { lon: number; lat: number }, km: number, lab?: Int32Array, c?: number): [number, number] | null {
  const ky = g.step * KM, kx = ky * Math.cos((p.lat * Math.PI) / 180), i0 = Math.round((p.lon - g.w) / g.step), j0 = Math.round((g.n - p.lat) / g.step);
  let k = -1, t = Infinity;
  for (let j = Math.max(0, j0 - Math.ceil(km / ky)); j <= Math.min(g.H - 1, j0 + km / ky); j++)
    for (let i = Math.max(0, i0 - Math.ceil(km / kx)); i <= Math.min(g.W - 1, i0 + km / kx); i++) {
      if (Math.hypot((i - i0) * kx, (j - j0) * ky) > km) continue;
      const q = j * g.W + i, v = satTemp(ir[q]);
      if ((lab && lab[q] !== c) || !(v < t)) continue;
      k = q;
      t = v;
    }
  return k < 0 ? null : [k, t];
}

export interface PartesDatos {
  celdas: CeldaRayos[];
  /** Topes que sobresalen de esta nube, ahora. */
  topes: Tope[];
  /** Los de las imágenes anteriores (de cualquier nube), con los minutos que pasaron. */
  topesAntes: { min: number; tops: Tope[] }[];
  /** Rayos de la nube en los 20 minutos hasta `scan`; `completos`: no falta ninguno. */
  rayos: { lon: number; lat: number; t: number }[];
  completos: boolean;
  scan: number;
  ir: Uint8Array;
  lab: Int32Array;
  c: number;
  previa: { ir: Uint8Array; min: number } | null;
  lugar: (lon: number, lat: number) => string | null;
  /** Para dónde iría una tormenta ahí, si no tiene celda propia. */
  rumbo?: (lon: number, lat: number) => Mov;
}

/** [] si la nube es una sola tormenta (y su punto más frío está donde están los rayos). Falta `pel`: lo pone quien llama. */
export function partesDe(s: SatStorm, d: PartesDatos): SatStorm[] {
  const sola = d.celdas.length === 1 && !s.big, lejos = sola && dist(s, d.celdas[0]) > TOPE_KM;
  if (!d.celdas.length || (sola && !lejos)) return [];
  const rumbo = [...d.celdas].sort((a, b) => b.perMin - a.perMin).find((c) => c.motion)?.motion ?? null;
  let cs = d.celdas.map((c) => ({ ...c, medido: c.medido === undefined ? c.motion : c.medido, motion: c.motion ?? rumbo, topes: [] as Tope[] }));
  const sueltos: Tope[] = [];
  for (const t of d.topes) {
    const km = cs.map((c) => dist(c, t)), min = Math.min(...km);
    const de = cs.filter((_, i) => km[i] <= Math.max(ENCIMA_KM, cs[i].r) || (km[i] === min && min <= TOPE_KM));
    for (const c of de) c.topes.push(t);
    if (!de.length) sueltos.push(t);
  }
  // Un tope lejos de toda celda con rayos es un núcleo igual: no se pierde. Salvo que se sepa que ahí no hubo ni un rayo mientras el
  // resto de la nube no para: es el yunque de la misma tormenta, no otra.
  const activa = d.completos && cs.some((c) => c.perMin >= 5) && d.rayos.length > 0;
  for (const t of sueltos) {
    if (activa && !d.rayos.some((x) => dist(t, x) <= RAYO_KM)) continue;
    const ya = cs.find((c) => dist(c, t) <= ENCIMA_KM);
    if (ya) ya.topes.push(t);
    else cs.push({ lon: t.lon, lat: t.lat, r: 10, perMin: d.rayos.filter((x) => x.t > d.scan - 10 * MIN && dist(t, x) <= RAYO_KM).length / 10, medido: null, motion: d.rumbo?.(t.lon, t.lat) ?? rumbo, topes: [t] });
  }
  // Los topes que tuvo cada una en los últimos 20 minutos. Si dos vecinas comparten los mismos, son la misma tormenta.
  const suyos = (c: (typeof cs)[number]) => new Set([...c.topes, ...d.topesAntes.filter((x) => x.min <= 21).flatMap(({ min, tops }) => { const p = antes(c, c.motion, min); return tops.filter((t) => dist(p, t) <= Math.max(ENCIMA_KM, c.r) + 4); })]);
  const js: { g: typeof cs; t: Set<Tope> }[] = [];
  for (const c of [...cs].sort((a, b) => b.perMin - a.perMin)) {
    const t = suyos(c), ya = t.size ? js.find((x) => dist(x.g[0], c) < MISMO_KM && x.t.size === t.size && [...t].every((y) => x.t.has(y))) : undefined;
    if (ya) ya.g.push(c);
    else js.push({ g: [c], t });
  }
  cs = js.map(({ g }) => (g.length < 2 ? g[0] : { ...unir(g, d.rayos, d.scan), medido: g.find((c) => c.medido)?.medido ?? null, topes: [...new Set(g.flatMap((c) => c.topes))] }));
  const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
  const resto = (yo: (typeof cs)[number]) => {
    const vs = cs.filter((c) => c !== yo && c.medido).map(({ medido: m }) => [m!.kmh * Math.sin((m!.heading * Math.PI) / 180), m!.kmh * Math.cos((m!.heading * Math.PI) / 180)]);
    if (vs.length < 3) return null;
    const x = med(vs.map((q) => q[0])), y = med(vs.map((q) => q[1]));
    return { kmh: Math.round(Math.hypot(x, y)), heading: Math.round((Math.atan2(x, y) * 180) / Math.PI + 360) % 360 };
  };
  return cs.map((c, i): SatStorm => {
    const otros = resto(c);
    const viejos = d.topesAntes.flatMap(({ min, tops }) => {
      const p = antes(c, c.motion, min), x = tops.filter((t) => dist(p, t) <= Math.max(ENCIMA_KM, c.r) + 4);
      return x.length ? [{ min, x }] : [];
    });
    const ot = c.topes.length ? c.topes : (viejos.find((v) => v.min <= 21)?.x ?? []), uv = c.topes.find((t) => t.uv)?.uv;
    const cerca = d.rayos.filter((x) => Math.abs(x.lat - c.lat) < 0.6 && dist(antes(c, c.motion, (d.scan - x.t) / MIN), x) <= Math.max(RAYO_KM, c.r)
      // Un rayo es de la celda que tiene más cerca: el salto de una no es de la vecina.
      && !cs.some((o) => o !== c && dist(antes(o, o.motion, (d.scan - x.t) / MIN), x) < dist(antes(c, c.motion, (d.scan - x.t) / MIN), x)));
    const rates = d.completos ? new Array<number>(BINS).fill(0) : null;
    if (rates) for (const x of cerca) rates[Math.min(BINS - 1, Math.max(0, Math.floor((x.t - (d.scan - BINS * BIN)) / BIN)))] += 0.5;
    const j = rates && lightningJump(rates, d.scan), jump = j && j.rate >= SALTO_MIN && d.scan - j.at <= 10 * MIN ? j : null;
    const frio = masFrio(d.ir, c, FRIO_KM, d.lab, d.c), prev = d.previa && masFrio(d.previa.ir, antes(c, c.motion, d.previa.min), FRIO_KM);
    const minK = Math.min(frio?.[1] ?? Infinity, ...c.topes.map((t) => t.btK));
    const veces = (c.topes.length ? 1 : 0) + viejos.length;
    const centros = c.topes.map((t) => Math.floor((g.n - t.lat) / g.step) * g.W + Math.floor((t.lon - g.w) / g.step)).filter((k) => d.lab[k] === d.c);
    return {
      ...s, id: s.id * 100 + i + 1, de: s.id, r: Math.round(c.r), lon: r3(c.lon), lat: r3(c.lat), cx: r3(c.lon), cy: r3(c.lat),
      perMin: Math.round(c.perMin * 10) / 10, flashes10: Math.round(c.perMin * 10), minC: Number.isFinite(minK) ? Math.round(minK - 273.15) : s.minC,
      rates, jumpOk: !!rates, jump: jump && { at: new Date(jump.at).toISOString(), rate: Math.round(jump.rate * 10) / 10 },
      ot: ot.length ? { n: ot.length, minC: Math.round(Math.min(...ot.map((t) => t.btK)) - 273.15), maxDiffK: Math.round(Math.max(...ot.map((t) => t.anvilK - t.btK)) * 10) / 10, ...(c.topes.length ? {} : { hace: Math.round(viejos[0].min) }), veces } : null,
      uv: uv ? { diffK: Math.round(uv.diffK), km: Math.round(uv.km) } : null,
      cool: frio && prev ? { dC: Math.round((frio[1] - prev[1]) * 10) / 10, minutes: Math.round(d.previa!.min) } : null,
      motion: c.motion, ...(c.medido ? { medido: c.medido } : c.motion ? { prestado: true } : {}), ...(otros ? { resto: otros } : {}), mega: null, big: false, hull: [], partes: undefined, tipo: undefined, pel: null,
      signals: [...(ot.length ? (['ot'] as const) : []), ...(uv ? (['uv'] as const) : []), ...(jump ? (['salto'] as const) : [])],
      topes: c.topes.map((t) => [r3(t.lon), r3(t.lat), Math.round(t.anvilK - t.btK)]),
      zonas: centros.length || frio ? zonasDe(d.ir, d.lab, d.c, centros.length ? centros : [frio![0]]) : [],
      place: d.lugar(c.lon, c.lat),
    };
  }).sort((a, b) => b.signals.length - a.signals.length || b.perMin - a.perMin).slice(0, MAX);
}
