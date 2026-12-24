/**
 * Cada nube en su lugar y a su hora. El satélite está sobre el ecuador (75,2° O) y mira a la Argentina de costado: una nube de 12 km
 * de alto se ve unos 10 a 14 km corrida hacia el lado contrario. Los rayos del GLM ya vienen corregidos por NOAA, así que sin esto
 * quedan fuera de su tormenta. Y como el disco se barre de norte a sur en 10 minutos, a esta zona le toca hacia el minuto 7 y medio.
 * Medido con 20 imágenes y ~8.500 rayos: docs/rayos-y-nubes.md.
 */
import { SAT_GRID, satTemp, type GridSpec } from './satelite.ts';

const RAD = Math.PI / 180, KM = 111.32, LON0 = -75.2;
/** De que empieza el disco completo a que se barre esta zona (a 33° S; de 22 a 55° S va de 7 a 9 min). */
export const BARRIDO_MS = 7.5 * 60_000;

/** Corrimiento en grados por cada km de altura del tope: hacia dónde se ve la nube respecto de donde está. */
export function paralaje(lon: number, lat: number): [number, number] {
  const la = lat * RAD, lo = (lon - LON0) * RAD, R = 6371, sat = 42_164;
  const up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], v = [sat - up[0] * R, -up[1] * R, -up[2] * R];
  const n = Math.hypot(...v), cz = (v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) / n;
  const este = (-v[0] * Math.sin(lo) + v[1] * Math.cos(lo)) / n, norte = (-v[0] * Math.sin(la) * Math.cos(lo) - v[1] * Math.sin(la) * Math.sin(lo) + v[2] * Math.cos(la)) / n;
  return [-este / cz / (KM * Math.cos(la)), -norte / cz / KM];
}

/** Altura aproximada de un tope (km) por su temperatura: 6,5 °C por km desde el suelo. */
export const alturaDe = (k: number): number => Math.min(16, Math.max(0, (285 - k) / 6.5));

const ALTO = Float32Array.from({ length: 256 }, (_, c) => (c ? alturaDe(satTemp(c)) : 0));
/** El corrimiento cambia despacio: uno cada 16 celdas alcanza (menos de 0,1 km de error). En celdas por km, este y sur. */
const CADA = 16;
const tablas = new Map<GridSpec, Float32Array>();
function corr(G: GridSpec): Float32Array {
  let t = tablas.get(G);
  if (t) return t;
  const w = Math.ceil(G.W / CADA), h = Math.ceil(G.H / CADA);
  tablas.set(G, (t = new Float32Array(w * h * 2)));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.set(paralaje(G.w + (i + 0.5) * CADA * G.step, G.n - (j + 0.5) * CADA * G.step).map((v, k) => (k ? -v : v) / G.step), (j * w + i) * 2);
  return t;
}

const PASO = 0.5;
/**
 * Para cada lugar, la celda de la imagen que lo muestra: de arriba hacia abajo, la primera nube que está justo encima. Si una nube
 * alta lo tapa de costado, va lo que se ve al lado de ella. `alto`: km del tope en cada celda.
 */
export function origenes(G: GridSpec, alto: Float32Array): Int32Array {
  const { W, H } = G, P = corr(G), pw = Math.ceil(W / CADA), out = Int32Array.from({ length: W * H }, (_, k) => k), B = 8, bw = Math.ceil(W / B), bh = Math.ceil(H / B);
  // Lo más alto de cada cuadrado: donde no hay nada alto cerca, no se busca.
  const max = new Float32Array(bw * bh);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const b = ((j / B) | 0) * bw + ((i / B) | 0), h = alto[j * W + i]; if (h > max[b]) max[b] = h; }
  for (let bj = 0; bj < bh; bj++) for (let bi = 0; bi < bw; bi++) {
    let top = 0;
    for (let y = Math.max(0, bj - 2); y <= Math.min(bh - 1, bj + 2); y++) for (let x = Math.max(0, bi - 2); x <= Math.min(bw - 1, bi + 2); x++) top = Math.max(top, max[y * bw + x]);
    if (top < 1) continue;
    const desde = Math.ceil(top / PASO) * PASO + PASO;
    for (let j = bj * B; j < Math.min(H, (bj + 1) * B); j++) for (let i = bi * B; i < Math.min(W, (bi + 1) * B); i++) {
      const p = (((j / CADA) | 0) * pw + ((i / CADA) | 0)) * 2, dx = P[p], dy = P[p + 1];
      let ant = -1;
      for (let h = desde; h >= 0; h -= PASO) {
        const x = Math.round(i + dx * h), y = Math.round(j + dy * h);
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const q = y * W + x, z = alto[q];
        if (z < h) { ant = q; continue; }
        // Entró de golpe en una nube mucho más alta: esa está en otro lado y tapa a esta.
        out[j * W + i] = ant >= 0 && z > h + 1.5 ? ant : q;
        break;
      }
    }
  }
  return out;
}

/** El infrarrojo (satCode en SAT_GRID) visto derecho desde arriba. No inventa temperaturas: elige celdas. */
export function derecho(ir: Uint8Array): Uint8Array {
  const o = origenes(SAT_GRID, Float32Array.from(ir, (c) => ALTO[c])), out = new Uint8Array(ir.length);
  for (let k = 0; k < out.length; k++) out[k] = ir[o[k]];
  return out;
}

/** Otra imagen del mismo momento (visible, vapor) corrida igual. `ir`: el infrarrojo ya derecho, que dice la altura en cada lugar. */
export function derechoCon(a: Uint8Array, g: GridSpec, ir: Uint8Array): Uint8Array {
  const { W } = SAT_GRID, P = corr(SAT_GRID), pw = Math.ceil(W / CADA), f = Math.round(SAT_GRID.step / g.step), out = new Uint8Array(a.length);
  for (let j = 0; j < g.H; j++) for (let i = 0; i < g.W; i++) {
    const I = (i / f) | 0, J = (j / f) | 0, p = (((J / CADA) | 0) * pw + ((I / CADA) | 0)) * 2, h = ALTO[ir[J * W + I]] * f;
    const x = Math.min(g.W - 1, Math.max(0, Math.round(i + P[p] * h))), y = Math.min(g.H - 1, Math.max(0, Math.round(j + P[p + 1] * h)));
    out[j * g.W + i] = a[y * g.W + x];
  }
  return out;
}
