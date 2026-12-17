/**
 * Modelo normalizado de radar meteorológico. Compartido entre servidor y cliente:
 * el cliente nunca ve las respuestas originales del proveedor.
 *
 * Todo lo que se muestra es OBSERVADO por el radar (reflectividad, velocidad Doppler, ZDR), no lluvia
 * medida: la relación entre dBZ y mm/h depende del tipo de precipitación y tiene error grande con granizo.
 */
import type { SourceStatus } from './warnings.ts';

/** Un radar. */
export interface RadarSite {
  /** Código del proveedor (p. ej. "RMA18"). */
  code: string;
  name: string;
  lat: number;
  lon: number;
  /** Alcance nominal en km (240 para los radares de WebMet). */
  rangeKm: number;
  /** Caja aproximada de cobertura [oeste, sur, este, norte]: para saber qué radares cubren la vista. */
  extent: [number, number, number, number];
}

/** Un barrido de un radar, listo para dibujar como teselas. */
export interface RadarFrame {
  /** Id del barrido en el proveedor (el "cogId" de WebMet). */
  id: number;
  radar: string;
  /** Hora de observación, ISO UTC. */
  time: string;
  /** Extensión de la imagen [oeste, sur, este, norte]. */
  bbox: [number, number, number, number];
  /** Valores mínimo y máximo del barrido en la unidad del producto (dBZ, m/s, dB), si el proveedor los informa. */
  min: number | null;
  max: number | null;
  /** Volumen / barrido dentro de la estrategia de escaneo ("01", "02"…). */
  vol: string | null;
  /** Alcance de este barrido en km (radar_coverage_m), si el proveedor lo informa. */
  rangeKm?: number | null;
  /** Productos calculados de dos variables (granizo): id del barrido de la otra variable, de la misma hora. */
  pair?: number;
  /** Lluvia acumulada: cuántos barridos entran en la suma de 1 h y de 3 h hasta este, y qué parte de la ventana cubren (0–1). */
  acc?: Partial<Record<'1' | '3' | '24', { n: number; coverage: number }>>;
}

/**
 * Alcance de los barridos: 'normal' (~240 km, más detalle; el modo "C+D" del visor de WebMet) o 'largo'
 * (~450 km, barrido de vigilancia con menos detalle, solo reflectividad; el modo "VIG").
 */
export type RadarRange = 'normal' | 'largo';

/** Escala de colores de las teselas: `colors` se reparte en partes iguales entre vmin y vmax. */
export interface RadarLegend {
  colormap: string;
  vmin: number;
  vmax: number;
  colors: string[];
}

export type RadarProductId = 'colmax' | 'dbzh' | 'vrad' | 'zdr' | 'lluvia' | 'granizo' | 'acumulado' | 'rotacion' | 'divergencia' | 'srv';

/** Una variable que miden los radares (reflectividad, velocidad Doppler…), con su escala de colores. */
export interface RadarProduct {
  id: RadarProductId;
  /** Nombre completo, p. ej. "Reflectividad máxima (COLMAX)". */
  name: string;
  /** Nombre corto para la barra, p. ej. "Z máx". */
  short: string;
  unit: string;
  /** Qué muestra, en una frase. */
  help: string;
  /** El proveedor publica una versión filtrada (sin ecos de terreno ni ruido). */
  filterable: boolean;
  /** Alcance típico de este producto en km (la velocidad Doppler llega menos lejos). */
  rangeKm: number;
  /** Paleta oficial de WebMet para este producto (la opción "WebMet" del selector de paletas). */
  legend: RadarLegend | null;
  /**
   * Paleta con que vienen pintadas las teselas: un color distinto por escalón, para leer el valor de cada
   * píxel (índice i → vmin + i·(vmax−vmin)/(n−1)) y volver a pintarlo con la paleta elegida.
   */
  encoding: RadarLegend | null;
  /** Valores marcados en la escala. */
  ticks: number[];
  /** Palabras debajo de la escala: posición (en la unidad del producto) y texto. */
  words: { at: number; text: string }[];
  /** Con el filtro activo, la escala arranca acá (por debajo el proveedor no publica dato). */
  filteredFrom: number | null;
  /** Aclaración (p. ej. qué radares lo miden). */
  note: string | null;
  /** Teselas servidas por Nubento: reemplazar {id}, {z}, {x}, {y}. */
  tileTemplate: string;
  /** Hay barridos de largo alcance (vigilancia) para este producto. */
  longRange: boolean;
  /**
   * Producto calculado por Nubento a partir de otro (no lo publica el proveedor): usa los barridos y teselas de
   * `source` y transforma cada valor. Null: producto del proveedor, tal cual.
   */
  derived: RadarDerived | null;
  /** Alcance típico de los barridos de largo alcance (km). */
  longRangeKm: number | null;
}

/**
 * Cómo se calcula un producto de Nubento:
 *  - lluvia: cada valor de `source` (dBZ) pasa a mm/h.
 *  - granizo: HDR, de `source` (ZDR) y `pair` (Z 0,5°) del mismo barrido, píxel a píxel.
 *  - rotacion: AzShear de `source` (velocidad), solo donde `pair` (Z 0,5°) tiene eco, píxel a píxel.
 *  - divergencia: divergencia radial de `source` (velocidad), solo donde `pair` tiene eco (reventones, ráfagas).
 *  - srv: la velocidad `source` menos el movimiento medio de las tormentas (núcleos del OHMC) en la dirección del haz.
 *  - acumulado: lluvia de 1 h o 3 h sumada en el servidor con los barridos de `source` (ver shared/acumulado.ts).
 */
export type RadarDerived =
  | { kind: 'lluvia'; source: RadarProductId }
  | { kind: 'granizo'; source: RadarProductId; pair: RadarProductId }
  | { kind: 'acumulado'; source: RadarProductId }
  | { kind: 'rotacion'; source: RadarProductId; pair: RadarProductId }
  | { kind: 'divergencia'; source: RadarProductId; pair: RadarProductId }
  | { kind: 'srv'; source: RadarProductId; pair: RadarProductId };

/** GET /api/radar */
export interface RadarInfoResponse {
  generatedAt: string;
  /** true si los datos son simulados (modo desarrollo). La UI lo tiene que decir siempre. */
  simulation: boolean;
  attribution: string;
  products: RadarProduct[];
  radars: RadarSite[];
  /** Nivel de zoom de máximo detalle de las teselas del proveedor. */
  nativeZoom: number;
  status: SourceStatus;
}

/** GET /api/radar/cuadros?radares=A,B&producto=colmax&filtro=1 */
/** Cuánto para atrás se puede pedir (min): la barra de tiempo llega hasta acá. WebMet guarda varios días. */
export const HISTORY_MIN = [30, 60, 120, 180, 360] as const;
export type HistoryMin = (typeof HISTORY_MIN)[number];

export interface RadarFramesResponse {
  generatedAt: string;
  simulation: boolean;
  product: RadarProductId;
  /** Si los barridos son la versión filtrada (false también cuando el producto no tiene filtro). */
  filtered: boolean;
  /** Alcance de los barridos devueltos ('largo' solo si el producto lo tiene). */
  range: RadarRange;
  frames: RadarFrame[];
  status: SourceStatus;
}

/**
 * Núcleo convectivo calculado por el OHMC con el volumen completo del radar (todas las elevaciones), de
 * /api/v1/tops-cores de WebMet. Observado (procesado por el OHMC), no estimado por Nubento.
 */
export interface StormCore {
  lon: number;
  lat: number;
  /** Intensidad del núcleo (dBZ, la que usa el OHMC para separarlos). */
  dbz: number;
  /** Máximo dentro del núcleo (dBZ), si viene. */
  maxDbz: number | null;
  /**
   * Altura del tope (m sobre el radar): el nivel más alto de la grilla 3D del OHMC (cada ~586 m) con eco
   * (≥ ~30 dBZ) en la columna del núcleo.
   */
  topM: number | null;
  /** Reflectividad en ese tope (dBZ). */
  topDbz: number | null;
  /** Contorno del núcleo ([lon, lat]), si viene. */
  ring?: [number, number][];
  /** Granizo estimado por Nubento (núcleo + tope + isotermas del GFS); falta si no hay tope o isotermas. */
  hail?: StormHail;
}

/** Estimación aproximada de granizo de un núcleo (ver server/estimar-granizo.ts). */
export interface StormHail {
  /** Probabilidad de granizo, 0 a 1 (Waldvogel). */
  poh: number;
  /** Tamaño máximo esperado aproximado (mm, MESH con perfil de dos puntos). */
  mesh: number;
  /** Densidad de VIL (g/m³). */
  vild: number;
  /** Alturas usadas (m s.n.m.): 45 dBZ estimada, isoterma de 0 °C y de −20 °C, tope. */
  h45: number | null;
  h0: number;
  hm20: number;
  top: number;
}

export interface StormCoresRecord {
  radar: string;
  /** Hora del volumen (ISO UTC): la misma que la del barrido de la estrategia/volumen indicados. */
  time: string;
  strategy: string | null;
  vol: string | null;
  cores: StormCore[];
}

/** GET /api/radar/topes?radares=RMA1,RMA2 */
export interface RadarTopsResponse {
  generatedAt: string;
  records: StormCoresRecord[];
  /** Corrida del GFS usada para las isotermas (si se pudo bajar). */
  gfs?: { run: string; valid: string };
}
