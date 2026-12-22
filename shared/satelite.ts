/**
 * Satélite GOES-19, canal 13 (infrarrojo de 10,3 µm): temperatura del tope de las nubes (o del suelo, si no hay
 * nubes). Cuanto más fría, más alta la nube; las tormentas fuertes tienen topes de −60 °C o menos.
 *
 * El servidor guarda cada imagen como una grilla de Argentina en grados (SAT_REGION, paso SAT_STEP) con la
 * temperatura en un byte (satCode / satTemp). Las teselas llevan ese código y el navegador les pone el color de la paleta
 * elegida (src/capas/paletas-sat.ts).
 */
import type { SourceStatus } from './warnings.ts';

/** Zona que se guarda: Argentina, Chile, Uruguay, Paraguay (hasta un poco al norte) y el sur de Brasil (RS, SC, PR). */
export const SAT_REGION = { w: -76, s: -56, e: -47, n: -18 } as const;
/** Paso de la grilla (grados): ~2,5 km, como el canal 13 sobre Argentina (2 km en el centro del disco). */
export const SAT_STEP = 0.025;
export const SAT_W = Math.round((SAT_REGION.e - SAT_REGION.w) / SAT_STEP);
export const SAT_H = Math.round((SAT_REGION.n - SAT_REGION.s) / SAT_STEP);

/** Grilla regular en grados: borde oeste y norte, paso y tamaño. */
export interface GridSpec {
  w: number;
  s: number;
  e: number;
  n: number;
  step: number;
  W: number;
  H: number;
}
/** Infrarrojo (canal 13, ~2 km en el satélite). */
export const SAT_GRID: GridSpec = { ...SAT_REGION, step: SAT_STEP, W: SAT_W, H: SAT_H };
/** Visible (canal 1, ~1 km en el satélite): grilla del doble de detalle. */
export const VIS_GRID: GridSpec = { ...SAT_REGION, step: SAT_STEP / 2, W: SAT_W * 2, H: SAT_H * 2 };

/** Reflectancia (0–1,2) en un byte con raíz cuadrada (más detalle en lo oscuro): 0 = sin dato o de noche. */
export const visCode = (r: number): number => (Number.isFinite(r) ? Math.max(1, Math.min(255, Math.round(Math.sqrt(Math.max(0, Math.min(1.2, r)) / 1.2) * 254) + 1)) : 0);
/** Brillo 0–1 (raíz de la reflectancia) de un código visible. */
export const visBright = (code: number): number => (code ? (code - 1) / 254 : NaN);

/** Temperatura de brillo (K) en un byte: 0 = sin dato; 1…255 = 160 K…338 K, cada 0,7 K. */
const T0 = 160;
const DT = 0.7;
export const satCode = (k: number): number => (Number.isFinite(k) ? Math.max(1, Math.min(255, Math.round((k - T0) / DT) + 1)) : 0);
export const satTemp = (code: number): number => (code ? T0 + (code - 1) * DT : NaN);

export interface SatFrame {
  /** Identificador de la imagen (inicio del barrido, AAAADDDHHMM). */
  id: string;
  /** Inicio del barrido, ISO UTC. */
  time: string;
  /** true si ya tiene el visible (de día): las nubes se ven como en una foto. */
  vis?: boolean;
  /** true si ya tiene el vapor de agua (canal 9). */
  wv?: boolean;
}

export interface SatFramesResponse {
  generatedAt: string;
  frames: SatFrame[];
  status: SourceStatus;
}

/**
 * Paleta de nubes en °C: [temperatura, color, opacidad 0–1]. En grises, para ir debajo de la lluvia sin confundirse
 * con sus colores: lo cálido (suelo, nubes muy bajas) transparente, y cuanto más fría (más alta) más blanca y
 * opaca. Los topes muy fríos de las tormentas se marcan aparte.
 */
export const IR_STOPS: [number, string, number][] = [
  [10, '#8d949c', 0],
  [0, '#a3aab2', 0.22],
  [-15, '#c0c6cc', 0.5],
  [-30, '#dde1e5', 0.7],
  [-45, '#f0f2f4', 0.82],
  [-60, '#fbfcfd', 0.9],
  [-75, '#ffffff', 0.95],
];

const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Color RGBA (0–255) de una temperatura en °C, interpolado entre los escalones. */
export function irColor(c: number): [number, number, number, number] {
  const s = IR_STOPS;
  if (!(c < s[0][0])) return [0, 0, 0, 0];
  for (let i = 1; i < s.length; i++) {
    if (c >= s[i][0]) {
      const [t0, c0, a0] = s[i - 1];
      const [t1, c1, a1] = s[i];
      const f = (t0 - c) / (t0 - t1);
      const p = hex(c0), q = hex(c1);
      return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f, (a0 + (a1 - a0) * f) * 255].map(Math.round) as [number, number, number, number];
    }
  }
  const [, cl, a] = s[s.length - 1];
  const p = hex(cl);
  return [p[0], p[1], p[2], Math.round(a * 255)];
}

/** Teselas de temperatura: 256 px más un borde (para suavizar sin que se noten las uniones). Más zoom no agrega detalle. */
export const SAT_BORDE = 2;
export const SAT_ZMAX = 6;
/** Teselas con la foto visible (~1 km). */
export const FOTO_ZMAX = 7;
/** Opacidad de una nube visible según su brillo (0–1, raíz de la reflectancia): el suelo (~0,3) transparente. */
export const visAlpha = (b: number) => Math.max(0, Math.min(1, (b - 0.36) / 0.42));

/**
 * Paleta de la temperatura del tope con la que arranca Nubento: [°C, color, opacidad 0–255], de lo más frío a lo más
 * cálido. Hasta −31 °C en grises (nubes bajas y medias); de ahí para abajo celeste, azul, verde, amarillo, naranja y rojo, y
 * lo excepcional (−80 °C o menos) en bordó y blanco. El suelo queda transparente.
 */
export const IR_NUBENTO: [number, string, number][] = [
  [-110, '#f5c2ff', 255], [-94, '#f5c2ff', 255], [-87, '#ffffff', 255], [-81, '#4a0418', 255], [-76, '#a80d20', 255],
  [-71, '#ea2a1c', 255], [-65, '#ff8a14', 255], [-59, '#ffe11f', 255], [-53, '#86d62a', 255], [-47, '#12a45c', 255],
  [-42, '#176fd4', 255], [-36, '#55c6f5', 250], [-31, '#dcebf5', 238], [-20, '#c3cbd4', 184], [-8, '#a3adb8', 120], [4, '#8d98a4', 56], [14, '#8d98a4', 0],
];

/** Color RGBA de la temperatura del tope (°C) con la paleta de arriba (para lo que se dibuja en el servidor). */
export function irEnhanced(c: number): [number, number, number, number] {
  const s = IR_NUBENTO;
  if (!(c < s[s.length - 1][0])) return [0, 0, 0, 0];
  const i = Math.max(1, s.findIndex(([v]) => v > c));
  const [v0, c0, a0] = s[i - 1], [v1, c1, a1] = s[i], f = Math.max(0, (c - v0) / (v1 - v0)), p = hex(c0), q = hex(c1);
  return [0, 1, 2].map((k) => Math.round(p[k] + (q[k] - p[k]) * f)).concat(Math.round(a0 + (a1 - a0) * f)) as [number, number, number, number];
}

/** Palabras para el vapor de agua (°C del canal 9). */
export function wvWord(c: number): string {
  if (c > -20) return 'aire muy seco en altura';
  if (c > -30) return 'aire seco en altura';
  if (c > -45) return 'algo de humedad en niveles medios';
  if (c > -60) return 'húmedo en altura o nubes altas';
  return 'muy húmedo en altura o topes de tormenta';
}

/** Palabras para una temperatura de tope (°C). */
export function irWord(c: number): string {
  if (c >= 0) return 'sin nubes o nubes bajas';
  if (c > -20) return 'nubes bajas o medias';
  if (c > -40) return 'nubes medias o altas';
  if (c > -60) return 'nubes altas, de tormenta';
  if (c > -70) return 'tope muy frío: tormenta fuerte';
  return 'tope extremadamente frío: tormenta muy intensa';
}
