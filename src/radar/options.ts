/**
 * Opciones del radar elegidas por el usuario. Cada cosa que se transforma o se oculta tiene su opción;
 * se guardan solo en este navegador.
 */
import { HISTORY_MIN, type HistoryMin, type RadarProductId } from '../../shared/radar.ts';
import type { Family } from './paletas.ts';

export interface RadarOptions {
  enabled: boolean;
  /** Qué variable mostrar: reflectividad máxima, a 0,5°, velocidad Doppler o ZDR. */
  product: RadarProductId;
  /**
   * Alcance: 'normal' (~240 km, más detalle) o 'largo' (~450 km, barrido de vigilancia con menos detalle).
   * Largo solo existe en reflectividad; con velocidad o ZDR se usa el normal.
   */
  range: 'normal' | 'largo';
  /** Usar la versión filtrada por WebMet (sin ecos de terreno ni ruido). Apagado: dato crudo. */
  filter: boolean;
  /**
   * Hi-Res: interpola los valores entre celdas y dibuja el doble de puntos. No baja más datos ni agrega
   * información (WebMet publica una grilla de ~1,2 km): solo se ve más prolijo.
   */
  hiRes: boolean;
  /**
   * Radares superpuestos en reflectividad: 'max' muestra el valor más alto de los dos (lo usual en mosaicos),
   * 'nearest' el del radar más cercano. Velocidad y ZDR usan siempre el más cercano.
   */
  merge: 'max' | 'nearest';
  /**
   * Al alejar el mapa, armar cada tesela con las de detalle quedándose con lo más intenso de cada zona
   * (WebMet promedia y esconde los núcleos). Apagado: las teselas de zoom bajo de WebMet, tal cual.
   */
  keepPeaks: boolean;
  /** Lluvia estimada: relación Z‑R (convectiva o Marshall‑Palmer). */
  lluviaZR: 'conv' | 'mp';
  /** Lluvia estimada: no sumar por encima de 53 dBZ (posible granizo). */
  lluviaTope: boolean;
  /** Lluvia acumulada: ventana en horas (la fórmula Z‑R y el tope son los de la lluvia estimada). */
  acumHoras: 1 | 3 | 24;
  /** Rotación: traza (lo más fuerte de los últimos N minutos, sin animación); 0 = el barrido. */
  rotacionTraza: 0 | 30 | 60 | 90;
  /** Granizo y divergencia con traza: lo más fuerte de cada punto en esos minutos (0: sin traza). */
  granizoTraza: 0 | 30 | 60 | 90;
  divergenciaTraza: 0 | 30 | 60 | 90;
  /** Rotación: calcular solo donde hay eco (Z ≥ 15 dBZ): sin eco, la velocidad es ruido. */
  rotacionEco: boolean;
  /** Rotación: la reflectividad en gris debajo. */
  rotacionFondo: boolean;
  /** Rotación: solo la ciclónica (horaria en el hemisferio sur) o las dos. */
  rotacionSentido: 'ciclonica' | 'ambas';
  /** Seguimiento: datos de cada tormenta (rayos por minuto, salto de rayos, tope y granizo del OHMC). */
  nowcastCeldas: boolean;
  /** Topes de las tormentas (OHMC): un punto por tormenta con el color de la altura del eco. */
  topes: boolean;
  /** Nubes del satélite GOES-19 (infrarrojo) debajo del radar. */
  satelite: boolean;
  /** Lluvia estimada por satélite (calibrada con los radares), donde no llega el radar. */
  lluviaSat: boolean;
  /** Tormentas fuertes por satélite: topes que sobresalen (Bedka y otros 2010) y sus rayos. */
  tormentasSat: boolean;
  /** Megarrayos: recorrido de los rayos de 100 km o más (GLM). */
  megarrayos: boolean;
  /** Inestabilidad del satélite (CAPE del GOES-19, cielo despejado). */
  capeSat: boolean;
  /** Nubes: foto de día e infrarrojo en grises de noche, o topes fríos en colores (infrarrojo realzado). */
  satEstilo: 'foto' | 'color' | 'vapor';
  /** Granizo: marcar solo donde además hay eco fuerte (Z ≥ 45 dBZ). Evita falsas señales por calibración de ZDR. */
  granizoEco: boolean;
  /** Granizo: la reflectividad en gris debajo, para ver dónde está la tormenta. */
  granizoFondo: boolean;
  /** Granizo: rayado con la probabilidad (POH) sobre cada núcleo del OHMC. */
  granizoPoh: boolean;
  /** Granizo por tormenta: colorear por probabilidad o por tamaño. */
  granizoColor: 'poh' | 'mesh';
  /** Pantalla dividida: cantidad de paneles y producto de los paneles 2 a 4. */
  split: 1 | 2 | 4;
  splitProducts: RadarProductId[];
  /** Paleta elegida para cada familia de producto (reflectividad, velocidad, ZDR). */
  palettes: Partial<Record<Family, string>>;
  /** Suavizado: interpola entre píxeles en vez de mostrar cuadraditos. Es solo visual, no agrega información. */
  smooth: boolean;
  opacity: number;
  /** Minutos hacia atrás de la barra de tiempo (animación y arrastre). */
  minutes: HistoryMin;
  /** Dibujar el alcance de cada radar (dónde hay y dónde no hay cobertura). */
  coverage: boolean;
  /**
   * Nowcasting: hacia dónde se mueven las tormentas si siguen igual (estimado comparando con el barrido anterior).
   * Solo en reflectividad y en el último cuadro.
   */
  nowcast: boolean;
  /** Minutos hacia adelante de la trayectoria estimada. */
  nowcastMin: 30 | 60;
  /** Qué núcleos seguir: 45 = tormentas fuertes (menos líneas), 35 = todas. */
  nowcastThr: 35 | 45;
  /** Cómo dibujar hacia dónde iría: zona sombreada (por dónde podría pasar), línea punteada o las dos. */
  nowcastStyle: 'barras' | 'zona' | 'linea' | 'ambas';
  /** Datos junto a cada tormenta seguida: dBZ máximo, rumbo y velocidad. */
  nowcastEtiqueta: boolean;
  /** Control de calidad del seguimiento: no seguir ecos que parecen falsos (interferencia, terreno, recién aparecidos). */
  nowcastQc: boolean;
  /** Rayos del satélite GOES-19 sobre el radar. */
  rayos: boolean;
  /** Cuántos minutos hacia atrás. */
  rayosMin: 5 | 15 | 30 | 60;
  /** Símbolo: rayo chiquito o punto. */
  rayosSimbolo: 'rayo' | 'punto';
  /** Tamaño de los símbolos. */
  rayosTam: 'chico' | 'normal' | 'grande' | 'enorme';
  /** Destello (anillo que se agranda) sobre los rayos de menos de 1 minuto. */
  rayosDestello: boolean;
  /** Densidad: en vez de cada rayo, cuántos cayeron en cada cuadro de 0,1° (~10 km) en la ventana. */
  rayosDensidad: boolean;
  /** 'radar': al animar el radar, los rayos muestran la misma hora que el cuadro. 'ahora': siempre los últimos. */
  rayosTiempo: 'radar' | 'ahora';
  /** Horas de rayos que se guardan en este navegador para el historial (0 = no guardar; lo viejo se borra solo). */
  rayosGuardar: 0 | 1 | 6 | 24;
}

export const PRODUCT_IDS: RadarProductId[] = ['colmax', 'dbzh', 'vrad', 'zdr', 'lluvia', 'granizo', 'rotacion', 'divergencia', 'srv', 'acumulado'];

export const DEFAULT_OPTIONS: RadarOptions = {
  enabled: true,
  product: 'colmax',
  filter: true,
  range: 'normal',
  hiRes: true,
  merge: 'max',
  keepPeaks: true,
  palettes: {},
  lluviaZR: 'conv',
  lluviaTope: true,
  acumHoras: 1,
  rotacionTraza: 0,
  granizoTraza: 0,
  divergenciaTraza: 0,
  rotacionEco: true,
  rotacionFondo: true,
  rotacionSentido: 'ciclonica',
  nowcastCeldas: true,
  topes: false,
  satelite: false,
  lluviaSat: false,
  tormentasSat: false,
  megarrayos: false,
  capeSat: false,
  satEstilo: 'foto',
  granizoEco: true,
  granizoFondo: true,
  granizoPoh: true,
  granizoColor: 'poh',
  split: 1,
  splitProducts: ['vrad', 'zdr', 'granizo'],
  smooth: true,
  opacity: 0.8,
  minutes: 60,
  coverage: false,
  nowcast: false,
  nowcastMin: 60,
  nowcastThr: 45,
  nowcastStyle: 'ambas',
  nowcastEtiqueta: true,
  nowcastQc: true,
  rayos: false,
  rayosMin: 15,
  rayosSimbolo: 'rayo',
  rayosTam: 'normal',
  rayosDestello: true,
  rayosDensidad: false,
  rayosTiempo: 'radar',
  rayosGuardar: 6,
};

/** Tiempo entre cuadros de la animación (ms): rápida, sin opción. */
export const FRAME_MS = 320;

const KEY = 'nb.radar';

export function loadOptions(): RadarOptions {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const o = { ...DEFAULT_OPTIONS, ...v } as RadarOptions;
    if ((o.minutes as number) === 90) o.minutes = 120; // opción vieja
    if (!(HISTORY_MIN as readonly number[]).includes(o.minutes)) o.minutes = DEFAULT_OPTIONS.minutes;
    o.opacity = Math.min(1, Math.max(0.2, Number(o.opacity) || DEFAULT_OPTIONS.opacity));
    if (!PRODUCT_IDS.includes(o.product)) o.product = DEFAULT_OPTIONS.product;
    if (o.nowcastMin !== 30 && o.nowcastMin !== 60) o.nowcastMin = DEFAULT_OPTIONS.nowcastMin;
    if (o.nowcastThr !== 35 && o.nowcastThr !== 45) o.nowcastThr = DEFAULT_OPTIONS.nowcastThr;
    if (!['barras', 'zona', 'linea', 'ambas'].includes(o.nowcastStyle)) o.nowcastStyle = DEFAULT_OPTIONS.nowcastStyle;
    if (![5, 15, 30, 60].includes(o.rayosMin)) o.rayosMin = DEFAULT_OPTIONS.rayosMin;
    if (o.rayosSimbolo !== 'rayo' && o.rayosSimbolo !== 'punto') o.rayosSimbolo = DEFAULT_OPTIONS.rayosSimbolo;
    if (o.satEstilo !== 'foto' && o.satEstilo !== 'color' && o.satEstilo !== 'vapor') o.satEstilo = DEFAULT_OPTIONS.satEstilo;
    if (!['chico', 'normal', 'grande', 'enorme'].includes(o.rayosTam)) o.rayosTam = DEFAULT_OPTIONS.rayosTam;
    if (o.rayosTiempo !== 'radar' && o.rayosTiempo !== 'ahora') o.rayosTiempo = DEFAULT_OPTIONS.rayosTiempo;
    if (![0, 1, 6, 24].includes(o.rayosGuardar)) o.rayosGuardar = DEFAULT_OPTIONS.rayosGuardar;
    if (o.lluviaZR !== 'conv' && o.lluviaZR !== 'mp') o.lluviaZR = DEFAULT_OPTIONS.lluviaZR;
    if (o.acumHoras !== 1 && o.acumHoras !== 3 && o.acumHoras !== 24) o.acumHoras = DEFAULT_OPTIONS.acumHoras;
    for (const k of ['rotacionTraza', 'granizoTraza', 'divergenciaTraza'] as const) if (![0, 30, 60, 90].includes(o[k])) o[k] = DEFAULT_OPTIONS[k];
    if (o.rotacionSentido !== 'ciclonica' && o.rotacionSentido !== 'ambas') o.rotacionSentido = DEFAULT_OPTIONS.rotacionSentido;
    if (o.range !== 'normal' && o.range !== 'largo') o.range = DEFAULT_OPTIONS.range;
    if (o.merge !== 'max' && o.merge !== 'nearest') o.merge = DEFAULT_OPTIONS.merge;
    if (o.granizoColor !== 'poh' && o.granizoColor !== 'mesh') o.granizoColor = DEFAULT_OPTIONS.granizoColor;
    if (o.split !== 1 && o.split !== 2 && o.split !== 4) o.split = DEFAULT_OPTIONS.split;
    o.splitProducts = DEFAULT_OPTIONS.splitProducts.map((d, i) => (Array.isArray(o.splitProducts) && PRODUCT_IDS.includes(o.splitProducts[i]) ? o.splitProducts[i] : d));
    o.palettes = o.palettes && typeof o.palettes === 'object' ? { ...o.palettes } : {};
    for (const k of ['enabled', 'hiRes', 'smooth', 'coverage', 'nowcast', 'keepPeaks', 'rayos', 'nowcastQc', 'rayosDestello', 'lluviaTope', 'granizoEco', 'granizoFondo', 'granizoPoh', 'rotacionEco', 'rotacionFondo', 'nowcastCeldas', 'topes', 'satelite', 'lluviaSat', 'tormentasSat', 'capeSat', 'megarrayos', 'rayosDensidad'] as const) o[k] = Boolean(o[k] ?? DEFAULT_OPTIONS[k]);
    // El filtro de ruido de WebMet va siempre prendido (sin opción): los ecos falsos daban lluvia y tormentas que no eran.
    o.filter = true;
    return o;
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

/** Minutos de traza del producto (0: sin traza): rotación, granizo y divergencia se pueden ver como traza. */
export function traceOf(kind: string | undefined, o: RadarOptions): number {
  return kind === 'rotacion' ? o.rotacionTraza : kind === 'granizo' ? o.granizoTraza : kind === 'divergencia' ? o.divergenciaTraza : 0;
}

export function saveOptions(o: RadarOptions) {
  localStorage.setItem(KEY, JSON.stringify(o));
}
