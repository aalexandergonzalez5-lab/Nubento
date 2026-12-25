/**
 * Qué se alcanza a ver parado abajo. Tres cosas tapan: la curva de la Tierra, las nubes y la lluvia del medio, y la bruma.
 * Desde el aire se ve todo, como en un mapa: esto entra de a poco al bajar.
 */
import { TIERRA_KM } from '../../shared/relieve.ts';
import { desdeOjo, type Vista } from './gl.ts';

const suave = (a: number, b: number, x: number) => { const f = Math.max(0, Math.min(1, (x - a) / (b - a))); return f * f * (3 - 2 * f); };
/** Hasta dónde se distingue una nube desde el suelo, con el aire limpio (km). */
export const ALCANCE = 300;
/** Cuánto de «parado abajo» tiene una altura (km de verdad): 1 en el suelo, 0 volando. */
export const abajo = (z: number) => 1 - suave(2, 14, z);
/** Hasta dónde se dibujan las nubes (km), según la altura del ojo como se ve. */
export const lejosDe = (z: number) => Math.min(12_000, ALCANCE + z * 120);

/** Lo que hay en un lugar: techo y piso de la nube (km), cuánto tapa (0 a 1) y lluvia (mm/h). */
export type Aire = (lon: number, lat: number) => { techo: number; piso: number; w: number; mm: number } | null;

/** De 0 (no se ve) a 1: cuánto llega al ojo de algo que está a `h` km de alto en ese lugar. */
export function llega(v: Vista, aire: Aire, lon: number, lat: number, h: number): number {
  const z0 = v.ojo[2] / v.ex, ab = abajo(z0), [x, y] = desdeOjo(v.ojo, lon, lat), d = Math.hypot(x, y);
  // Detrás del horizonte no se ve desde ninguna altura.
  if (d > Math.sqrt(2 * TIERRA_KM * v.ojo[2]) + Math.sqrt(2 * TIERRA_KM * Math.max(0, h) * v.ex)) return 0;
  if (!ab) return 1;
  // Lo de al lado del rayo es su propia nube: no lo tapa.
  const fin = d - Math.min(30, d * 0.4), n = Math.max(1, Math.min(28, Math.ceil(fin / 5))), ds = fin / n;
  let tau = d / 160;
  for (let k = 0; k < n && tau < 6; k++) {
    const f = ((k + 0.5) * ds) / Math.max(d, 0.01), z = z0 + (h - z0) * f - ((d * d) / (2 * TIERRA_KM)) * f * (1 - f), q = aire(v.ojo[0] + (lon - v.ojo[0]) * f, v.ojo[1] + (lat - v.ojo[1]) * f);
    if (!q || z > q.techo) continue;
    if (z > q.piso) tau += q.w > 0.15 ? q.w * q.w * ds * 0.35 : 0;
    else if (q.mm > 0.3) tau += 0.012 * q.mm ** 0.63 * ds;
  }
  return 1 - ab + ab * Math.exp(-tau) * (1 - suave(ALCANCE * 0.6, ALCANCE, d));
}
