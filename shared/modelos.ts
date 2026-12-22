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
  /** Cortante 0–6 km más fuerte en los pasos en que el modelo da tormenta con CAPE ≥ 1000 J/kg; null si no hubo. */
  shearStorm: number | null;
  /** WINDEX de McCann (nudos): ráfaga máxima que podría dar una tormenta, en los pasos con tormenta; null si no hubo o en ICON. */
  windex: number | null;
  /** Temperatura a 2 m más alta y más baja de los pasos del día (°C; cada 3 h, o 6 h en ICON: aproximadas). */
  tmax: number | null;
  tmin: number | null;
  /** Hora argentina (0–23) del paso con más CAPE; null sin CAPE. */
  peakHour: number | null;
  /** Ráfaga más fuerte de los pasos mirados (m/s). */
  gust: number | null;
  /** Lluvia del día (mm). */
  precip: number | null;
  /** Madrugada, mañana, tarde y noche (6 h cada una): lluvia (mm), temperatura media y CAPE más alto. Solo ECMWF y GFS, hoy y mañana. */
  partes?: { mm: number | null; t: number | null; cape?: number | null }[] | null;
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
 * Señal de supercelda (Nubento) con los valores «umbral» con que el SPC normaliza su índice de superceldas (SCP,
 * https://www.spc.noaa.gov/exper/mesoanalysis/help/help_scp.html): MUCAPE 1000 J/kg y diferencia de viento 20 m/s.
 * Se piden los dos en el mismo paso del modelo, con tormenta. No es el SCP: falta la helicidad (no la dan todos).
 */
export const SUP_CAPE = 1000;
export const SUP_SHEAR_MS = 20;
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
/** Un nudo en m/s. */
export const KT_MS = 0.514444;

/** Señales de un día de un modelo, contra los umbrales de arriba. */
export const daySignals = (d: ModelDay) => {
  const unstable = (d.cape ?? 0) >= WET_CAPE;
  // Supercelda: el viento en altura en el MISMO momento en que el modelo da tormenta (no el máximo del día).
  const sup = (d.shearStorm ?? 0) >= SUP_SHEAR_MS;
  return {
    wet: (d.precip ?? 0) >= WET_MM && unstable,
    ship1: d.ship !== null && d.ship > SHIP_FAVORABLE,
    ship4: d.ship !== null && d.ship > SHIP_VERY_HIGH,
    sup,
    /** Cortante 0–1 km de tornado, solo si además hay supercelda. Por ahora no se muestra (queda para más adelante). */
    tor: sup && (d.shear01 ?? 0) >= TORNADO_SHEAR01_MS,
    gust: (d.gust ?? 0) >= GUST_SEVERE_MS,
    gustSig: (d.gust ?? 0) >= GUST_SIG_MS,
    /** Ráfaga que podría dar una tormenta (WINDEX) de tormenta severa, 93 km/h o más, o 121 km/h o más. */
    stormGust: (d.windex ?? 0) * KT_MS >= GUST_SEVERE_MS,
    stormGustSig: (d.windex ?? 0) * KT_MS >= GUST_SIG_MS,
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
 * Valor «de acuerdo» entre los modelos (criterio de Nubento): la mediana de los que lo dan; con dos, el promedio.
 * Así un modelo solo con un valor muy alto no manda: GFS 1,5 y ECMWF 0,8 dan 1,15, no 1,5.
 */
export function consensus(xs: (number | null)[]): number | null {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * Temperaturas del día: las del ECMWF (el modelo con mejor verificación de temperatura en superficie); si no tiene
 * ese día, el acuerdo entre los otros.
 */
export function dayTemps(models: ModelPoint[], date: string): { tmax: number | null; tmin: number | null; from: string } {
  const ec = models.find((m) => m.id === 'ecmwf')?.days.find((d) => d.date === date);
  if (ec && ec.tmax !== null && ec.tmin !== null) return { tmax: ec.tmax, tmin: ec.tmin, from: 'ECMWF' };
  const ds = models.flatMap((m) => m.days.filter((d) => d.date === date));
  return { tmax: consensus(ds.map((d) => d.tmax)), tmin: consensus(ds.map((d) => d.tmin)), from: 'acuerdo entre modelos' };
}

/** Un día «de acuerdo»: cada dato es el consenso de los modelos que lo dan. */
export function consensusDay(days: ModelDay[]): ModelDay {
  const c = (k: keyof ModelDay) => consensus(days.map((d) => d[k] as number | null));
  // Sin paso con tormenta, la cortante «con tormenta» y el WINDEX valen 0 (no «sin dato»), salvo en el ICON, que
  // no los calcula (sin niveles: lr75 null).
  const c0 = (k: 'shearStorm' | 'windex') => consensus(days.filter((d) => (k === 'shearStorm' ? d.shear !== null : d.lr75 !== null)).map((d) => d[k] ?? 0));
  const peak = c('peakHour');
  return {
    date: days[0]?.date ?? '',
    steps: Math.max(0, ...days.map((d) => d.steps)),
    cape: c('cape'), ship: c('ship'), shear: c('shear'), shear01: c('shear01'), lr75: c('lr75'), pwat: c('pwat'),
    shearStorm: c0('shearStorm'), windex: c0('windex'), tmax: c('tmax'), tmin: c('tmin'), peakHour: peak === null ? null : Math.round(peak), gust: c('gust'), precip: c('precip'), fzl: c('fzl'),
  };
}

/**
 * Qué tan probable, según cuántos modelos lo muestran (criterio de Nubento; no es una probabilidad calculada):
 * ninguno, muy baja; menos de la mitad, baja; la mitad o más, media; todos, alta.
 */
export type Chance = 0 | 1 | 2 | 3;
export const CHANCE_TEXT: Record<Chance, string> = { 0: 'Muy baja', 1: 'Baja', 2: 'Media', 3: 'Alta' };
export const chanceOf = (n: number, of: number): Chance => (!n || !of ? 0 : n === of ? 3 : n * 2 >= of ? 2 : 1);

/**
 * Nivel del día (resumen propio de Nubento, no del SPC ni una probabilidad): 0 si ningún modelo da lluvia con
 * inestabilidad; si alguno la da, 1, y sube a 2 si el día «de acuerdo» entre modelos (consensusDay) tiene SHIP > 1,
 * señal de supercelda o ráfagas de tormenta severa (del modelo o WINDEX), y a 3 con SHIP > 4 o ráfagas de 121 km/h.
 */
export function dayLevel(days: ModelDay[]): { level: DayLevel; wet: number; of: number } {
  const wet = days.filter((d) => daySignals(d).wet).length;
  let level: DayLevel = 0;
  if (wet) {
    level = 1;
    const c = daySignals(consensusDay(days));
    if (c.ship1 || c.sup || c.gust || c.stormGust) level = 2;
    if (c.ship4 || c.gustSig || c.stormGustSig) level = 3;
  }
  return { level, wet, of: days.length };
}

/** Lluvia del día que cuenta como «llueve» (criterio de Nubento): 1 mm o más. */
export const RAIN_MM = 1;

/** Cuántos modelos (de los que dan el dato) muestran algo ese día, y la probabilidad en palabras. */
export type Prob = { n: number; of: number; c: Chance };

/**
 * Probabilidades del día por peligro (criterio de Nubento: cuántos modelos lo muestran, ver chanceOf). Granizo,
 * ráfagas y superceldas cuentan solo en un modelo que además da tormentas ese día.
 */
export function dayProbs(ds: ModelDay[]) {
  const p = (f: (d: ModelDay, s: ReturnType<typeof daySignals>) => boolean, need: (d: ModelDay) => boolean = () => true): Prob => {
    const has = ds.filter(need);
    const n = has.filter((d) => f(d, daySignals(d))).length;
    return { n, of: has.length, c: chanceOf(n, has.length) };
  };
  const storm = p((_, s) => s.wet);
  // Sin tormenta no hay granizo: nunca más probable que la tormenta misma (pasa cuando un modelo no da el índice).
  const tope = (q: Prob): Prob => ({ ...q, c: Math.min(q.c, storm.c) as Chance });
  return {
    cd: consensusDay(ds),
    storm,
    // Granizo grande: SHIP ≥ 1 o ambiente de supercelda (las superceldas son las que más granizo grande dan, SPC).
    // Así no puede salir «superceldas muy alta» con «granizo muy baja». Criterio de Nubento.
    hail: tope(p((_, s) => s.wet && (s.ship1 || s.sup), (d) => d.ship !== null || (d.shearStorm ?? 0) >= SUP_SHEAR_MS)),
    hail4: tope(p((_, s) => s.wet && s.ship4, (d) => d.ship !== null)),
    gust: p((_, s) => s.wet && s.gust),
    gust2: p((_, s) => s.wet && s.gustSig),
    // Ráfagas que podría dar una tormenta (WINDEX): solo ECMWF y GFS (los que tienen niveles; el ICON no).
    sgust: tope(p((_, s) => s.wet && s.stormGust, (d) => d.lr75 !== null)),
    sgust2: tope(p((_, s) => s.wet && s.stormGustSig, (d) => d.lr75 !== null)),
    sup: tope(p((_, s) => s.wet && s.sup, (d) => d.shear !== null)),
    rain: p((d) => (d.precip ?? 0) >= RAIN_MM),
  };
}
