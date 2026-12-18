/** Grilla común de Nubento para los modelos: cada 0,25° de 15° S a 60° S y de 80° O a 45° O. */
import type { GribField } from '../gfs/grib2.ts';

export const BOX = { north: -15, south: -60, west: -80, east: -45 };
export const STEP = 0.25;
export const NJ = Math.round((BOX.north - BOX.south) / STEP) + 1;
export const NI = Math.round((BOX.east - BOX.west) / STEP) + 1;
export const N = NI * NJ;

export const latOf = (j: number) => BOX.north - j * STEP;
export const lonOf = (i: number) => BOX.west + i * STEP;

/** Índice del punto de la grilla más cercano (o -1 si queda afuera). */
export function cellOf(lon: number, lat: number): number {
  const i = Math.round((lon - BOX.west) / STEP), j = Math.round((BOX.north - lat) / STEP);
  return i < 0 || j < 0 || i >= NI || j >= NJ ? -1 : j * NI + i;
}

/**
 * Cuántos puntos del principio de una grilla regular (de norte a sur) alcanzan para la zona: hasta la fila que
 * queda al sur del borde sur, más una de margen. En otras grillas, todos.
 */
export function regionLimit(g: Omit<GribField, 'values'>): number {
  if (!g.northToSouth || !(g.dj > 0) || g.nj < 2) return g.ni * g.nj;
  const rows = Math.floor((g.la1 - BOX.south) / g.dj) + 3;
  return Math.min(g.nj, Math.max(0, rows)) * g.ni;
}

/** Pasa un campo de grilla lat/lon regular (de cualquier modelo) a la grilla común, interpolando bilineal. */
export function sampleRegular(f: GribField): Float32Array {
  const out = new Float32Array(N);
  const v = f.values;
  for (let j = 0; j < NJ; j++) {
    const lat = latOf(j);
    const y = f.northToSouth ? (f.la1 - lat) / f.dj : (lat - f.la1) / f.dj;
    const y0 = Math.max(0, Math.min(f.nj - 2, Math.floor(y)));
    const fy = Math.min(1, Math.max(0, y - y0));
    for (let i = 0; i < NI; i++) {
      let x = ((((lonOf(i) - f.lo1) % 360) + 360) % 360) / f.di;
      const x0 = Math.floor(x);
      const x1 = (x0 + 1) % f.ni;
      x -= x0;
      const a = v[y0 * f.ni + x0], b = v[y0 * f.ni + x1], c = v[(y0 + 1) * f.ni + x0], d = v[(y0 + 1) * f.ni + x1];
      out[j * NI + i] = (a * (1 - x) + b * x) * (1 - fy) + (c * (1 - x) + d * x) * fy;
    }
  }
  return out;
}

/** Pasa un campo de puntos sueltos (ICON) a la grilla común con el punto del modelo más cercano a cada uno. */
export function sampleIndex(values: Float32Array, idx: Int32Array): Float32Array {
  const out = new Float32Array(N);
  for (let k = 0; k < N; k++) out[k] = idx[k] >= 0 ? values[idx[k]] : NaN;
  return out;
}

/**
 * Para cada punto de la grilla común, la celda del ICON más cercana (las celdas son triángulos de ~13 km).
 * `clat`/`clon`: centros de las celdas en grados.
 */
export function nearestIndex(clat: Float32Array, clon: Float32Array): Int32Array {
  const pad = 0.5;
  // Cubetas de 0,25° con las celdas que caen en la zona.
  const buckets = new Map<number, number[]>();
  for (let c = 0; c < clat.length; c++) {
    const la = clat[c], lo = clon[c] > 180 ? clon[c] - 360 : clon[c];
    if (la > BOX.north + pad || la < BOX.south - pad || lo < BOX.west - pad || lo > BOX.east + pad) continue;
    const key = Math.floor((la + 90) / STEP) * 2000 + Math.floor((lo + 180) / STEP);
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = []));
    b.push(c);
  }
  const idx = new Int32Array(N).fill(-1);
  for (let j = 0; j < NJ; j++) {
    const lat = latOf(j), cos = Math.cos((lat * Math.PI) / 180);
    for (let i = 0; i < NI; i++) {
      const lon = lonOf(i);
      const by = Math.floor((lat + 90) / STEP), bx = Math.floor((lon + 180) / STEP);
      let best = -1, bd = Infinity;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          for (const c of buckets.get((by + dy) * 2000 + bx + dx) ?? []) {
            const lo = clon[c] > 180 ? clon[c] - 360 : clon[c];
            const d = (clat[c] - lat) ** 2 + ((lo - lon) * cos) ** 2;
            if (d < bd) (bd = d), (best = c);
          }
      idx[j * NI + i] = best;
    }
  }
  return idx;
}
