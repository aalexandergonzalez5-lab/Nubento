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
/**
 * Criterio de Nubento, medido el 24/12/2026 en 23 megarrayos (31.025 pedazos): dentro de un mismo rayo del LCFA, el 99 % de la luz nueva
 * aparece a menos de 38 km de la que ya había, y el 97,5 % a menos de 22. Más lejos que lo primero se lo toma como otro rayo; entre las
 * dos cosas queda en duda.
 */
export const APARTE_KM = 38;
export const DUDA_KM = 22;
/** Puntos que se mandan para dibujar un rayo (los demás se resumen). */
const MAX_PATH = 400;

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
  /** Cayó pegado a otro a la vez: lo que medirían si fueran uno solo (km). */
  junto?: number;
  /** Algún pedazo arrancó lejos de los demás: a cuánto (km). */
  salto?: number;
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
  const out: LongFlash[] = [];
  for (const todos of members.values()) {
    if (todos.length < 2 || !puede(todos, LA, LO, minKm)) continue;
    const suyos = separar(todos, F, LA, LO), junto = suyos.length > 1 ? farthest(todos, LA, LO)[2] : 0;
    for (const { m, salto } of suyos) {
      if (m.length < 2 || !puede(m, LA, LO, minKm)) continue;
      const [ia, ib, km] = farthest(m, LA, LO);
      if (km < minKm) continue;
      let sx = 0, sy = 0;
      const partes = new Set<number>();
      for (const i of m) {
        sx += LO[i];
        sy += LA[i];
        partes.add(F[i]);
      }
      const t0 = T[m[0]], t1 = T[m[m.length - 1]];
      out.push({
        t0,
        t1,
        km: Math.round(km * 10) / 10,
        a: [round3(LO[ia]), round3(LA[ia])],
        b: [round3(LO[ib]), round3(LA[ib])],
        lon: round3(sx / m.length),
        lat: round3(sy / m.length),
        groups: m.length,
        parts: partes.size,
        // Un vecino que casi no cambia el largo no es una duda.
        ...(junto > km * 1.1 ? { junto: Math.round(junto) } : {}),
        ...(salto > DUDA_KM ? { salto: Math.round(salto) } : {}),
        ...shape(m, T, LA, LO, t0),
      });
    }
  }
  return out.sort((x, y) => y.km - x.km);
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** ¿Puede llegar a `min` km? Si ni la diagonal de su caja llega, no hace falta medirlo. */
function puede(m: number[], LA: Float32Array, LO: Float32Array, min: number): boolean {
  let s = 90, n = -90, w = 180, e = -180;
  for (const i of m) {
    if (LA[i] < s) s = LA[i];
    if (LA[i] > n) n = LA[i];
    if (LO[i] < w) w = LO[i];
    if (LO[i] > e) e = LO[i];
  }
  return gcKm(s, w, n, e) >= min;
}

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
 * ¿Es un solo rayo? La regla de unión junta también a dos que caen cerca a la vez. Cada rayo del LCFA que lo forma tiene que haber
 * arrancado cerca de lo que ya se había iluminado; si arrancó a más de APARTE_KM es otro rayo, y lo que sigue se queda con el que tiene
 * más cerca. Devuelve los pedazos de cada uno y el salto más grande que quedó adentro (km).
 */
function separar(m: number[], F: Int32Array, LA: Float32Array, LO: Float32Array): { m: number[]; salto: number }[] {
  const de = new Map<number, number>(), saltos: number[] = [], cos = Math.cos(LA[m[0]] * RAD);
  for (let q = 0; q < m.length; q++) {
    const i = m[q];
    if (de.has(F[i])) continue;
    let d = Infinity, cerca = -1;
    for (let b = 0; b < q; b++) {
      const j = m[b], dx = (LO[i] - LO[j]) * 111.2 * cos, dy = (LA[i] - LA[j]) * 111.2, x = dx * dx + dy * dy;
      if (x < d) (d = x), (cerca = j);
    }
    d = Math.sqrt(d);
    if (cerca < 0 || d > APARTE_KM) de.set(F[i], saltos.push(0) - 1);
    else {
      const k = de.get(F[cerca])!;
      de.set(F[i], k);
      saltos[k] = Math.max(saltos[k], d);
    }
  }
  const out = saltos.map((salto) => ({ m: [] as number[], salto }));
  for (const i of m) out[de.get(F[i])!].m.push(i);
  return out;
}

/**
 * Forma del rayo para dibujar: los pedazos se juntan por cuadros de unos 8 km (el píxel del sensor), cada uno con la hora en que se
 * iluminó por primera vez, y se unen por el árbol más corto (Prim). Es una forma aproximada del recorrido, no el canal exacto: el GLM
 * ve la luz, no el canal. Una unión de más de HUECO_KM (shared/rayos.ts) es un tramo sin luz en el medio.
 */
function shape(m: number[], T: Float64Array, LA: Float32Array, LO: Float32Array, t0: number): { pts: [number, number, number][]; edges: [number, number][] } {
  const cos = Math.cos(LA[m[0]] * RAD);
  let P: { t: number; x: number; y: number; n: number }[] = [];
  for (let paso = 8; ; paso *= 1.25) {
    const c = new Map<string, (typeof P)[number]>();
    for (const i of m) {
      const k = `${Math.round((LA[i] * 111.2) / paso)}|${Math.round((LO[i] * 111.2 * cos) / paso)}`, o = c.get(k);
      if (o) (o.x += LO[i]), (o.y += LA[i]), o.n++;
      else c.set(k, { t: T[i], x: LO[i], y: LA[i], n: 1 });
    }
    P = [...c.values()];
    if (P.length <= MAX_PATH) break;
  }
  for (const p of P) (p.x /= p.n), (p.y /= p.n);
  const n = P.length;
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
      const dx = (P[v].x - P[u].x) * cos, dy = P[v].y - P[u].y;
      const d = dx * dx + dy * dy;
      if (d < dist[v]) {
        dist[v] = d;
        from[v] = u;
      }
    }
  }
  return { pts: P.map((p) => [round3(p.x), round3(p.y), Math.round((p.t - t0) / 10) / 100] as [number, number, number]), edges };
}
