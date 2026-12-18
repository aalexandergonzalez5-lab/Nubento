/** Pronóstico de tormentas de los modelos (GFS, ECMWF, ICON) para un punto: tipos compartidos servidor ↔ web. */

export type ModelId = 'ecmwf' | 'gfs' | 'icon';

/** Lo más fuerte de un día (hora de Argentina) en la zona del punto (~25 km alrededor). */
export interface ModelDay {
  /** Fecha local AAAA-MM-DD. */
  date: string;
  /** Pasos del modelo que cayeron en ese día (cada 3 h, o 6 h el ICON). */
  steps: number;
  /** CAPE máximo (J/kg): más inestable (MU) en GFS y ECMWF, de capa mezclada (ML) en ICON. */
  cape: number | null;
  /** Índice de granizo significativo del SPC (SHIP). null en ICON (no publica el CAPE más inestable). */
  ship: number | null;
  /** Cortante de viento 0–6 km máxima (m/s). */
  shear: number | null;
  /** Ráfaga más fuerte de los pasos mirados (m/s). */
  gust: number | null;
  /** Lluvia del día (mm). */
  precip: number | null;
  /** Isoterma de 0 °C más baja del día (m sobre el suelo). */
  fzl: number | null;
}

export interface ModelPoint {
  id: ModelId;
  name: string;
  /** Corrida usada (ISO UTC), null si todavía no hay datos. */
  run: string | null;
  capeKind: 'MU' | 'ML';
  days: ModelDay[];
  error: string | null;
}

export interface ModelsPointResponse {
  lon: number;
  lat: number;
  generatedAt: string;
  models: ModelPoint[];
}

/** SPC: SHIP > 1 favorable para granizo de 5 cm o más; > 4, muy alto. */
export const SHIP_FAVORABLE = 1;
export const SHIP_VERY_HIGH = 4;
/** SPC: las superceldas suelen darse con cortante 0–6 km de 35–40 nudos o más (35 kt = 18 m/s). */
export const SUPERCELL_SHEAR_MS = 18;
/**
 * Criterio propio de Nubento (no del SPC) para «lluvia con inestabilidad»: el modelo da 0,1 mm o más en el día
 * y CAPE de 100 J/kg o más. Es solo para resumir; se muestra así en la página.
 */
export const WET_MM = 0.1;
export const WET_CAPE = 100;

/** ¿El día tiene alguna señal para avisar? (lluvia con inestabilidad, SHIP > 1 o cortante de supercelda con CAPE). */
export const daySignals = (d: ModelDay) => ({
  wet: (d.precip ?? 0) >= WET_MM && (d.cape ?? 0) >= WET_CAPE,
  ship1: d.ship !== null && d.ship > SHIP_FAVORABLE,
  ship4: d.ship !== null && d.ship > SHIP_VERY_HIGH,
  sup: (d.shear ?? 0) >= SUPERCELL_SHEAR_MS && (d.cape ?? 0) >= WET_CAPE,
});
