/** Qué cae en cada celda con lluvia estimada: lluvia, nieve, aguanieve, graupel… (criterio en shared/tipo-precip.ts). */
import { RR_GRID } from '../../../shared/lluvia.ts';
import { ptypeOf, tipoEn, TW_GRAUPEL, TW_MEZCLA, type PrecipType } from '../../../shared/tipo-precip.ts';
import { ptypeAt, type IsoGrid } from '../gfs/index.ts';
import { BOX, NI, NJ, STEP } from '../modelos/region.ts';

/** Alrededor de cada rayo (±10 km de error) se marca su cuadro de 0,1° y los vecinos. */
const PASO = 0.1;

/** `bulbo`: bulbo húmedo (°C) de la grilla de los modelos. `perfil`: el del GFS si es de esa hora. */
export function tiposDe(g: Uint8Array, bulbo: Float32Array, perfil: IsoGrid | null, rayos: { lon: number; lat: number }[]): Uint8Array {
  const G = RR_GRID, out = new Uint8Array(G.W * G.H), w = Math.ceil(G.W * G.step / PASO), h = Math.ceil(G.H * G.step / PASO), ray = new Uint8Array(w * h);
  for (const r of rayos) {
    const i = Math.floor((r.lon - G.w) / PASO), j = Math.floor((G.n - r.lat) / PASO);
    for (let y = Math.max(0, j - 1); y <= Math.min(h - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(w - 1, i + 1); x++) ray[y * w + x] = 1;
  }
  // El perfil es de 1°: alcanza con preguntarlo una vez por casilla de los modelos.
  const perf = new Map<number, PrecipType | null>();
  const perfilEn = (k: number) => {
    if (!perf.has(k)) { const a = perfil && ptypeAt(perfil, BOX.west + (k % NI) * STEP, BOX.north - Math.floor(k / NI) * STEP); perf.set(k, a ? ptypeOf(a) : null); }
    return perf.get(k)!;
  };
  for (let j = 0; j < G.H; j++) {
    const y = (BOX.north - (G.n - (j + 0.5) * G.step)) / STEP, b = Math.floor(y), fy = y - b, jr = Math.floor(((j + 0.5) * G.step) / PASO) * w;
    if (b < 0 || b >= NJ - 1) continue;
    for (let i = 0; i < G.W; i++) {
      if (g[j * G.W + i] < 2) continue;
      const x = (G.w + (i + 0.5) * G.step - BOX.west) / STEP, a = Math.floor(x), fx = x - a, k = b * NI + a;
      const tw = (bulbo[k] * (1 - fx) + bulbo[k + 1] * fx) * (1 - fy) + (bulbo[k + NI] * (1 - fx) + bulbo[k + NI + 1] * fx) * fy;
      if (!(tw <= TW_GRAUPEL)) continue;
      out[j * G.W + i] = tipoEn(tw, tw <= TW_MEZCLA ? perfilEn(k + (fy >= 0.5 ? NI : 0) + (fx >= 0.5 ? 1 : 0)) : null, ray[jr + Math.floor(((i + 0.5) * G.step) / PASO)] === 1);
    }
  }
  return out;
}

/** Dónde hay cada tipo, para las referencias del mapa: [oeste, norte, qué tipos (un bit por cada uno)] de cada cuadro de 2°. */
export function zonasDe(t: Uint8Array): [number, number, number][] {
  const G = RR_GRID, L = Math.round(2 / G.step), n = new Map<number, number[]>();
  for (let j = 0; j < G.H; j++) for (let i = 0, k = j * G.W; i < G.W; i++, k++) if (t[k]) {
    const q = Math.floor(j / L) * 100 + Math.floor(i / L), c = n.get(q) ?? [0, 0, 0, 0, 0, 0];
    c[t[k]]++;
    n.set(q, c);
  }
  // Una o dos celdas sueltas no se ven: no hace falta nombrarlas.
  return [...n].flatMap(([q, c]) => { const m = c.reduce((a, v, b) => (v >= 4 ? a | (1 << b) : a), 0); return m ? [[G.w + (q % 100) * 2, G.n - Math.floor(q / 100) * 2, m] as [number, number, number]] : []; });
}
