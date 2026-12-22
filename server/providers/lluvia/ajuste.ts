/**
 * Ajuste de la lluvia acumulada del satélite con lo que midieron los pluviómetros oficiales (24 h).
 *
 * El satélite solo ve las nubes: debajo de un sistema grande puede dar muchas veces más de lo que llovió. En cada lugar
 * se compara lo medido con lo estimado en las estaciones de alrededor (pesan más las cercanas) y se corrige por esa
 * proporción. Donde no hay estaciones cerca se usa la proporción de toda la región.
 */
import { RR_GRID } from '../../../shared/lluvia.ts';

/** Un pluviómetro oficial: mm medidos en las últimas 24 h. */
export interface Pluvio {
  lon: number;
  lat: number;
  mm: number;
}
/** Hasta dónde pesa una estación (km). Con 100, 200 y 400 km el error dio casi igual (docs/lluvia-satelite.md). */
const RADIO_KM = 200;
/** Con menos estaciones que estas no se ajusta (y el acumulado no se muestra): con las de un solo país saldría torcido. */
export const MIN_PLUVIOS = 60;
const TOPE = 1.5;
/** Peso de la proporción de toda la región, en mm estimados. */
const PREVIO_MM = 20;
/** Un nudo del campo cada tantas celdas (0,2°): cambia despacio. */
const PASO = 10;

export interface Ajuste {
  n: number;
  /** Por cuánto hay que multiplicar lo estimado en ese punto. */
  en: (lon: number, lat: number) => number;
}

/** `estimado`: mm del satélite en 24 h (promedio de unos 10 km), o null si no hay dato. */
export function ajustar(pluvios: Pluvio[], estimado: (lon: number, lat: number) => number | null): Ajuste | null {
  const P = pluvios.flatMap((p) => {
    const s = estimado(p.lon, p.lat);
    return s === null || !(p.mm >= 0) ? [] : [{ ...p, s, cos: Math.cos((p.lat * Math.PI) / 180) }];
  });
  const medido = P.reduce((a, p) => a + p.mm, 0), sat = P.reduce((a, p) => a + p.s, 0);
  if (P.length < MIN_PLUVIOS) return null;
  const region = sat > PREVIO_MM ? Math.min(TOPE, medido / sat) : 1;
  return {
    n: P.length,
    en: (lon, lat) => {
      let a = region * PREVIO_MM, b = PREVIO_MM;
      for (const p of P) {
        const x = (p.lon - lon) * 111.2 * p.cos, y = (p.lat - lat) * 111.2, w = Math.exp(-(x * x + y * y) / (RADIO_KM * RADIO_KM));
        a += w * p.mm;
        b += w * p.s;
      }
      return Math.min(TOPE, a / b);
    },
  };
}

/** El campo de factores para toda la grilla: se calcula en nudos y se interpola. Devuelve una fila por vez. */
export function campo(a: Ajuste): { fila: (j: number, out: Float32Array) => void; en: (lon: number, lat: number) => number } {
  const G = RR_GRID, nx = Math.ceil(G.W / PASO) + 1, ny = Math.ceil(G.H / PASO) + 1;
  const f = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f[j * nx + i] = a.en(G.w + i * PASO * G.step, G.n - j * PASO * G.step);
  const val = (x: number, y: number) => {
    const i = Math.max(0, Math.min(nx - 2, Math.floor(x))), j = Math.max(0, Math.min(ny - 2, Math.floor(y))), u = Math.min(1, Math.max(0, x - i)), v = Math.min(1, Math.max(0, y - j)), k = j * nx + i;
    return (f[k] * (1 - u) + f[k + 1] * u) * (1 - v) + (f[k + nx] * (1 - u) + f[k + nx + 1] * u) * v;
  };
  return {
    fila: (j, out) => {
      for (let i = 0; i < G.W; i++) out[i] = val((i + 0.5) / PASO, (j + 0.5) / PASO);
    },
    en: (lon, lat) => val((lon - G.w) / G.step / PASO, (G.n - lat) / G.step / PASO),
  };
}
