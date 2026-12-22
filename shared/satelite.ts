/**
 * Satélite GOES-19, canal 13 (infrarrojo de 10,3 µm): temperatura del tope de las nubes (o del suelo, si no hay
 * nubes). Cuanto más fría, más alta la nube; las tormentas fuertes tienen topes de −60 °C o menos.
 *
 * El servidor guarda cada imagen como una grilla de Argentina en grados (SAT_REGION, paso SAT_STEP) con la
 * temperatura en un byte (satCode / satTemp) y la pinta con la paleta de abajo.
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

/**
 * Temperatura del tope en colores: lo más cálido que −30 °C en grises como el infrarrojo común, y de −30 °C para
 * abajo una escala continua de colores, para ver de un vistazo dónde están las nubes más altas. Es solo una paleta
 * (los datos son los mismos del canal 13).
 */
export const IR_ENH_STOPS: [number, string][] = [
  [-30, '#38bdf8'],
  [-40, '#22c55e'],
  [-50, '#facc15'],
  [-60, '#f97316'],
  [-70, '#dc2626'],
  [-80, '#a21caf'],
  [-90, '#f5d0fe'],
];

/** Interpola un color entre escalones [°C, color] (de más cálido a más frío). */
function ramp(s: [number, string][], c: number, alpha: number): [number, number, number, number] {
  if (c >= s[0][0]) {
    const p = hex(s[0][1]);
    return [p[0], p[1], p[2], alpha];
  }
  for (let i = 1; i < s.length; i++) {
    if (c >= s[i][0]) {
      const f = (s[i - 1][0] - c) / (s[i - 1][0] - s[i][0]);
      const p = hex(s[i - 1][1]), q = hex(s[i][1]);
      return [Math.round(p[0] + (q[0] - p[0]) * f), Math.round(p[1] + (q[1] - p[1]) * f), Math.round(p[2] + (q[2] - p[2]) * f), alpha];
    }
  }
  const p = hex(s[s.length - 1][1]);
  return [p[0], p[1], p[2], alpha];
}

/** Color RGBA de la temperatura del tope (°C): grises arriba de −30 °C y colores continuos debajo. */
export function irEnhanced(c: number): [number, number, number, number] {
  if (!(c <= IR_ENH_STOPS[0][0])) return irColor(c);
  return ramp(IR_ENH_STOPS, c, 235);
}

/**
 * Vapor de agua (canal 9, 6,9 µm, niveles medios): el satélite ve la temperatura de la capa húmeda más alta. Cálido
 * (marrón, naranja) = aire seco en niveles medios y altos; frío (blanco, celeste, azul) = húmedo en altura o nubes
 * altas. Sirve para ver las ondas, el chorro y la entrada de aire seco aunque no haya nubes.
 */
export const WV_STOPS: [number, string][] = [
  [-10, '#451a03'],
  [-20, '#b45309'],
  [-28, '#57534e'],
  [-38, '#a8a29e'],
  [-48, '#f5f5f4'],
  [-58, '#7dd3fc'],
  [-68, '#2563eb'],
  [-78, '#a21caf'],
];

export function wvColor(c: number): [number, number, number, number] {
  return ramp(WV_STOPS, c, 215);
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
