/**
 * Productos de radar de WebMet que ofrece Nubento. Todo sale de respuestas reales (16/12/2026, ver
 * docs/fuentes-webmet.md y server/test/fixtures/webmet/productos-real.json):
 *  - /products: nombre, unidad, rango, y `see_in_open` (WebMet los muestra en su visor público).
 *    Solo se usan los públicos: KDP, RHOHV y WRAD existen pero WebMet los marca como no públicos.
 *  - Las claves terminadas en "o" son la versión "sin filtrar"; sin "o", la filtrada por WebMet.
 *    VRAD solo tiene barridos sin filtrar (VRADo): /products?strategy&vol_nr no lista VRAD.
 *  - `style`: la paleta que /colormap/info da por defecto (la del visor de WebMet): es la paleta "WebMet" de Nubento.
 *  - `encode`: la paleta con que se PIDEN las teselas. Tiene un color distinto para cada uno de sus 256 escalones,
 *    así el navegador lee el valor de cada píxel y lo pinta con la paleta que elija el usuario
 *    (comprobado 16/12/2026: el 100 % de los píxeles de teselas reales coincide exacto con la tabla).
 *    grc_rain (dBZ, 255 colores distintos), grc_vrad (VRADo: su paleta oficial OHMC_VRAD tiene solo 15),
 *    grc_zdr (256 distintos).
 *  - Palabras de la escala: resumidas de las `references` de /products (las de dBZ, de Nubento).
 */
import type { RadarDerived, RadarProductId } from '../../../shared/radar.ts';
import type { CogStyle } from './parse.ts';

export interface ProductDef {
  id: RadarProductId;
  name: string;
  short: string;
  unit: string;
  help: string;
  /** Clave de WebMet de la versión filtrada (null si no existe) y de la versión cruda. */
  filteredKey: string | null;
  rawKey: string;
  style: CogStyle;
  encode: CogStyle;
  rangeKm: number;
  ticks: number[];
  words: { at: number; text: string }[];
  filteredFrom: number | null;
  note: string | null;
  /** WebMet tiene barridos de largo alcance (vigilancia) de este producto: solo reflectividad. */
  longRange: boolean;
  /** Calculado por Nubento a partir de otro producto (ver src/radar/derivados.ts). */
  derived?: RadarDerived;
}

const DBZ_WORDS = [
  { at: 15, text: 'débil' },
  { at: 35, text: 'moderada' },
  { at: 50, text: 'fuerte' },
  { at: 62, text: 'granizo?' },
];

export const PRODUCTS: ProductDef[] = [
  {
    id: 'colmax',
    name: 'Reflectividad máxima (COLMAX)',
    short: 'Z máx',
    unit: 'dBZ',
    help: 'El eco más fuerte en toda la altura de la nube: muestra mejor los núcleos de tormenta, aunque la lluvia todavía no llegue al suelo.',
    filteredKey: 'COLMAX',
    rawKey: 'COLMAXo',
    style: { colormap: 'OHMC_dBZ', vmin: -30, vmax: 70 },
    encode: { colormap: 'grc_rain', vmin: -30, vmax: 70 },
    rangeKm: 240,
    ticks: [-20, 0, 20, 30, 40, 50, 60],
    words: DBZ_WORDS,
    filteredFrom: 10,
    note: null,
    longRange: true,
  },
  {
    id: 'dbzh',
    name: 'Reflectividad a 0,5° (DBZH)',
    short: 'Z 0,5°',
    unit: 'dBZ',
    help: 'El barrido más bajo: lo más parecido a lo que cae. Lejos del radar el haz pasa cada vez más alto.',
    filteredKey: 'DBZH',
    rawKey: 'DBZHo',
    style: { colormap: 'OHMC_dBZ', vmin: -30, vmax: 70 },
    encode: { colormap: 'grc_rain', vmin: -30, vmax: 70 },
    rangeKm: 240,
    ticks: [-20, 0, 20, 30, 40, 50, 60],
    words: DBZ_WORDS,
    filteredFrom: 10,
    note: null,
    longRange: true,
  },
  {
    id: 'vrad',
    name: 'Velocidad Doppler (VRAD)',
    short: 'Velocidad',
    unit: 'm/s',
    help: 'Viento a lo largo del haz del radar: colores fríos se acercan, cálidos se alejan. Si quedan pegados en poco espacio, puede haber rotación.',
    filteredKey: null,
    rawKey: 'VRADo',
    style: { colormap: 'OHMC_VRAD', vmin: -30, vmax: 30 },
    encode: { colormap: 'grc_vrad', vmin: -30, vmax: 30 },
    // radar_coverage_m de los barridos VRADo reales: 116580 m.
    rangeKm: 117,
    ticks: [-30, -15, 0, 15, 30],
    words: [
      { at: -20, text: '← se acerca' },
      { at: 0, text: '±2' },
      { at: 20, text: 'se aleja →' },
    ],
    filteredFrom: null,
    note: 'WebMet la publica solo sin filtrar, y llega hasta unos 117 km del radar.',
    longRange: false,
  },
  {
    id: 'zdr',
    name: 'Reflectividad diferencial (ZDR)',
    short: 'ZDR',
    unit: 'dB',
    help: 'Forma de lo que cae: alto, gotas grandes y achatadas; cerca de 0, granizo, llovizna o nieve. Muy alto suele ser ruido o insectos.',
    filteredKey: 'ZDR',
    rawKey: 'ZDRo',
    style: { colormap: 'grc_zdr', vmin: -5, vmax: 10.5 },
    encode: { colormap: 'grc_zdr', vmin: -5, vmax: 10.5 },
    rangeKm: 240,
    ticks: [0, 2, 4, 6, 8],
    words: [
      { at: 0, text: 'granizo?' },
      { at: 4, text: 'lluvia' },
      { at: 8, text: 'ruido' },
    ],
    filteredFrom: null,
    note: 'Solo los radares RMA (AR5 y AR7 no lo publican).',
    longRange: false,
  },
  {
    // Calculado en el navegador desde DBZH (mismos barridos y teselas): ver src/radar/derivados.ts.
    id: 'lluvia',
    name: 'Lluvia estimada (desde Z a 0,5°)',
    short: 'Lluvia',
    unit: 'mm/h',
    help: 'Cuánto llueve ahora, en milímetros por hora, calculado por Nubento desde la reflectividad del barrido más bajo (relación Z‑R). Es una estimación: no hay pluviómetros detrás.',
    filteredKey: 'DBZH',
    rawKey: 'DBZHo',
    style: { colormap: 'OHMC_dBZ', vmin: -30, vmax: 70 },
    encode: { colormap: 'grc_rain', vmin: -30, vmax: 70 },
    rangeKm: 240,
    ticks: [0.5, 1, 2, 5, 10, 20, 50, 100],
    words: [
      { at: 0.5, text: 'débil' },
      { at: 5, text: 'moderada' },
      { at: 20, text: 'fuerte' },
      { at: 80, text: 'torrencial' },
    ],
    filteredFrom: null,
    note: 'Estimado por Nubento: en banda C la lluvia fuerte atenúa la señal y detrás de un núcleo se subestima.',
    longRange: true,
    derived: { kind: 'lluvia', source: 'dbzh' },
  },
  {
    // Calculado en el navegador con ZDR y Z del mismo barrido (solo RMA): ver src/radar/derivados.ts.
    id: 'granizo',
    name: 'Señal de granizo (HDR, desde Z y ZDR)',
    short: 'Granizo',
    unit: 'dB',
    help: 'Dónde el radar ve eco muy fuerte con gotas que no se achatan (ZDR bajo): la firma típica del granizo. Calculado por Nubento con el índice HDR (Aydin, 1986). Es una señal, no una probabilidad ni un tamaño.',
    filteredKey: 'ZDR',
    rawKey: 'ZDRo',
    style: { colormap: 'grc_zdr', vmin: -5, vmax: 10.5 },
    encode: { colormap: 'grc_zdr', vmin: -5, vmax: 10.5 },
    rangeKm: 240,
    ticks: [0, 10, 20, 30],
    words: [
      { at: 0, text: 'débil' },
      { at: 10, text: 'moderada' },
      { at: 21, text: 'fuerte' },
    ],
    filteredFrom: null,
    note: 'Solo radares RMA (AR5 y AR7 no publican ZDR). Señal estimada por Nubento píxel a píxel; la probabilidad (POH) y el tamaño (MESH aprox.) van por tormenta, con los núcleos del OHMC y las isotermas del GFS.',
    longRange: false,
    derived: { kind: 'granizo', source: 'zdr', pair: 'dbzh' },
  },
  {
    // Calculado en el navegador con la velocidad y la Z del mismo barrido: ver azShearField en src/radar/derivados.ts.
    id: 'rotacion',
    name: 'Rotación (AzShear, desde la velocidad)',
    short: 'Rotación',
    unit: '10⁻³ s⁻¹',
    help: 'Dónde la velocidad Doppler cambia de golpe de un costado al otro: la marca de una tormenta que rota (mesociclón). Calculado por Nubento con la cizalladura azimutal (AzShear). Es una señal, no una detección de tornados.',
    filteredKey: null,
    rawKey: 'VRADo',
    style: { colormap: 'OHMC_VRAD', vmin: -30, vmax: 30 },
    encode: { colormap: 'grc_vrad', vmin: -30, vmax: 30 },
    rangeKm: 117,
    // Escala calibrada contra MRMS para la grilla de WebMet (ver ROT_RANGE en src/radar/derivados.ts).
    ticks: [3, 4, 6, 8, 10, 12],
    // «débil» (3–4) no entra al lado de «moderada»: queda implícito al principio de la escala.
    words: [
      { at: 4, text: 'moderada' },
      { at: 6, text: 'fuerte' },
      { at: 8, text: 'muy fuerte' },
    ],
    filteredFrom: null,
    note: 'Solo hasta ~117 km de cada radar (lo que llega la velocidad). Estimado por Nubento: en el hemisferio sur los mesociclones giran en sentido horario.',
    longRange: false,
    derived: { kind: 'rotacion', source: 'vrad', pair: 'dbzh' },
  },
  {
    // Calculado en el navegador: la velocidad menos el movimiento de las tormentas (ver srvField y stormMotion).
    id: 'srv',
    name: 'Velocidad relativa a la tormenta (SRV)',
    short: 'Vel. relativa',
    unit: 'm/s',
    help: 'La velocidad Doppler «vista desde la tormenta»: se le resta el movimiento medio de las tormentas, medido por Nubento con los núcleos del OHMC entre volúmenes. Así un giro (mesociclón) aparece como un par verde/rojo pegado, sin el sesgo de que la tormenta avanza hacia o desde el radar.',
    filteredKey: null,
    rawKey: 'VRADo',
    style: { colormap: 'OHMC_VRAD', vmin: -30, vmax: 30 },
    encode: { colormap: 'grc_vrad', vmin: -30, vmax: 30 },
    rangeKm: 117,
    ticks: [-30, -20, -10, 0, 10, 20, 30],
    words: [
      { at: -20, text: 'se acerca' },
      { at: 0, text: 'quieto' },
      { at: 20, text: 'se aleja' },
    ],
    filteredFrom: null,
    note: 'Solo hasta ~117 km de cada radar. Un solo movimiento para todas las tormentas de la zona (la mediana): una que vaya distinto queda con algo de sesgo.',
    longRange: false,
    derived: { kind: 'srv', source: 'vrad', pair: 'dbzh' },
  },
  {
    // Calculado en el navegador como la rotación, pero a lo largo del haz: ver azShearField (mode 'div').
    id: 'divergencia',
    name: 'Divergencia (reventones y ráfagas, desde la velocidad)',
    short: 'Divergencia',
    unit: '10⁻³ s⁻¹',
    help: 'Dónde el aire se abre cerca del suelo: la velocidad pasa de acercarse a alejarse del radar en poca distancia. Es la firma de un reventón (downburst) o del frente de ráfagas de una tormenta. Calculado por Nubento con la velocidad Doppler del barrido más bajo. Es una señal, no una medida del viento en superficie.',
    filteredKey: null,
    rawKey: 'VRADo',
    style: { colormap: 'OHMC_VRAD', vmin: -30, vmax: 30 },
    encode: { colormap: 'grc_vrad', vmin: -30, vmax: 30 },
    rangeKm: 117,
    ticks: [3, 4, 6, 8, 10, 12],
    words: [
      { at: 4, text: 'moderada' },
      { at: 6, text: 'fuerte' },
      { at: 8, text: 'reventón?' },
    ],
    filteredFrom: null,
    note: 'Solo hasta ~117 km de cada radar. Estimado por Nubento. Mira el barrido de 0,5°: cerca del radar está a pocos cientos de metros del suelo, lejos pasa alto y se pierden los reventones chicos.',
    longRange: false,
    derived: { kind: 'divergencia', source: 'vrad', pair: 'dbzh' },
  },
  {
    // Sumado por Nubento en el servidor con todos los barridos de DBZH de la ventana: ver shared/acumulado.ts.
    id: 'acumulado',
    name: 'Lluvia acumulada (1 h o 3 h, desde Z a 0,5°)',
    short: 'Acumulado',
    unit: 'mm',
    help: 'Cuánto llovió en la última hora o en las últimas 3 horas, en milímetros, sumando la lluvia estimada de cada barrido del radar. Es una estimación: no hay pluviómetros detrás.',
    filteredKey: 'DBZH',
    rawKey: 'DBZHo',
    style: { colormap: 'OHMC_dBZ', vmin: -30, vmax: 70 },
    encode: { colormap: 'grc_rain', vmin: -30, vmax: 70 },
    rangeKm: 240,
    ticks: [1, 2, 5, 10, 20, 50, 100, 200],
    words: [
      { at: 1, text: 'poco' },
      { at: 5, text: 'moderado' },
      { at: 20, text: 'mucho' },
      { at: 50, text: 'extremo' },
    ],
    filteredFrom: null,
    note: 'Estimado por Nubento sumando los barridos (~cada 9 min): una tormenta rápida puede dejar marcas en forma de cuentas entre barrido y barrido. Sin filtro, los ecos de terreno se suman como lluvia.',
    longRange: false,
    derived: { kind: 'acumulado', source: 'dbzh' },
  },
];

export const DEFAULT_PRODUCT: RadarProductId = 'colmax';

export const productById = (id: string | null | undefined): ProductDef | undefined => PRODUCTS.find((p) => p.id === id);

/** Clave de WebMet a pedir según el filtro elegido. */
export function webmetKey(p: ProductDef, filtered: boolean): string {
  return filtered && p.filteredKey ? p.filteredKey : p.rawKey;
}

/**
 * Estrategias de escaneo y volúmenes, como los pide el visor de WebMet (COVERAGE_MODES en js/v2/constants.js,
 * 16/12/2026): modo "C+D" (alcance normal, ~240 km) y modo "VIG" (vigilancia, largo alcance: RMA vol 04 y AR vol 01,
 * radar_coverage_m ~446 km, solo reflectividad; comprobado 17/12/2026, también en versión filtrada).
 */
const SCANS: Record<'normal' | 'largo', { prefix: string; strategy: string; vols: string[] }[]> = {
  normal: [
    { prefix: 'RMA', strategy: '0315', vols: ['01', '02'] },
    { prefix: 'AR', strategy: '1000', vols: ['02', '03'] },
  ],
  largo: [
    { prefix: 'RMA', strategy: '0315', vols: ['04'] },
    { prefix: 'AR', strategy: '1000', vols: ['01'] },
  ],
};

/** Alcance típico de los barridos de vigilancia (radar_coverage_m 446340 en RMA1, 17/12/2026). */
export const LONG_RANGE_KM = 446;

/** Combinaciones estrategia/volúmenes para un radar; si el prefijo no se conoce, todas (igual que el visor). */
export function scansFor(code: string, range: 'normal' | 'largo' = 'normal') {
  const own = SCANS[range].filter((s) => code.toUpperCase().startsWith(s.prefix));
  return own.length ? own : SCANS[range];
}
