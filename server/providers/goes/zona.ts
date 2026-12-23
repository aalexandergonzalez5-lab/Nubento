/**
 * Dónde está lo más fuerte de cada tormenta, como polígono: desde cada tope que sobresale (o el punto más frío) se junta la nube
 * pegada que está casi igual de fría. Los que se tocan quedan en uno solo. Cortes de Nubento: es una estimación, no un granizo
 * ni un viento medidos.
 */
import { SAT_GRID as g, satTemp } from '../../../shared/satelite.ts';

type P = [number, number];
/** Hasta cuánto menos fría que el centro (K), y hasta qué distancia (km). */
const MARGEN_K = 5, LEJOS_KM = 15;
/** Lo más chico que se dibuja: el satélite no ubica mejor que esto (km de radio). */
const MINIMO_KM = 5;
const KM = 111.32;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Envolvente convexa. */
export function envolvente(ps: P[]): P[] {
  const s = [...ps].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cruz = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const media = (l: P[]) => {
    const h: P[] = [];
    for (const p of l) {
      while (h.length >= 2 && cruz(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  return [...media(s), ...media(s.reverse())];
}

/** `centros`: índices de celda. `lab` y `c`: la nube de esta tormenta. Cada polígono viene cerrado. */
export function zonasDe(ir: Uint8Array, lab: Int32Array, c: number, centros: number[]): P[][] {
  const grupos: { cel: Set<number>; cs: number[] }[] = [];
  for (const k0 of centros) {
    const i0 = k0 % g.W, j0 = Math.floor(k0 / g.W), ky = g.step * KM, kx = ky * Math.cos(((g.n - j0 * g.step) * Math.PI) / 180), max = satTemp(ir[k0]) + MARGEN_K;
    const cel = new Set([k0]), pila = [k0];
    while (pila.length) {
      const k = pila.pop()!, i = k % g.W;
      for (const q of [i ? k - 1 : -1, i < g.W - 1 ? k + 1 : -1, k - g.W, k + g.W]) {
        if (q < 0 || q >= lab.length || lab[q] !== c || cel.has(q) || satTemp(ir[q]) > max) continue;
        if (Math.hypot(((q % g.W) - i0) * kx, (Math.floor(q / g.W) - j0) * ky) > LEJOS_KM) continue;
        cel.add(q);
        pila.push(q);
      }
    }
    const nuevo = { cel, cs: [k0] };
    for (let n = grupos.length - 1; n >= 0; n--) {
      const v = grupos[n];
      if (![...v.cel].some((k) => nuevo.cel.has(k))) continue;
      for (const k of v.cel) nuevo.cel.add(k);
      nuevo.cs.push(...v.cs);
      grupos.splice(n, 1);
    }
    grupos.push(nuevo);
  }
  return grupos.map(({ cel, cs }) => {
    const ps: P[] = [];
    for (const k of cel) {
      const x = g.w + (k % g.W) * g.step, y = g.n - Math.floor(k / g.W) * g.step;
      ps.push([x, y], [x + g.step, y], [x, y - g.step], [x + g.step, y - g.step]);
    }
    for (const k of cs) {
      const x = g.w + ((k % g.W) + 0.5) * g.step, y = g.n - (Math.floor(k / g.W) + 0.5) * g.step, cos = Math.cos((y * Math.PI) / 180);
      for (let a = 0; a < 8; a++) ps.push([x + (MINIMO_KM * Math.sin(((a + 0.5) * Math.PI) / 4)) / (KM * cos), y + (MINIMO_KM * Math.cos(((a + 0.5) * Math.PI) / 4)) / KM]);
    }
    const h = envolvente(ps).map(([x, y]): P => [r3(x), r3(y)]);
    return [...h, h[0]];
  });
}
