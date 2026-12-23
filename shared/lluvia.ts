/**
 * Lluvia estimada por satélite: un cálculo propio de Nubento con las nubes y los rayos del GOES-19 (server/providers/lluvia/calculo.ts).
 * Es una ESTIMACIÓN a partir de las nubes, no una medición: puede errarle a la cantidad y al lugar.
 * Lo comparten el servidor (que la calcula y arma teselas) y el navegador (que las pinta).
 */
import { SAT_GRID, type GridSpec } from './satelite.ts';
import type { SourceStatus } from './warnings.ts';

/** La misma grilla que las nubes, de donde sale. */
export const RR_GRID: GridSpec = SAT_GRID;

/** Un byte por celda: 0 sin dato, 1 no llueve, 2–255 escala logarítmica (mm/h o mm; pasos de ~3 %). */
export const RR_LO = 0.1;
export const RR_HI = 500;
const K = Math.log(RR_HI / RR_LO) / 253;
export const rrCode = (v: number): number => (!Number.isFinite(v) || v < 0 ? 0 : v < RR_LO ? 1 : Math.min(255, 2 + Math.round(Math.log(v / RR_LO) / K)));
export const rrValue = (c: number): number => (c <= 0 ? NaN : c === 1 ? 0 : RR_LO * Math.exp((c - 2) * K));

/** Una imagen cada 10 min. */
export const RR_STEP_MIN = 10;
/** Historia que se puede mirar (min). */
export const RR_HISTORY = [60, 120, 180, 360, 720, 1440] as const;

export type RainProductId = 'lluvia' | 'acum1' | 'acum3' | 'acum24';
export const RAIN_PRODUCTS: RainProductId[] = ['lluvia', 'acum1', 'acum3', 'acum24'];
export const isRain = (x: unknown): x is RainProductId => RAIN_PRODUCTS.includes(x as RainProductId);
/** Horas que suma un acumulado (0: lluvia del momento). */
export const accHours = (p: RainProductId): number => (p === 'lluvia' ? 0 : Number(p.slice(4)));

export interface RainFrame {
  /** AAAAMMDDhhmm en UTC. */
  id: string;
  time: string;
  /** Acumulados: parte de la ventana con imágenes (0–1). Si es menor que 1, falta lluvia por sumar. */
  coverage?: number;
  /** Acumulados: cuántos pluviómetros oficiales se usaron para ajustarlo. */
  pluvios?: number;
  /** Lluvia del momento: dónde es nieve, graupel… [oeste, norte, un bit por tipo de TIPOS] de cada cuadro de 2°. Ausente: solo lluvia, o no se sabe. */
  tipos?: [number, number, number][];
  /** Cambia si se vuelve a calcular con más imágenes (para no quedarse con teselas viejas). */
  v: number;
}

/** GET /api/lluvia/cuadros?producto=lluvia&min=120 */
export interface RainFramesResponse {
  generatedAt: string;
  product: RainProductId;
  frames: RainFrame[];
  status: SourceStatus;
}

export const RAIN_CREDIT = 'Lluvia estimada por Nubento con GOES-19 (NOAA)';

/** Lluvia por hora en palabras (umbrales de la AMS: débil hasta 2,5; moderada hasta 7,6; fuerte más de eso). */
export function rainWord(mm: number): string {
  if (mm < 0.1) return 'sin lluvia estimada';
  if (mm < 0.5) return 'llovizna';
  if (mm < 2.5) return 'lluvia débil';
  if (mm < 7.6) return 'lluvia moderada';
  if (mm < 30) return 'lluvia fuerte';
  return 'lluvia muy fuerte';
}
