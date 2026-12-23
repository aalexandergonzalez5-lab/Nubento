/** Grilla de la carta (0,5°, con los océanos de los dos lados: de ahí vienen los sistemas) y cuentas sobre ella. */
import type { GribField } from '../gfs/grib2.ts';

export const O = -100, S = -66, E = -25, NO = -10, PASO = 0.5;
export const NI = Math.round((E - O) / PASO) + 1, NJ = Math.round((NO - S) / PASO) + 1, N = NI * NJ;
export const lonDe = (i: number) => O + i * PASO;
export const latDe = (j: number) => NO - j * PASO;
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

/** Suavizado 1-2-1 en las dos direcciones, `n` veces (cada una suma ~40 km de radio, en cuadratura). */
export function suavizar(a: Float32Array, n: number): Float32Array {
  let x = Float32Array.from(a), y = new Float32Array(N);
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
      const c = j * NI + i;
      y[c] = (x[i ? c - 1 : c] + 2 * x[c] + x[i < NI - 1 ? c + 1 : c]) / 4;
    }
    for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
      const c = j * NI + i;
      x[c] = (y[j ? c - NI : c] + 2 * y[c] + y[j < NJ - 1 ? c + NI : c]) / 4;
    }
  }
  return x;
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

/** Valor interpolado en coordenadas de la grilla (columna, fila). */
export function en(a: Float32Array, x: number, y: number): number {
  const i = Math.min(NI - 2, Math.max(0, Math.floor(x))), j = Math.min(NJ - 2, Math.max(0, Math.floor(y))), fx = x - i, fy = y - j, c = j * NI + i;
  return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fy) + (a[c + NI] * (1 - fx) + a[c + NI + 1] * fx) * fy;
}

/** Líneas donde el campo vale `v` (marching squares), en coordenadas de la grilla. */
export function lineas(a: Float32Array, v: number): [number, number][][] {
  // Cada cruce de un borde tiene un número propio: los tramos se encadenan por ahí.
  const pt = new Map<number, [number, number]>(), sig = new Map<number, number[]>();
  const unir = (p: number, q: number) => {
    for (const [m, n] of [[p, q], [q, p]]) (sig.get(m) ?? sig.set(m, []).get(m)!).push(n);
  };
  const h = (i: number, j: number) => {
    const c = j * NI + i, k = c * 2;
    if (!pt.has(k)) pt.set(k, [i + (v - a[c]) / (a[c + 1] - a[c]), j]);
    return k;
  };
  const w = (i: number, j: number) => {
    const c = j * NI + i, k = c * 2 + 1;
    if (!pt.has(k)) pt.set(k, [i, j + (v - a[c]) / (a[c + NI] - a[c])]);
    return k;
  };
  for (let j = 0; j < NJ - 1; j++) for (let i = 0; i < NI - 1; i++) {
    const c = j * NI + i, A = a[c] >= v, B = a[c + 1] >= v, C = a[c + NI + 1] >= v, D = a[c + NI] >= v, e: number[] = [];
    if (A !== B) e.push(h(i, j));
    if (B !== C) e.push(w(i + 1, j));
    if (C !== D) e.push(h(i, j + 1));
    if (D !== A) e.push(w(i, j));
    if (e.length === 2) unir(e[0], e[1]);
    else if (e.length === 4) {
      const alto = (a[c] + a[c + 1] + a[c + NI] + a[c + NI + 1]) / 4 >= v;
      if (alto === A) (unir(e[0], e[1]), unir(e[2], e[3]));
      else (unir(e[3], e[0]), unir(e[1], e[2]));
    }
  }
  const out: [number, number][][] = [], visto = new Set<number>();
  const seguir = (k0: number) => {
    const l: [number, number][] = [];
    let k: number | undefined = k0;
    while (k !== undefined) {
      visto.add(k);
      l.push(pt.get(k)!);
      const s: number[] = sig.get(k)!;
      const n: number | undefined = s.find((x) => !visto.has(x));
      if (n === undefined && l.length > 2 && s.includes(k0)) l.push(l[0]);
      k = n;
    }
    if (l.length > 1) out.push(l);
  };
  for (const [k, s] of sig) if (s.length === 1 && !visto.has(k)) seguir(k);
  for (const k of sig.keys()) if (!visto.has(k)) seguir(k);
  return out;
}
