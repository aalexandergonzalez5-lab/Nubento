/** Líneas de corriente del chorro: por dónde va el viento fuerte de la altura, sin que una línea pise a otra. */
import { lonDe, latDe, N, NI, NJ, NO, O, PASO } from '../../shared/grilla.ts';

export interface Tramo {
  /** km/h, de 20 en 20: da el grosor. */
  s: number;
  p: [number, number][];
}
export interface Corriente {
  tramos: Tramo[];
  /** Puntas de flecha: lugar y hacia dónde va (°). */
  puntas: { p: [number, number]; r: number; s: number }[];
  /** Los núcleos: donde sopla más fuerte. */
  nucleos: { p: [number, number]; kmh: number }[];
}
const AVANCE = 0.6;

/** `v` en km/h, `u` y `w` hacia el este y el norte. `sep`: celdas entre líneas; desde `min` km/h se dibuja. */
export function corriente(v: Float32Array, u: Float32Array, w: Float32Array, sep: number, min: number, minNucleo = 180): Corriente {
  const out: Corriente = { tramos: [], puntas: [], nucleos: [] }, lejos = new Uint8Array(N), cerca = new Uint8Array(N);
  const leer = (a: Float32Array, x: number, y: number) => {
    const i = Math.min(NI - 2, Math.floor(x)), j = Math.min(NJ - 2, Math.floor(y)), dx = x - i, dy = y - j, q = j * NI + i;
    return (a[q] * (1 - dx) + a[q + 1] * dx) * (1 - dy) + (a[q + NI] * (1 - dx) + a[q + NI + 1] * dx) * dy;
  };
  const dentro = (x: number, y: number) => x >= 0 && y >= 0 && x <= NI - 1 && y <= NJ - 1;
  const marcar = (m: Uint8Array, x: number, y: number, r: number) => {
    for (let j = Math.max(0, Math.ceil(y - r)); j <= Math.min(NJ - 1, y + r); j++) for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(NI - 1, x + r); i++) if ((i - x) ** 2 + (j - y) ** 2 <= r * r) m[j * NI + i] = 1;
  };
  /** Dirección en la grilla: las celdas son más angostas hacia el polo. */
  const rumbo = (x: number, y: number): [number, number] | null => {
    const a = leer(u, x, y) / Math.cos(((NO - y * PASO) * Math.PI) / 180), b = -leer(w, x, y), h = Math.hypot(a, b);
    return h > 0 ? [(a / h) * AVANCE, (b / h) * AVANCE] : null;
  };
  const lado = (x0: number, y0: number, sentido: 1 | -1) => {
    const p: [number, number][] = [];
    for (let x = x0, y = y0, k = 0; k < 400; k++) {
      const a = rumbo(x, y), b = a && dentro(x + (sentido * a[0]) / 2, y + (sentido * a[1]) / 2) ? rumbo(x + (sentido * a[0]) / 2, y + (sentido * a[1]) / 2) : null;
      if (!b) break;
      x += sentido * b[0];
      y += sentido * b[1];
      if (!dentro(x, y) || !(leer(v, x, y) >= min) || cerca[Math.round(y) * NI + Math.round(x)]) break;
      p.push([x, y]);
    }
    return p;
  };
  const orden: number[] = [];
  for (let j = 0; j < NJ; j += 2) for (let i = 0; i < NI; i += 2) if (v[j * NI + i] >= min) orden.push(j * NI + i);
  orden.sort((a, b) => v[b] - v[a]);

  for (const q of orden) {
    if (v[q] < minNucleo || out.nucleos.length >= 4) break;
    const i = q % NI, j = (q - i) / NI, p: [number, number] = [lonDe(i), latDe(j)];
    // Pegado al borde no se sabe si el máximo está ahí o sigue afuera.
    if (i < 6 || j < 6 || i > NI - 7 || j > NJ - 7) continue;
    if (out.nucleos.every((n) => Math.hypot((n.p[0] - p[0]) * 0.8, n.p[1] - p[1]) > 14)) out.nucleos.push({ p, kmh: Math.round(v[q] / 5) * 5 });
  }

  const cada = Math.max(8, Math.round((sep * 3.2) / AVANCE));
  for (const q of orden) {
    if (lejos[q]) continue;
    const i = q % NI, j = (q - i) / NI, l = [...lado(i, j, -1).reverse(), [i, j] as [number, number], ...lado(i, j, 1)];
    if (l.length * AVANCE < sep * 1.6) continue;
    for (const [x, y] of l) (marcar(lejos, x, y, sep), marcar(cerca, x, y, sep * 0.55));
    const geo = ([x, y]: [number, number]): [number, number] => [Math.round((O + x * PASO) * 100) / 100, Math.round((NO - y * PASO) * 100) / 100];
    const s = l.map(([x, y]) => Math.floor(leer(v, x, y) / 20) * 20);
    for (let a = 0, k = 1; k <= l.length; k++) if (k === l.length || s[k] !== s[a]) {
      // Cada tramo termina donde empieza el que sigue: no quedan cortes.
      const p = l.slice(a, k + 1).map(geo);
      if (p.length > 1) out.tramos.push({ s: s[a], p });
      a = k;
    }
    for (let k = Math.min(cada >> 1, l.length - 2); k < l.length - 1; k += cada) {
      const [x, y] = l[k];
      out.puntas.push({ p: geo(l[k]), r: ((Math.atan2(leer(u, x, y), leer(w, x, y)) * 180) / Math.PI + 360) % 360, s: s[k] });
    }
  }
  return out;
}
/** Celdas entre líneas para que queden a unos 36 px. */
export const separacionLineas = (zoom: number) => Math.max(1.5, Math.min(6, (36 * 360) / (PASO * 512 * 2 ** (Math.round(zoom * 2) / 2))));
