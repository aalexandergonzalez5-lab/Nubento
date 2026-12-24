/** Rayos detectados por satélite (GOES-19 GLM, NOAA). Tipos compartidos entre servidor y web. */
import type { SourceStatus } from './warnings.ts';

/** Ventanas permitidas (minutos hacia atrás desde el último dato del satélite). */
export const LIGHTNING_WINDOWS = [5, 15, 30, 60] as const;
export type LightningWindow = (typeof LIGHTNING_WINDOWS)[number];

export interface LightningResponse {
  generatedAt: string;
  /** Fin del último archivo del satélite leído (ISO). La edad de cada rayo se cuenta desde acá. */
  latest: string | null;
  windowMin: number;
  /**
   * Desde cuándo (ISO) están leídos todos los archivos hasta `latest`, sin huecos. Recién prendido el servidor
   * puede ser más nuevo que `latest - windowMin`: lo de antes todavía no se bajó (no es que no hubo rayos).
   */
  coveredFrom: string | null;
  source: SourceStatus;
  /**
   * Un elemento por "flash" (rayo, entre nubes o a tierra; el GLM no los distingue):
   * [longitud, latitud, segundos antes de `latest`, energía óptica en femtojoules].
   */
  flashes: [number, number, number, number][];
}

/** Un rayo largo (largo = mayor distancia entre dos de sus pedazos de luz; ver server/providers/glm/largos.ts). */
/** Una unión más larga que esto (km) es un tramo donde el satélite no vio luz: va punteada. */
export const HUECO_KM = 20;
export const kmEntre = (a: number[], b: number[]) => Math.hypot((a[1] - b[1]) * 111.2, (a[0] - b[0]) * 111.2 * Math.cos((a[1] * Math.PI) / 180));

export interface LongFlashMark {
  /** Inicio (ISO). */
  t: string;
  /** Duración (s). */
  s: number;
  km: number;
  /** Centro. */
  lon: number;
  lat: number;
  /** Los dos extremos (lon, lat). */
  a: [number, number];
  b: [number, number];
  /** Rayos del procesamiento del satélite que se unieron en este. */
  parts: number;
  /** Cayó pegado a otro a la vez y se midió aparte: lo que darían si fueran uno solo (km). */
  junto?: number;
  /** En algún momento la luz saltó esta distancia (km): el largo queda en duda. */
  salto?: number;
  /** Forma aproximada: puntos (lon, lat, segundos desde el inicio) y uniones entre ellos. */
  pts?: [number, number, number][];
  edges?: [number, number][];
}

export interface LongFlashesResponse {
  generatedAt: string;
  latest: string | null;
  windowMin: number;
  coveredFrom: string | null;
  /** Desde cuántos km es megarrayo (100). */
  megaKm: number;
  /** De 50 km o más, del más largo al más corto. */
  flashes: LongFlashMark[];
  /** El más largo de hoy (hora argentina) que vio el servidor, desde `since`. */
  best: (LongFlashMark & { since: string }) | null;
  source: SourceStatus;
}

/**
 * Distancia de seguridad (km): un rayo puede caer hasta a ~10 millas (16 km) de la tormenta, más o menos hasta donde se
 * oye el trueno; quedarse a cubierto hasta 30 min después del último trueno (Servicio Meteorológico Nacional de
 * EE.UU., NWS: weather.gov/safety/lightning).
 */
export const SAFE_KM = 16;
export const SAFE_WAIT_MIN = 30;

export interface NearLightning {
  latest: string | null;
  /** Se tiene toda la media hora sin huecos. */
  complete: boolean;
  /** El rayo más cercano de la última media hora. */
  nearest: { km: number; minAgo: number; lon: number; lat: number } | null;
  /** Los que cayeron a SAFE_KM o menos (null: ninguno). */
  within: { km: number; n: number; lastMin: number } | null;
}
