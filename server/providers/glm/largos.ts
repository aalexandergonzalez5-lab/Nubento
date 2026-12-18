/**
 * Rayos largos y megarrayos con los "pedazos" (groups) del GLM del GOES-19.
 *
 * Definición: un **megarrayo** es un rayo que recorre al menos **100 km** en horizontal (Glosario de Meteorología de
 * la AMS, «Megaflash»: "A continuous mesoscale lightning flash with a horizontal path length of approximately 100 km
 * or greater"; el mismo umbral usan Lyons y otros 2020 y el comité de extremos de la OMM).
 *
 * Largo: la **mayor distancia sobre la Tierra entre dos pedazos del mismo rayo** (la OMM mide así sus récords: "maximum
 * great circle distance"). Duración: del primer al último pedazo.
 *
 * El procesamiento operativo del GLM (LCFA) corta los rayos complejos: como mucho **101 pedazos por rayo**; si se pasa,
 * termina el rayo y empieza otro con lo que sigue (Peterson, Rudlosky y Zhang 2020, JGR Atmospheres 125, sección 2.3:
 * "large groups and complex flashes observed by GLM will be artificially split into multiple clusters"). Como hicieron
 * ellos, se vuelven a unir con la misma regla con que el GLM arma los rayos: pedazos a **16,5 km y 330 ms** o menos
 * (sección 2.2.2: "For GLM flashes, Axy = 16.5 km and At = 330 ms").
 *
 * Comprobado con el 18/12/2026 12:39 UTC (Entre Ríos): 13 rayos del LCFA de 101 pedazos o menos forman uno solo de
 * 169,6 km y 4,2 s, que es el que listan otros visores con el mismo dato.
 *
 * El sensor tiene píxeles de 8–9 km (hasta 14 km en el borde; Goodman y otros 2013): el largo es aproximado (± unos km).
 */
import type { Groups } from './parse.ts';

export const MEGA_KM = 100;
export const JOIN_KM = 16.5;
export const JOIN_MS = 330;
/** Puntos que se mandan para dibujar un rayo (los demás se resumen). */
const MAX_PATH = 160;

const R_KM = 6371;
const RAD = Math.PI / 180;

export function gcKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dl = (lat2 - lat1) * RAD, dn = (lon2 - lon1) * RAD;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dn / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface LongFlash {
  /** Inicio y fin (ms). */
  t0: number;
  t1: number;
  km: number;
  /** Los dos pedazos más alejados (lon, lat). */
  a: [number, number];
  b: [number, number];
  /** Centro (promedio de los pedazos). */
  lon: number;
  lat: number;
  groups: number;
  /** Rayos del LCFA que se unieron. */
  parts: number;
  /** Puntos (lon, lat, segundos desde el inicio) y las uniones entre ellos (árbol más corto: forma del rayo). */
  pts: [number, number, number][];
  edges: [number, number][];
}

/** Pedazos de varios archivos, con la clave del rayo (archivo + flash_id). */
export interface GroupSet {
  key: string;
  g: Groups;
}

/**
 * Une los pedazos en rayos (16,5 km y 330 ms) y devuelve los que miden al menos `minKm`, del más largo al más corto.
 */
export function longFlashes(sets: GroupSet[], minKm = 50): LongFlash[] {
  // Todos los pedazos en arreglos planos, ordenados por tiempo.
  let n = 0;
  for (const s of sets) n += s.g.t.length;
  const T = new Float64Array(n), LA = new Float32Array(n), LO = new Float32Array(n), F = new Int32Array(n);
  const flashIds = new Map<string, number>();
  let k = 0;
  for (const s of sets) {
    const g = s.g;
    for (let i = 0; i < g.t.length; i++, k++) {
      T[k] = g.t[i];
      LA[k] = g.lat[i];
      LO[k] = g.lon[i];
      const key = `${s.key}:${g.fid[i]}`;
      let id = flashIds.get(key);
      if (id === undefined) flashIds.set(key, (id = flashIds.size));
      F[k] = id;
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => T[a] - T[b]);
  const parent = Int32Array.from({ length: flashIds.size }, (_, i) => i);
  const find = (x: number) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  // Ventana de 330 ms; distancia rápida (plana) para la unión: a 16,5 km la diferencia con la esférica es despreciable.
  const kmLat = 111.2;
  let lo = 0;
  for (let ii = 0; ii < n; ii++) {
    const i = order[ii];
    while (T[order[lo]] < T[i] - JOIN_MS) lo++;
    const cos = Math.cos(LA[i] * RAD);
    for (let jj = lo; jj < ii; jj++) {
      const j = order[jj];
      const dy = (LA[j] - LA[i]) * kmLat;
      if (dy > JOIN_KM || dy < -JOIN_KM) continue;
      const dx = (LO[j] - LO[i]) * kmLat * cos;
      if (dx * dx + dy * dy > JOIN_KM * JOIN_KM) continue;
      const a = find(F[i]), b = find(F[j]);
      if (a !== b) parent[a] = b;
    }
  }
  // Pedazos de cada rayo unido.
  const members = new Map<number, number[]>();
  for (const i of order) {
    const r = find(F[i]);
    let m = members.get(r);
    if (!m) members.set(r, (m = []));
    m.push(i);
  }
  const partsOf = new Map<number, Set<number>>();
  for (let f = 0; f < flashIds.size; f++) {
    const r = find(f);
    let s = partsOf.get(r);
    if (!s) partsOf.set(r, (s = new Set()));
    s.add(f);
  }
  const out: LongFlash[] = [];
  for (const [r, m] of members) {
    if (m.length < 2) continue;
    // Caja rápida: si ni la diagonal llega al mínimo, no hace falta medir.
    let s = 90, no = -90, w = 180, e = -180;
    for (const i of m) {
      if (LA[i] < s) s = LA[i];
      if (LA[i] > no) no = LA[i];
      if (LO[i] < w) w = LO[i];
      if (LO[i] > e) e = LO[i];
    }
    if (gcKm(s, w, no, e) < minKm) continue;
    const [ia, ib, km] = farthest(m, LA, LO);
    if (km < minKm) continue;
    let sx = 0, sy = 0;
    for (const i of m) {
      sx += LO[i];
      sy += LA[i];
    }
    const t0 = T[m[0]], t1 = T[m[m.length - 1]];
    const path = shape(m, T, LA, LO, t0);
    out.push({
      t0,
      t1,
      km: Math.round(km * 10) / 10,
      a: [round3(LO[ia]), round3(LA[ia])],
      b: [round3(LO[ib]), round3(LA[ib])],
      lon: round3(sx / m.length),
      lat: round3(sy / m.length),
      groups: m.length,
      parts: partsOf.get(r)!.size,
      ...path,
    });
  }
  return out.sort((x, y) => y.km - x.km);
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Los dos pedazos más alejados: envolvente convexa (en km planos) y luego la distancia esférica entre sus vértices. */
function farthest(m: number[], LA: Float32Array, LO: Float32Array): [number, number, number] {
  const lat0 = LA[m[0]], cos = Math.cos(lat0 * RAD);
  const P = m.map((i) => ({ i, x: LO[i] * cos, y: LA[i] as number })).sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: typeof P = [], upper: typeof P = [];
  for (const p of P) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let q = P.length - 1; q >= 0; q--) {
    const p = P[q];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  const H = hull.length ? hull : P;
  let best: [number, number, number] = [m[0], m[0], 0];
  for (let a = 0; a < H.length; a++)
    for (let b = a + 1; b < H.length; b++) {
      const d = gcKm(LA[H[a].i], LO[H[a].i], LA[H[b].i], LO[H[b].i]);
      if (d > best[2]) best = [H[a].i, H[b].i, d];
    }
  return best;
}

/**
 * Forma del rayo para dibujar: hasta MAX_PATH pedazos (repartidos en el tiempo) unidos por el árbol más corto
 * (Prim). Es una forma aproximada del recorrido, no el canal exacto: el GLM ve la luz, no el canal.
 */
function shape(m: number[], T: Float64Array, LA: Float32Array, LO: Float32Array, t0: number): { pts: [number, number, number][]; edges: [number, number][] } {
  const sel = m.length <= MAX_PATH ? m : Array.from({ length: MAX_PATH }, (_, q) => m[Math.floor((q * (m.length - 1)) / (MAX_PATH - 1))]);
  const cos = Math.cos(LA[sel[0]] * RAD);
  const n = sel.length;
  const inTree = new Uint8Array(n), dist = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1);
  dist[0] = 0;
  const edges: [number, number][] = [];
  for (let it = 0; it < n; it++) {
    let u = -1;
    for (let v = 0; v < n; v++) if (!inTree[v] && (u < 0 || dist[v] < dist[u])) u = v;
    inTree[u] = 1;
    if (from[u] >= 0) edges.push([from[u], u]);
    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      const dx = (LO[sel[v]] - LO[sel[u]]) * cos, dy = LA[sel[v]] - LA[sel[u]];
      const d = dx * dx + dy * dy;
      if (d < dist[v]) {
        dist[v] = d;
        from[v] = u;
      }
    }
  }
  return { pts: sel.map((i) => [round3(LO[i]), round3(LA[i]), Math.round((T[i] - t0) / 10) / 100] as [number, number, number]), edges };
}
