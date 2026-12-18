/**
 * Inestabilidad medida por satélite: índices de estabilidad del GOES-19 (producto DSI de NOAA, «Derived Stability
 * Indices»). NOAA los calcula con perfiles de temperatura y humedad que saca de los canales infrarrojos del ABI,
 * usando el pronóstico corto del GFS como punto de partida; cada 10 min, con ~10 km de detalle y **solo con cielo
 * despejado** (sobre las nubes no hay dato).
 *  - CAPE (J/kg): energía que tendría una burbuja de aire que sube desde la superficie. Más CAPE, corrientes
 *    ascendentes potencialmente más fuertes si se dispara una tormenta.
 *  - LI (índice de ascenso, K): temperatura del aire en 500 hPa menos la de la burbuja que subió. Negativo =
 *    inestable (la burbuja queda más cálida que el aire de alrededor y sigue subiendo).
 * No dicen si va a haber tormenta (falta que algo la dispare) ni miden el viento: son el "combustible".
 */
import type { SourceStatus } from './warnings.ts';

/** Escala de colores del CAPE: [J/kg, color]. Debajo de 100 J/kg no se pinta. */
export const CAPE_STOPS: [number, string][] = [
  [100, '#fef3c7'],
  [500, '#fcd34d'],
  [1000, '#fb923c'],
  [2000, '#ef4444'],
  [3000, '#c026d3'],
  [4000, '#7c3aed'],
];
export const CAPE_MIN = CAPE_STOPS[0][0];

const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Opacidad: lo poco casi transparente (no tapa el mapa), desde 1000 J/kg firme. */
function capeAlpha(j: number): number {
  return Math.round(40 + Math.min(1, Math.max(0, (j - CAPE_MIN) / (1000 - CAPE_MIN))) * 175);
}

/** Color RGBA de un CAPE (transparente debajo de 100 J/kg). */
export function capeColor(j: number): [number, number, number, number] {
  if (!(j >= CAPE_MIN)) return [0, 0, 0, 0];
  const s = CAPE_STOPS;
  for (let i = 1; i < s.length; i++) {
    if (j <= s[i][0]) {
      const f = (j - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
      const p = hex(s[i - 1][1]), q = hex(s[i][1]);
      return [Math.round(p[0] + (q[0] - p[0]) * f), Math.round(p[1] + (q[1] - p[1]) * f), Math.round(p[2] + (q[2] - p[2]) * f), capeAlpha(j)];
    }
  }
  const p = hex(s[s.length - 1][1]);
  return [p[0], p[1], p[2], capeAlpha(j)];
}

/** Palabras para el LI (por su definición: negativo es inestable). */
export function liWord(li: number): string {
  if (li > 0) return 'estable';
  if (li > -3) return 'algo inestable';
  if (li > -6) return 'inestable';
  return 'muy inestable';
}

export interface DsiInfo {
  generatedAt: string;
  /** Imagen (AAAADDDHHMM) y hora de inicio del barrido, ISO. */
  id: string | null;
  time: string | null;
  status: SourceStatus;
}
