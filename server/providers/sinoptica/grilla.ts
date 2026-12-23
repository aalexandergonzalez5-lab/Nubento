/** Grilla de la carta (0,5°, con los océanos de los dos lados: de ahí vienen los sistemas) y cuentas sobre ella. */
import type { GribField } from '../gfs/grib2.ts';
import { latDe, lonDe, N, NI, NJ, PASO, S } from '../../../shared/grilla.ts';
export * from '../../../shared/grilla.ts';

/** Un paso de la grilla en metros. */
const DY = 111_320 * PASO;
const DX = Float64Array.from({ length: NJ }, (_, j) => DY * Math.cos((latDe(j) * Math.PI) / 180));

/** Cuántos puntos del principio del GRIB (de norte a sur) hacen falta. */
export const limite = (g: Omit<GribField, 'values'>) => (g.northToSouth && g.dj > 0 ? Math.min(g.nj, Math.floor((g.la1 - S) / g.dj) + 2) * g.ni : g.ni * g.nj);

/** Pasa un campo lat/lon regular de 0,25° (o más fino) a la grilla: el punto que coincide. */
export function tomar(f: GribField): Float32Array {
  const out = new Float32Array(N);
  for (let j = 0; j < NJ; j++) {
    const y = Math.round((f.northToSouth ? f.la1 - latDe(j) : latDe(j) - f.la1) / f.dj);
    for (let i = 0; i < NI; i++) out[j * NI + i] = f.values[y * f.ni + (Math.round(((((lonDe(i) - f.lo1) % 360) + 360) % 360) / f.di) % f.ni)];
  }
  return out;
}

/** Derivadas hacia el este y hacia el norte (por metro). */
export function gradiente(a: Float32Array): [Float32Array, Float32Array] {
  const gx = new Float32Array(N), gy = new Float32Array(N);
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
    const c = j * NI + i, i0 = Math.max(0, i - 1), i1 = Math.min(NI - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(NJ - 1, j + 1);
    gx[c] = (a[j * NI + i1] - a[j * NI + i0]) / ((i1 - i0) * DX[j]);
    gy[c] = (a[j0 * NI + i] - a[j1 * NI + i]) / ((j1 - j0) * DY);
  }
  return [gx, gy];
}

