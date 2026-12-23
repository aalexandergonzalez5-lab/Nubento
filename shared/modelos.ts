/** Pronóstico de tormentas de los modelos (GFS, ECMWF, ICON) para un punto: tipos compartidos servidor ↔ web. */

import type { Potencial } from './potencial.ts';

export type ModelId = 'ecmwf' | 'gfs' | 'icon';

/** Lo más fuerte de un día (hora de Argentina) en el punto (la casilla de 0,25° que lo contiene, ~25 km). */
export interface ModelDay {
  /** Fecha local AAAA-MM-DD. */
  date: string;
  /** Pasos del modelo que cayeron en ese día (cada 3 h, o 6 h el ICON). */
  steps: number;
  /** CAPE máximo (J/kg): más inestable (MU) en GFS y ECMWF, de capa mezclada (ML) en ICON. */
  cape: number | null;
  /** Índice de granizo significativo del SPC (SHIP) en los pasos con tormenta (0: ninguno). null en ICON (no publica el CAPE más inestable). */
  ship: number | null;
  /** CAPE más alto en los pasos con tormenta (0: ninguno). null o ausente: corrida guardada por una versión anterior. */
  capeStorm?: number | null;
  /** Índice de tornado para Sudamérica (docs/tornados.md) en los pasos con tormenta (0: ninguno). null en ICON. */
  tor?: number | null;
  /** SHIP e índice de tornado más altos del día, haya o no tormenta en el modelo: el ambiente de una tormenta que ya está. */
  shipDia?: number | null;
  torDia?: number | null;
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
  partes?: { mm: number | null; t: number | null; cape?: number | null; tor?: number | null }[] | null;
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
  /** Potencial de cada parte del día por fecha (shared/potencial.ts), si está la sinóptica. */
  pot?: Record<string, (Potencial | null)[]>;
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
 * Criterio propio de Nubento (no del SPC) para «tormenta»: en el MISMO paso del modelo, 0,5 mm o más y CAPE de 100 J/kg o
 * más. Con lo más alto del día por separado, una llovizna a la mañana y calor a la tarde contaban como tormenta.
 */
export const STORM_MM = 0.5;
export const WET_CAPE = 100;
/** Menos que esto en el día es «no llueve». */
export const WET_MM = 0.1;
/** El WINDEX es la ráfaga MÁXIMA posible: solo se mira con tormentas de al menos esta energía (J/kg). Criterio de Nubento. */
export const WINDEX_CAPE = 500;
/** Cortante 0–6 km (m/s) desde la que las tormentas se organizan; sin ella, las ráfagas severas son aisladas (criterio de Nubento). */
export const ORG_SHEAR_MS = 12.5;
/** SHIP con el que alcanza para granizo grande si además hay ambiente de supercelda, y desde el que suele caer el de 5 cm (SPC: 1,5 a 2). */
export const SHIP_CON_SUP = 0.5;
export const SHIP_CINCO_CM = 1.5;
/**
 * Índice de tornado desde el que el ambiente es poco favorable, favorable y muy favorable. Comparado con 76 tornados de acá:
 * llegan a 1 el 79 %, a 2 el 57 % y a 3 el 38 %; las tormentas comunes, el 25, el 8 y el 2,5 % (docs/tornados.md).
 */
export const TORNADO_NIVEL = [1, 2, 3];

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
  // Las corridas guardadas antes no traen el CAPE de los pasos con tormenta: se usa el del día hasta que llegue la nueva.
  const wet = (d.precip ?? 0) >= STORM_MM && (d.capeStorm ?? d.cape ?? 0) >= WET_CAPE;
  // Supercelda: el viento en altura en el MISMO momento en que el modelo da tormenta (no el máximo del día).
  const sup = (d.shearStorm ?? 0) >= SUP_SHEAR_MS;
  return {
    wet,
    /** Granizo grande: SHIP favorable, o algo de SHIP con ambiente de supercelda. El viento solo no alcanza. */
    hail: d.ship !== null && (d.ship >= SHIP_FAVORABLE || (sup && d.ship >= SHIP_CON_SUP)),
    ship1: d.ship !== null && d.ship > SHIP_FAVORABLE,
    ship4: d.ship !== null && d.ship > SHIP_VERY_HIGH,
    sup,
    /** Tornado: supercelda e índice favorable, los dos con tormenta. */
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
    cape: c('cape'), ship: c('ship'), capeStorm: c('capeStorm'), tor: c('tor'), shipDia: c('shipDia'), torDia: c('torDia'), shear: c('shear'), shear01: c('shear01'), lr75: c('lr75'), pwat: c('pwat'),
    shearStorm: c0('shearStorm'), windex: c0('windex'), tmax: c('tmax'), tmin: c('tmin'), peakHour: peak === null ? null : Math.round(peak), gust: c('gust'), precip: c('precip'), fzl: c('fzl'),
  };
}

/**
 * Qué tan probable, según cuántos modelos lo muestran (criterio de Nubento; no es una probabilidad calculada):
 * ninguno, muy baja; la mitad o menos, baja; más de la mitad, media; todos, alta (si son dos o más: uno solo no alcanza).
 */
export type Chance = 0 | 1 | 2 | 3;
export const CHANCE_TEXT: Record<Chance, string> = { 0: 'Muy baja', 1: 'Baja', 2: 'Media', 3: 'Alta' };
export const chanceOf = (n: number, of: number): Chance => (!n || !of ? 0 : of === 1 ? 2 : n === of ? 3 : n * 2 > of ? 2 : 1);
/**
 * Los seis niveles del mapa de riesgo (criterio de Nubento): juntan cuántos modelos lo muestran (Chance) con qué tan fuerte
 * es lo que muestran. Así dos modelos que apenas pasan el límite no se ven igual que tres con valores enormes.
 */
export type Grado = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const GRADOS = [6, 5, 4, 3, 2, 1] as const;
export const GRADO_TEXT: Record<Grado, string> = { 0: 'Casi nulo', 1: 'Muy bajo', 2: 'Bajo', 3: 'Medio', 4: 'Alto', 5: 'Muy alto', 6: 'Extremo' };
/** Lo mismo para el ambiente de tornados: nunca como riesgo ni probabilidad. */
export const TORNADO_GRADO: Record<Grado, string> = { 0: 'Sin señal', 1: 'Poco favorable', 2: 'Algo favorable', 3: 'Favorable', 4: 'Muy favorable', 5: 'Muy marcado', 6: 'Excepcional' };
/** Fuerza: 0 apenas pasa el límite, 1 clara, 2 grande, 3 enorme. «Extremo» pide todos los modelos y fuerza 3. */
export const gradoDe = (c: number, fuerza: number): Grado => (c ? [[1, 2, 2, 3], [2, 3, 4, 4], [3, 4, 5, 6]][c - 1][fuerza] : 0) as Grado;
/** Desde dónde se pasa a fuerza 1, 2 y 3: SHIP; ráfaga (km/h); CAPE × cortante de la tormenta (m³/s³); lluvia del día (mm). */
export const FUERZA = { granizo: [1, 1.5, 2.5], rafagas: [93, 110, 130], supercelda: [60_000, 100_000, 150_000], lluvia: [50, 80, 120] } as const;
/** Índice de tornado de cada nivel. De los 76 tornados comparados llega el 79, 66, 57, 38, 22 y 7 %; de las tormentas comunes, el 25, 14, 8, 2,5, 0,7 y 0,1 %. */
export const TORNADO_CORTES = [1, 1.5, 2, 3, 4, 6] as const;
/** Tornados: nunca como probabilidad. Dice qué tan favorable es el ambiente; aun así casi ninguna tormenta da uno. */
export const TORNADO_TEXT: Record<Chance, string> = { 0: 'Sin señal', 1: 'Poco favorable', 2: 'Algo favorable', 3: 'Favorable' };
/** Qué tan favorable es el ambiente: el valor del medio de los modelos. «Muy» solo si ninguno baja de favorable. Nunca más que la chance de tormenta. */
export function ambienteTornado(xs: number[], tormenta: Chance): Chance {
  const i = consensus(xs) ?? 0, c = TORNADO_NIVEL.filter((v) => i >= v).length;
  return Math.min(tormenta, c === 3 && Math.min(...xs) < TORNADO_NIVEL[1] ? 2 : c) as Chance;
}
/** Lo mismo en seis niveles. Con la tormenta dudosa no pasa de 2 o de 4, y con los modelos en desacuerdo, de 3. */
export function gradoTornado(xs: number[], tormenta: Chance): Grado {
  const i = consensus(xs) ?? 0, g = TORNADO_CORTES.filter((v) => i >= v).length;
  return Math.min([0, 2, 4, 6][tormenta], xs.length && Math.min(...xs) < TORNADO_NIVEL[1] ? 3 : 6, g) as Grado;
}

/**
 * Nivel del día (resumen propio de Nubento, no del SPC ni una probabilidad): 0 si ningún modelo da lluvia con
 * inestabilidad; si alguno la da, 1. Para pasar de ahí la tormenta tiene que ser al menos «media» (más de la mitad de los
 * modelos). Sube a 2 si también es al menos «media» la señal de granizo grande, o si el día «de acuerdo» entre modelos
 * (consensusDay) tiene SHIP > 1 o ráfagas de tormenta severa (del modelo o WINDEX), y a 3 con SHIP > 4, ráfagas de 121 km/h del modelo,
 * o supercelda junto con granizo de 5 cm o ráfagas posibles de 121 km/h. El WINDEX solo no alcanza.
 * El viento en altura solo (señal de supercelda sin granizo ni ráfagas) no cuenta: en verano hay casi todos los días en el
 * centro del país y «fuertes» salía siempre. Se sigue viendo en la fila de superceldas.
 * El ambiente de tornado no cuenta: se ve solo en su mapa y no puede cambiar un aviso.
 */
export function dayLevel(days: ModelDay[]): { level: DayLevel; wet: number; of: number } {
  const wet = days.filter((d) => daySignals(d).wet).length;
  let level: DayLevel = 0;
  if (wet) level = 1;
  if (chanceOf(wet, days.length) >= 2) {
    const p = dayProbs(days), c = daySignals(p.cd);
    if (p.hail.c >= 2 || c.ship1 || c.gust || c.stormGust) level = 2;
    if (c.ship4 || c.gustSig || (c.sup && (c.ship1 || c.stormGustSig))) level = 3;
  }
  return { level, wet, of: days.length };
}

/** El nivel en palabras. Si solo los menos dan tormentas, «posibles» suena a más de lo que es. */
export const nivelTexto = (L: { level: DayLevel; wet: number; of: number }): string => (L.level === 1 && chanceOf(L.wet, L.of) === 1 ? 'Pocas chances de tormentas' : LEVEL_TEXT[L.level]);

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
  const cd = consensusDay(ds), sup = tope(p((_, s) => s.wet && s.sup, (d) => d.shear !== null)), sgust = tope(p((_, s) => s.wet && s.stormGust, (d) => d.lr75 !== null));
  const ts = ds.flatMap((d) => (typeof d.tor === 'number' ? [d.tor] : []));
  return {
    cd,
    storm,
    tor: { n: ts.filter((x) => x >= TORNADO_NIVEL[1]).length, of: ts.length, c: ambienteTornado(ts, storm.c) },
    hail: tope(p((_, s) => s.wet && s.hail, (d) => d.ship !== null)),
    hail4: tope(p((_, s) => s.wet && s.ship4, (d) => d.ship !== null)),
    gust: p((_, s) => s.wet && s.gust),
    gust2: p((_, s) => s.wet && s.gustSig),
    // Ráfagas que podría dar una tormenta (WINDEX): solo ECMWF y GFS (los que tienen niveles; el ICON no). Es un máximo
    // posible: sin viento en altura que organice la tormenta no pasa de «media».
    sgust: { ...sgust, c: Math.min(sgust.c, (cd.shear ?? 0) >= ORG_SHEAR_MS ? 3 : 2) as Chance },
    sgust2: tope(p((_, s) => s.wet && s.stormGustSig, (d) => d.lr75 !== null)),
    sup,
    rain: p((d) => (d.precip ?? 0) >= RAIN_MM),
  };
}

/** SHIP del SPC. Devuelve null si falta algún dato. */
export function ship(mucape: number, wMu: number, lr75: number, t500C: number, shear: number, fzlAgl: number): number | null {
  if (![mucape, wMu, lr75, t500C, shear, fzlAgl].every(Number.isFinite)) return null;
  if (mucape <= 0) return 0;
  const s = Math.min(27, Math.max(7, shear));
  const w = Math.min(13.6, Math.max(11, wMu));
  const t = Math.min(-5.5, t500C);
  let v = (mucape * w * lr75 * -t * s) / 42_000_000;
  if (mucape < 1300) v *= mucape / 1300;
  if (lr75 < 5.8) v *= lr75 / 5.8;
  if (fzlAgl < 2400) v *= Math.max(0, fzlAgl) / 2400;
  return Math.max(0, v);
}
