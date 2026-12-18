/** Pronóstico de tormentas de los modelos (GFS, ECMWF, ICON) para un punto: tipos compartidos servidor ↔ web. */

export type ModelId = 'ecmwf' | 'gfs' | 'icon';

/** Lo más fuerte de un día (hora de Argentina) en el punto (la casilla de 0,25° que lo contiene, ~25 km). */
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
  /** Cortante 0–1 km máxima (m/s). null en ICON. */
  shear01: number | null;
  /** Gradiente de temperatura 700–500 hPa máximo (°C/km). null en ICON. */
  lr75: number | null;
  /** Agua precipitable máxima (mm). */
  pwat: number | null;
  /** Hora argentina (0–23) del paso con más CAPE; null sin CAPE. */
  peakHour: number | null;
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
/** SPC (help_shr1): cortante 0–1 km de más de 15–20 kt favorece tornados en superceldas (15 kt = 7,7 m/s). */
export const TORNADO_SHEAR01_MS = 7.7;
/**
 * Criterio propio de Nubento (no del SPC) para «lluvia con inestabilidad»: el modelo da 0,1 mm o más en el día
 * y CAPE de 100 J/kg o más. Es solo para resumir; se muestra así en la página.
 */
export const WET_MM = 0.1;
export const WET_CAPE = 100;

/** SPC/NWS (spc.noaa.gov/faq, 4.2 y 4.3): tormenta severa con ráfagas de 58 mph (93 km/h) o más; significativa, 75 mph (121 km/h). */
export const GUST_SEVERE_MS = 58 * 0.44704;
export const GUST_SIG_MS = 75 * 0.44704;
/** SPC (help_laps): gradiente 700–500 hPa menor a 5,5–6 °C/km, estable; mayor a 9,8, absolutamente inestable. */
export const LR_STABLE = 6;
export const LR_DRY = 9.8;

/** Señales de un día de un modelo, contra los umbrales de arriba. */
export const daySignals = (d: ModelDay) => {
  const unstable = (d.cape ?? 0) >= WET_CAPE;
  const sup = (d.shear ?? 0) >= SUPERCELL_SHEAR_MS && unstable;
  return {
    wet: (d.precip ?? 0) >= WET_MM && unstable,
    ship1: d.ship !== null && d.ship > SHIP_FAVORABLE,
    ship4: d.ship !== null && d.ship > SHIP_VERY_HIGH,
    sup,
    /** Cortante 0–1 km de tornado, solo si además hay cortante de supercelda. */
    tor: sup && (d.shear01 ?? 0) >= TORNADO_SHEAR01_MS,
    gust: (d.gust ?? 0) >= GUST_SEVERE_MS,
    gustSig: (d.gust ?? 0) >= GUST_SIG_MS,
  };
};

export type DayLevel = 0 | 1 | 2 | 3;
export const LEVEL_TEXT: Record<DayLevel, string> = {
  0: 'Sin tormentas a la vista',
  1: 'Tormentas posibles',
  2: 'Ambiente para tormentas fuertes',
  3: 'Ambiente para tormentas severas',
};

/**
 * Nivel del día (resumen propio de Nubento, no del SPC ni una probabilidad): 0 si ningún modelo da lluvia con
 * inestabilidad; si alguno la da, 1, y sube a 2 con SHIP > 1, cortante de supercelda o ráfagas de tormenta severa
 * en algún modelo, y a 3 con SHIP > 4 o ráfagas de tormenta severa significativa.
 */
export function dayLevel(days: ModelDay[]): { level: DayLevel; wet: number; of: number } {
  const sg = days.map(daySignals);
  const wet = sg.filter((x) => x.wet).length;
  let level: DayLevel = 0;
  if (wet) {
    level = 1;
    // Las señales cuentan solo en un modelo que también da tormentas ese día (si no hay tormenta, no hay granizo).
    if (sg.some((x) => x.wet && (x.ship1 || x.sup || x.gust))) level = 2;
    if (sg.some((x) => x.wet && (x.ship4 || x.gustSig))) level = 3;
  }
  return { level, wet, of: days.length };
}
