/** Rayos detectados por satélite (GOES-19 GLM, NOAA). Tipos compartidos entre servidor y web. */
import type { SourceStatus } from './warnings.ts';

/** Ventanas permitidas (minutos hacia atrás desde el último dato del satélite). */
export const LIGHTNING_WINDOWS = [5, 15, 30] as const;
export type LightningWindow = (typeof LIGHTNING_WINDOWS)[number];

export interface LightningResponse {
  generatedAt: string;
  /** Fin del último archivo del satélite leído (ISO). La edad de cada rayo se cuenta desde acá. */
  latest: string | null;
  windowMin: number;
  source: SourceStatus;
  /**
   * Un elemento por "flash" (rayo, entre nubes o a tierra; el GLM no los distingue):
   * [longitud, latitud, segundos antes de `latest`, energía óptica en femtojoules].
   */
  flashes: [number, number, number, number][];
}
