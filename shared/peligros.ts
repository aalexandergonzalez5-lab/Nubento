/**
 * Qué puede traer cada tormenta: granizo (y de qué tamaño), ráfagas, supercelda y altura del tope. Junta lo que se VE
 * de la tormenta por satélite (topes que sobresalen, U/V fría, salto de rayos, si crece) con lo que dan los MODELOS para
 * ese lugar y ese día (SHIP, WINDEX, CAPE y cortante, el acuerdo entre ECMWF, GFS e ICON).
 *
 * Es un CRITERIO DE NUBENTO, no un producto oficial: el satélite no ve el granizo, ni la rotación, ni el viento en el
 * suelo. Se dice en palabras, nunca un porcentaje. Los pesos salen de comparar 6346 núcleos de tormenta con lo que vio el
 * radar (docs/calibracion-tormentas.md), y los de las ráfagas, con estaciones argentinas (docs/rafagas.md).
 */
import { numero } from './formato.ts';
import { CHANCE_TEXT, FUERZA, gradoDe, KT_MS, SUP_SUR, SUPERCELL_SHEAR_MS, type Chance, type Grado, type ModelDay } from './modelos.ts';
import { GRANIZO_NOMBRE, granizoTxt } from './tipo-precip.ts';
import type { SatStorm } from './tormentas-sat.ts';

export type PeligroId = 'granizo' | 'rafagas' | 'intensa' | 'supercelda' | 'altura';
export const PELIGROS: PeligroId[] = ['granizo', 'rafagas', 'intensa', 'supercelda', 'altura'];

/** Tamaño posible del granizo: 1 chico, 2 grande, 3 muy grande. */
export type Tamano = 1 | 2 | 3;
export const TAMANO: Record<Tamano, { cm: string; como: string; corto: string }> = {
  1: { cm: 'menos de 2 cm', como: 'como una arveja o una aceituna', corto: 'chico' },
  2: { cm: '2 a 5 cm', como: 'entre una nuez y una pelota de golf', corto: 'grande' },
  3: { cm: '5 cm o más', como: 'como un huevo o más grande', corto: 'muy grande' },
};

export interface Peligros {
  /** `frio`: hace frío ahí, así que puede ser graupel (granizoTxt). */
  granizo: { c: Chance; tam: Tamano; frio?: boolean };
  /** Tamaño estimado de la piedra más grande (cm), solo para la ficha: ni avisos ni mapa. De `cmDe` (la mitad de los casos) a `cm` (lo superó 1 de cada 10). Ausentes en lo guardado antes. */
  cm?: number | null;
  cmDe?: number;
  /** kmh: el techo que pone el aire de ese lugar según los modelos (WINDEX), no lo que va a soplar: para eso está `viento`. null: no lo dan. */
  rafagas: { c: Chance; kmh: number | null };
  supercelda: { c: Chance };
  /** Lluvia intensa: la que puede anegar en poco rato. `mmh`: la más fuerte que estima el satélite ahí; `mm`: lo que dejaría en un lugar si sigue a este paso. Ausente en lo guardado antes. */
  intensa?: { c: Chance; mmh: number | null; mm: number | null };
  /** Solo para la ficha: hasta cuánto podría soplar ESTA tormenta (km/h), velocidad de la corriente que sube (km/h) y cuánto pasa el tope la tropopausa (km). */
  viento?: number | null;
  /** Desde cuánto: la ráfaga se da de tanto a tanto (`vientoDe` a `viento`). Ausente en lo guardado antes. */
  vientoDe?: number;
  sube?: number | null;
  sobre?: number | null;
  /** Altura estimada del tope sobre el nivel del mar (km). null: falta el perfil del modelo. */
  altura: number | null;
  /** Lo que se tuvo en cuenta, en frases cortas. */
  ve: string[];
  modelos: string[];
  /** Lo que midieron las estaciones por donde pasa, y qué más se sumó (server/evidencia.ts). Ausentes si no hay nada. */
  abajo?: string[];
  suma?: string[];
  /** Lo medido ya dice que es por lo menos así de fuerte. */
  piso?: Clase;
}

/**
 * Los seis niveles del mapa para una tormenta que ya está. Lo que se ve pesa: nunca queda en «apenas» (fuerza 1 o más si es
 * probable), y en una severa lo que sea al menos «media» marca «alto». «Extremo» pide además que sea severa.
 */
export function gradosVivos(p: Peligros, clase: Clase, salto = false): Record<'granizo' | 'rafagas' | 'supercelda' | 'lluvia', Grado> {
  const n = (v: number | null | undefined, k: readonly number[]) => k.filter((x) => (v ?? 0) >= x).length;
  // Manda lo fuerte que es la tormenta: una común queda en «muy bajo» o, con algo probable, «bajo»; una fuerte no pasa de «medio».
  const de = (c: Chance, f: number, piso = clase === 3 ? 2 : 1) => (clase ? Math.min([0, 3, 5, 6][clase], gradoDe(c, Math.max(piso, f))) : Math.min(2, c)) as Grado;
  const enorme = p.granizo.tam === 3 && ((p.cm ?? 0) >= 7 || (clase === 3 && salto));
  return {
    granizo: de(p.granizo.c, enorme ? 3 : p.granizo.tam - 1),
    rafagas: de(p.rafagas.c, n(p.viento ?? p.rafagas.kmh, FUERZA.rafagas)),
    supercelda: de(p.supercelda.c, enorme && clase === 3 && p.granizo.c === 3 ? 3 : 1),
    lluvia: de(p.intensa?.c ?? 0, Math.max(n(p.intensa?.mmh, [25, 40, 80]), n(p.intensa?.mm, [30, 45, 80])), 1),
  };
}

/** El viento y el ambiente de los modelos a esa hora donde está la tormenta (server/providers/modelos: `CLAVES_VIENTO`). */
export interface VientoAhora { mu: number; mv: number; cu: number; cv: number; v5: number; h3: number; wi: number; /** El ambiente de esa hora: SHIP, índice de supercelda y gradiente 700–500 hPa. Pueden faltar. */ sh?: number; ro?: number; lr?: number; /** Altura del 0 °C sobre el suelo (m). Puede faltar. */ fz?: number; /** Los del modelo que menos ve. */ shMin?: number; roMin?: number }
/** La lluvia que estima el satélite en un núcleo: la más fuerte y el promedio de la zona de 10 mm/h o más (mm/h), el ancho de esa zona (km) y lo más que sumó en 1 h (mm). */
export interface LluviaNucleo { mmh: number; media: number; ancho: number; h1: number | null }
/** Lo propio de cada núcleo, además de lo que se ve en la imagen. Lo que falta no le baja nada. */
export interface Propio { viento?: VientoAhora | null; lluvia?: LluviaNucleo | null; /** Altura de la tropopausa (km). */ trop?: number | null; /** Hace frío en el suelo (bulbo húmedo ≤ TW_FRIO). */ frio?: boolean }

/** Lo demás que se sabe de una tormenta. Solo suma: lo que falta no le baja nada. */
export interface Evidencia {
  /** Ráfaga medida: 1 fuerte (74 km/h), 2 muy fuerte (93 km/h). */
  rafaga: 0 | 1 | 2;
  /** Granizo informado por un aeropuerto: 1 chico, 2 de 5 mm o más. */
  granizo: 0 | 1 | 2;
  bajon: boolean;
  /** Una estación midió 30 mm o más en una hora. */
  llueve?: boolean;
  /** El aire medido tiene más energía que el de los modelos. */
  aire: boolean;
  abajo: string[];
  suma: string[];
}

/** Qué tan fuerte es una tormenta ahora: 0 tormenta, 1 fuerte, 2 muy fuerte, 3 severa. */
export type Clase = 0 | 1 | 2 | 3;
export const CLASE_TEXT: Record<Clase, string> = { 0: 'Tormenta', 1: 'Tormenta fuerte', 2: 'Tormenta muy fuerte', 3: 'Tormenta severa' };
/** Un sistema enorme de muchas tormentas, con lo más fuerte que tiene adentro. */
export const SISTEMA_TEXT: Record<Clase, string> = { 0: 'Sistema grande de tormentas', 1: 'Sistema grande de tormentas fuertes', 2: 'Sistema grande de tormentas muy fuertes', 3: 'Sistema grande de tormentas severas' };
/** Rayos por minuto desde los que la actividad eléctrica suma uno o dos puntos. Un sistema grande junta los de muchas tormentas. */
export const RAYOS_MIN = [15, 40] as const;
export const electrico = (perMin: number, big = false): 0 | 1 | 2 => { const x = perMin / (big ? 4 : 1); return x >= RAYOS_MIN[1] ? 2 : x >= RAYOS_MIN[0] ? 1 : 0; };
/**
 * Lo mismo para un núcleo, según el viento: con mucha cortante alcanzan 10 rayos por minuto para que una tormenta sea más a menudo
 * severa; con poca hacen falta 40 (Cintineo y otros 2018, ProbSevere: figura 4). En el medio, proporcional. Sin cortante, `electrico`.
 */
export function electricoEn(perMin: number, big: boolean, shear: number | null): 0 | 1 | 2 {
  if (shear === null) return electrico(perMin, big);
  const x = perMin / (big ? 4 : 1), pide = Math.min(40, Math.max(10, 10 + ((40 - shear / KT_MS) / 30) * 30));
  return x >= RAYOS_MIN[1] ? 2 : x >= pide ? 1 : 0;
}
/** Bunkers y otros (2000): la supercelda se corre 7,5 m/s a un costado del viento medio (acá, a la izquierda), con 4,1 m/s de error. Desde esto cuenta. */
export const DESVIO_MS = 5;
/** Cuánto se corre la tormenta (m/s) a la izquierda de la cortante, respecto del viento medio 0–6 km. null: no se sabe o el viento cambia poco. */
export function desvio(m: SatStorm['motion'], v: VientoAhora | null | undefined): number | null {
  const sh = v ? Math.hypot(v.cu, v.cv) : 0;
  if (!m || !v || sh < 12) return null;
  const a = (m.heading * Math.PI) / 180, x = (m.kmh / 3.6) * Math.sin(a) - v.mu, y = (m.kmh / 3.6) * Math.cos(a) - v.mv;
  // Si además va mucho más rápido o más lento que el viento, no es ese desvío: es la tormenta que nace o muere en una punta.
  return Math.abs((x * v.cu + y * v.cv) / sh) > 10 ? null : (y * v.cu - x * v.cv) / sh;
}
/** Una nube así de grande (km²) junta tormentas muy distintas: a cada lugar se le dice lo que le llega, no lo peor de toda la nube. */
export const ANCHA_KM2 = 1500;
export const esAncha = (s: Pick<SatStorm, 'big' | 'areaKm2'>) => s.big || s.areaKm2 >= ANCHA_KM2;
/**
 * Con las señales del tope y la actividad eléctrica. Con rayos solos no pasa de «fuerte» (y desde 40 por minuto): una lluvia
 * moderada con rayos es una tormenta, sin apellido. Severa pide dos señales o más.
 */
export function clasePor(senales: number, elec: number, topeAlto: boolean): Clase {
  if (!senales && !topeAlto) return elec > 1 ? 1 : 0;
  const t = senales + elec + (topeAlto ? 1 : 0);
  return t >= 4 && senales >= 2 ? 3 : t >= 2 ? 2 : t ? 1 : 0;
}
/** Severa también si lo más probable es que traiga granizo grande, ráfagas severas o que sea una supercelda. */
export function claseDe(s: Pick<SatStorm, 'signals' | 'perMin' | 'big' | 'ot'>, p: Peligros | null | undefined = undefined): Clase {
  const c = Math.max(clasePor(s.signals.length, electrico(s.perMin, s.big), (s.ot?.maxDiffK ?? 0) >= 10), p?.piso ?? 0) as Clase;
  if (!p) return c;
  // Sin señales en el tope, el ambiente de los modelos no alcanza para decirle más que «fuerte».
  if (!s.signals.length) return Math.max(c, p.granizo.c === 3 || p.rafagas.c === 3 ? 1 : 0) as Clase;
  if ((p.granizo.c === 3 && p.granizo.tam > 1) || p.rafagas.c === 3 || p.supercelda.c === 3) return 3;
  return Math.max(c, p.granizo.c >= 2 || p.rafagas.c >= 2 || p.supercelda.c >= 2 ? 2 : 0) as Clase;
}

/** Lo que entra en las cuentas de granizo, supercelda y lluvia: [mínimo, máximo, lo del medio]. Más allá de esos bordes no se probó; lo que falta va con lo del medio, que no sube ni baja. */
const RANGO = {
  /** Tope menos tropopausa (km). */ sobre: [-4.6, 0.9, -1.5],
  /** ln(1 + rayos por minuto). */ rayos: [0.1, 3.63, 1.45],
  /** Raíz de SHIP. */ ship: [0, 0.91, 0.37],
  /** Cuánto se enfría el aire de 700 a 500 hPa (°C/km). */ lapso: [5.04, 8.29, 6.07],
  /** Altura del 0 °C sobre el suelo (km): con el mismo tope, cuanto más abajo, más nube donde crece la piedra y menos se derrite al caer. */ cero: [2.64, 4.94, 4.28],
  /** Raíz del índice de supercelda (`rota`). */ rota: [0, 1.86, 0.37],
  /** Cortante 0–6 km (m/s). */ corte: [1, 32, 10.6],
  /** ln(1 + mm/h) de la lluvia del satélite. */ lluvia: [0.74, 3.94, 2.68],
  /** Ancho de la zona de lluvia (km). */ ancho: [0, 38.5, 10.2],
  /** Velocidad de la tormenta (km/h). */ vel: [10, 70, 31.5],
} as const;
type Dato = keyof typeof RANGO;
/** Cuánto pesa cada cosa, y con qué número arranca (k). Ajustado con 6346 núcleos, cada uno el más fuerte de su zona: docs/calibracion-tormentas.md. */
const PESOS = {
  granizo: { k: -5.498, sobre: 0.305, rayos: 0.975, ship: 1.556, lapso: 0.571, cero: -0.607 },
  /** De 4 cm o más: acá el tope pesa el doble que en el granizo en general. */
  grande: { k: -5.031, sobre: 0.659, rayos: 0.718, ship: 2.019, lapso: 0.451, cero: -0.861 },
  supercelda: { k: -8.751, sobre: 0.369, rayos: 1.057, rota: 0.399, corte: 0.062, lapso: 0.485 },
  intensa: { k: -2.361, lluvia: 0.192, ancho: 0.004, sobre: 0.31, rayos: 0.7, vel: -0.036 },
  /** Piedra más grande (logaritmo de los cm): la de la mitad de los casos y la que superó 1 de cada 10. */
  comun: { k: -1.271, sobre: 0.008, rayos: 0.488, ship: 0.449, lapso: 0.117, cero: -0.121 },
  hasta: { k: -0.279, sobre: 0.056, rayos: 0.342, ship: 0.587, lapso: 0.272, cero: -0.339 },
} as const satisfies Record<string, Partial<Record<Dato | 'k', number>>>;
export type Datos = Partial<Record<Dato, number | null>>;
/** Suma de cada dato por su peso. */
export function cuenta(q: keyof typeof PESOS, d: Datos): number {
  let t = 0;
  for (const [n, w] of Object.entries(PESOS[q]) as [Dato | 'k', number][]) {
    if (n === 'k') { t += w; continue; }
    const [a, b, m] = RANGO[n], v = d[n];
    t += w * Math.min(b, Math.max(a, v === null || v === undefined || !Number.isFinite(v) ? m : v));
  }
  return t;
}
/** De 0 a 1: cuántas de las tormentas así lo tuvieron. Es para elegir la palabra, no se muestra. */
export const proba = (q: 'granizo' | 'grande' | 'supercelda' | 'intensa', d: Datos, suma = 0): number => 1 / (1 + Math.exp(-cuenta(q, d) - suma));
/** Desde qué parte de los casos se dice «baja», «media» y «alta». */
export const CORTES = { granizo: [0.1, 0.3, 0.5], supercelda: [0.1, 0.3, 0.5], intensa: [0.12, 0.25, 0.5] } as const;
/** Desde qué parte de los casos se la nombra grande y, si además es «alta», muy grande. De las que daban «media» o más: 19 de cada 100 pasaron los 4 cm desde lo primero (las otras, 10) y 4 de 7 desde lo segundo. */
export const GRANDE = [0.1, 0.5] as const;
/**
 * Lo más que deja decir el ambiente de esa hora: una tormenta sola no alcanza. Granizo: «media» pide SHIP de 0,2 (o de 0,1 con 7 °C/km o más
 * entre 700 y 500 hPa) y «alta», de 0,3. Supercelda: «media» pide índice de 1 y 12,5 m/s de cortante; «alta», el de `SUP_SUR` y 18 m/s; y
 * las dos, el SHIP del granizo. Los índices son los del modelo que menos ve: si no coinciden, queda en «baja».
 * Sale de las mismas 6346 tormentas (docs/calibracion-tormentas.md). Sin ese dato no frena nada.
 */
export const AMBIENTE = { ship: [0.1, 0.2, 0.3], lapso: 7, rota: [1, SUP_SUR], corte: [12.5, SUPERCELL_SHEAR_MS] } as const;
/** Cortante 0–6 km (m/s) con la que una tormenta con tope que sobresale ya es una supercelda probable (docs/calibracion-tormentas.md). */
export const CORTANTE_CLARA = 25;
export function dejaAmbiente(ship: number | null, lapso: number | null, rota: number | null, corte: number | null): { granizo: Chance; supercelda: Chance } {
  const A = AMBIENTE, seco = (lapso ?? 0) >= A.lapso, de = (k: 0 | 1) => (rota === null || rota >= A.rota[k]) && (corte === null || corte >= A.corte[k]);
  const g: Chance = ship === null || ship >= A.ship[2] ? 3 : ship >= A.ship[1] || (seco && ship >= A.ship[0]) ? 2 : 1;
  return { granizo: g, supercelda: Math.min(g, de(1) ? 3 : de(0) ? 2 : 1) as Chance };
}
/**
 * Tope claro: sobresale del yunque y el SHIP de esa hora es de 0,5 o más. Ahí pocos rayos no quieren decir poco granizo: el satélite ve mal los que salen
 * abajo, tapados por la nube. De las que tenían de 1 a 5 por minuto, 12 de 15 dieron 2,5 cm o más, y la cuenta decía 28 %. De todas, lo dio el 60 % con el
 * tope de ahora (es «alta») y el 48 % con el de hace un rato («media» por lo menos). Para el tamaño y la supercelda se cuentan por lo menos estos rayos por
 * minuto: con el tope de ahora, o con el de antes (docs/calibracion-tormentas.md).
 */
export const TOPE_CLARO = {
  ship: 0.5, rayos: [15, 8],
  /** El tamaño que tuvieron (cm), lo de la mitad y lo que pasó 1 de cada 10: 3 y 5,4 en las 58 con el tope de ahora; 2,3 y 4,9 en las 56 con el de antes. De ahí no baja. */
  cm: [[3, 5.5], [2.5, 5]],
} as const;
const chance = (q: keyof typeof CORTES, p: number) => CORTES[q].filter((x) => p >= x).length as Chance;
/** El granizo de la cuenta (cm): el de la mitad de los casos y el que superó 1 de cada 10. */
export const piedraDe = (d: Datos): [number, number] => [Math.exp(cuenta('comun', d)), Math.exp(cuenta('hasta', d))];

/** Lo que pesa cada cosa en la ráfaga: [algo siempre, aire que puede caer, altura de la nube, rayos, viento medio]. Para la de la mitad de los casos y la de 9 de cada 10. */
const RAFAGA_PESOS = { comun: [32.9, 0.028, 0.065, 0.633, 0.122], hasta: [163.3, 0.203, 0.085, 0.206, 0.484] } as const;
/** Lo que falta va con el valor del medio: no la hace ni más ni menos fuerte. */
const RAFAGA_MEDIO = { aire: 16, viento: 8.2, sobre: -3.4 } as const;
/** Desde qué ráfaga (km/h, la de 9 de cada 10) la probabilidad es baja, media y alta: pasó los 70 km/h el 5, el 23 y el 36 % de las veces. */
export const RAFAGA_PROB = [55, 75, 90] as const;
/**
 * Ráfaga que se siente abajo de una tormenta (km/h): la de la mitad de los casos y la que superó 1 de cada 10. La forma es la de los métodos publicados
 * (Nakamura y otros 1996, en Holleman 2001): v² = aire frío y lluvia que caen + viento de altura que baja. Lo primero lo da el aire (WINDEX, McCann 1994) y
 * depende de cuánto trabaja la tormenta: qué tan alta es la nube respecto de la tropopausa y cuántos rayos tiene. Los pesos salen de 527 tormentas en 25
 * aeropuertos argentinos (2018–2022), con el GOES-16 y ERA5: docs/rafagas.md.
 * Nada va más allá de lo que hubo en esas tormentas: más arriba la fórmula no se probó.
 * `aire`: WINDEX (m/s). `viento`: medio de 0 a 6 km (m/s). `sobre`: tope menos tropopausa (km). `rayos`: por minuto.
 */
export function rafagaDe(aire: number | null, viento: number | null, sobre: number | null, rayos: number): [number, number] {
  const a = Math.min(39, aire ?? RAFAGA_MEDIO.aire), v = Math.min(19, viento ?? RAFAGA_MEDIO.viento), s = Math.min(2, Math.max(-8, sobre ?? RAFAGA_MEDIO.sobre)), l = Math.log1p(Math.min(30, rayos));
  const de = ([k, wi, ks, kr, kv]: readonly number[]) => Math.round((Math.sqrt((k + wi * a * a) * Math.max(0.05, 1 + ks * s + kr * l) + kv * v * v) * 3.6) / 5) * 5;
  return [de(RAFAGA_PESOS.comun), de(RAFAGA_PESOS.hasta)];
}

/** Ráfagas medidas (km/h): aviso por viento y tormenta severa del NWS. */
export const MEDIDA_KMH = [74, 93] as const;
/** Enfriamiento de un tope que pasa la tropopausa (K/km): el medio de los 7–9 que usan los métodos de topes. */
const LAPSE_OT = 8;

/** Helicidad 0–3 km (m²/s²) desde la que el ambiente ayuda a que rote. Criterio de Nubento. */
export const HELICIDAD = 150;

const n1 = (x: number) => numero(x, 1);

/**
 * La corriente que sube, W (m/s), sale de dos lados y vale la mayor: (1) una parte de la máxima teórica √(2·CAPE), de 25 a 45 %
 * según las señales `sg`; (2) lo que el tope pasa de largo: h = ΔT / 8 K/km y W = N·h, con N = 0,02 1/s. Criterio de Nubento.
 */
export const corriente = (sg: number, cape: number | null, topeK: number): number | null =>
  cape === null && !topeK ? null : Math.max((0.25 + 0.04 * Math.min(5, sg)) * Math.sqrt(2 * Math.max(0, cape ?? 0)), (0.02 * 1000 * topeK) / LAPSE_OT);
/** Lluvia (mm/h): fuerte, muy fuerte y torrencial; y agua en el aire (mm) desde la que se nombra. Criterio de Nubento. */
export const LLUVIA_MMH = [15, 25, 40] as const;
const AGUA_MM = 32;
/** Lo que ya sumó en 1 h (mm, por satélite) desde lo que la probabilidad es por lo menos «media». Criterio de Nubento. */
const SUMO_MM = 40;
/** Lo que deja en un lugar es la lluvia por lo que dura, y dura lo que mide la zona de lluvia dividido lo rápido que se mueve (Doswell y otros 1996). Hasta 2 h. */
export const dejaria = (l: LluviaNucleo, kmh: number): number => l.media * Math.min(2, l.ancho / Math.max(5, kmh));
/** Con qué se compara una piedra de ese tamaño. */
export const comoEs = (cm: number): string => (cm < 1 ? 'como una arveja' : cm < 2 ? 'como una uva' : cm < 3 ? 'como una aceituna grande' : cm < 4 ? 'como una nuez' : cm < 5 ? 'como una pelota de golf' : cm < 6.5 ? 'como un huevo' : 'como una pelota de tenis');

/** `d`: el día de acuerdo entre modelos en ese lugar (consensusDay), o null. `alturaKm`: del tope más frío. `x`: lo que miden las estaciones y demás. */
export function peligrosDe(s: SatStorm, d: ModelDay | null, alturaKm: number | null = null, x: Evidencia | null = null, n: Propio = {}): Peligros {
  const ve: string[] = [], modelos: string[] = [];
  const crece = !!s.cool && !s.cool.merged && s.cool.dC <= -5;
  const cae = !!s.cool && !s.cool.merged && s.cool.dC >= 5;
  if (s.ot) ve.push(`tope que sobresale ${n1(Math.round(s.ot.maxDiffK))} °C sobre el yunque: corriente ascendente muy fuerte${s.ot.hace ? ` (hace ${s.ot.hace} min; ahora no se ve)` : ''}`);
  const sigue = (s.ot?.veces ?? 0) >= 3;
  if (sigue) ve.push('los topes se repiten hace 20 minutos o más: la corriente se mantiene');
  if (s.uv) ve.push('U/V fría junto al tope');
  if (s.signals.includes('salto')) ve.push('salto de rayos: se intensificó de golpe');
  const cape = d?.cape ?? null, v = n.viento ?? null;
  // El aire de esta hora. Lo más alto del día puede ser de otra: solo se usa, en parte, si falta el de ahora.
  const dia = d?.shipDia ?? d?.ship ?? null, ship = v?.sh ?? (dia === null ? null : Math.max(d?.ship ?? 0, 0.6 * dia));
  const shear = v ? Math.hypot(v.cu, v.cv) : (d?.shear ?? null), lapso = v?.lr ?? d?.lr75 ?? null, rota = v?.ro ?? d?.rota ?? d?.rotaDia ?? null, cero = v?.fz ?? d?.fzl ?? null;
  const elec = electricoEn(s.perMin, s.big, shear);
  if (elec) ve.push(`${elec > 1 ? 'muchísimos' : 'muchos'} rayos: ${Math.round(s.perMin)} por minuto`);
  if (crece) ve.push('el tope se enfría rápido: está creciendo');
  if (cae && s.ot) ve.push('el tope se calienta rápido: puede estar largando el aire frío');

  // El rumbo de la nube entera de un sistema, o el prestado de otro núcleo, no dice nada de este.
  const suyo = s.medido ?? s.motion, izq = s.big || s.prestado ? null : desvio(suyo, v);
  // En un sistema, todo el conjunto puede ir corrido: cuenta el que además se separa de los otros núcleos.
  const aparte = !s.resto || !v || !suyo ? 99 : (() => {
    const h = (m: { kmh: number; heading: number }) => { const a = (m.heading * Math.PI) / 180; return ((m.kmh / 3.6) * (Math.cos(a) * v.cu - Math.sin(a) * v.cv)) / Math.hypot(v.cu, v.cv); };
    return h(suyo) - h(s.resto);
  })();
  const gira = izq !== null && izq >= DESVIO_MS && izq <= 16 && aparte >= DESVIO_MS;
  if (gira) ve.push('se corre a la izquierda del viento que la empuja, como suelen hacer las superceldas en este hemisferio');
  // Lo que puede caer el aire a esta hora (WINDEX). El más alto del día puede ser de otra: solo se usa si falta el de ahora, o en parte si baja mucho.
  const wi = v ? Math.max(v.wi, 0.6 * (d?.windex ?? 0)) : (d?.windex ?? null), kmh = wi === null ? null : Math.round((wi * KT_MS * 3.6) / 5) * 5;
  if (ship !== null) modelos.push(`SHIP ${n1(ship)} a esta hora (granizo muy grande: desde 1)`);
  if (cape !== null) modelos.push(`CAPE ${Math.round(cape)} J/kg`);
  if (shear !== null) modelos.push(`cortante 0–6 km de ${Math.round(shear / KT_MS)} nudos`);
  if (kmh) modelos.push(`techo de ráfaga del aire: ${kmh} km/h (WINDEX; casi ninguna tormenta lo alcanza)`);
  if (v && v.h3 >= HELICIDAD) modelos.push('viento que gira con la altura: ayuda a que rote');
  if ((d?.pwat ?? 0) >= AGUA_MM) modelos.push(`${Math.round(d!.pwat!)} mm de agua en el aire`);

  const señales = (s.ot ? 1 : 0) + (s.uv ? 1 : 0) + (s.signals.includes('salto') ? 1 : 0);
  // Para la fuerza de la corriente que sube (solo la ficha).
  const sg = señales + elec + ((s.ot?.maxDiffK ?? 0) >= 10 && !s.ot?.hace ? 1 : 0) + (crece ? 1 : 0) + (sigue ? 1 : 0);
  // Los rayos se le van a la mitad de golpe después de haber tenido topes altos: se cuenta, pero en las tormentas medidas no cambió la ráfaga.
  const rs = s.rates ?? [], pico = Math.max(0, ...rs), afloja = pico >= RAYOS_MIN[0] && rs.length > 2 && (rs.at(-1)! + rs.at(-2)!) / 2 <= pico / 2;
  if (afloja && s.ot) ve.push('los rayos cayeron a menos de la mitad: puede estar largando el aire frío');
  // Ráfagas: la probabilidad y los km/h salen de la misma cuenta, así no se contradicen. En un sistema enorme los rayos son de muchas tormentas. Un tope que sobresale está por lo menos en la tropopausa.
  const sobre = alturaKm !== null && n.trop ? Math.round((alturaKm - n.trop) * 10) / 10 : null;
  const [r0, rh] = rafagaDe(wi === null ? null : wi * KT_MS, v ? Math.hypot(v.mu, v.mv) : null, sobre ?? (s.ot ? 0 : null), s.perMin / (s.big ? 4 : 1)), medida = x?.rafaga ? MEDIDA_KMH[x.rafaga - 1] : 0;
  // Una nube de frente casi sin rayos ni señales: con mucho viento en altura la cuenta la inflaba, y de ésas solo 2 de cada 100 pasaron los 70 km/h.
  const r1 = s.perMin < 1 && !s.signals.length ? Math.min(rh, RAFAGA_PROB[1] - 5) : rh;
  const cr = RAFAGA_PROB.filter((q) => r1 >= q).length;
  // Granizo, supercelda y lluvia intensa: cada una con su cuenta (PESOS). Lo que falta va con lo del medio.
  const l = n.lluvia ?? null, mm = l && s.motion && !s.big ? dejaria(l, s.motion.kmh) : null, raiz = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.sqrt(Math.max(0, v)));
  const dt: Datos = {
    sobre: sobre ?? (s.ot ? 0 : null), rayos: Math.log1p(s.perMin / (s.big ? 4 : 1)), ship: raiz(ship), lapso, cero: cero === null ? null : cero / 1000, corte: shear, rota: raiz(rota),
    lluvia: l && Math.log1p(l.mmh), ancho: l?.ancho, vel: s.motion?.kmh,
  };
  const claro = !!s.ot && (ship ?? 0) >= TOPE_CLARO.ship && s.perMin >= 1, minimo = claro ? Math.log1p(TOPE_CLARO.rayos[s.ot!.hace ? 1 : 0]) : 0;
  // Los de un tope claro se cuentan aparte: a la lluvia no le cambian nada.
  const dg: Datos = claro && dt.rayos! < minimo ? { ...dt, rayos: minimo } : dt;
  if (dg !== dt) ve.push('pocos rayos para semejante tope: el satélite puede no estar viendo todos, así que no le bajan el granizo');
  // Tiene que mostrarlo la tormenta. Granizo: «alta» pide un tope que sobresale o la U/V fría (con eso se dio el 61 % de las veces; sin eso, 38 %) y «media», eso mismo o 5 rayos por minuto.
  const tope = !!(s.ot || s.uv), propio = (c: Chance, a: Chance) => Math.min(tope ? 3 : s.perMin / (s.big ? 4 : 1) >= 5 ? 2 : 1, a, c) as Chance;
  // Y el aire también tiene que acompañar. Si las estaciones o el globo miden más energía que los modelos, los modelos no frenan.
  const deja = x?.aire ? { granizo: 3, supercelda: 3 } as const : dejaAmbiente(v?.shMin ?? ship, lapso, v?.roMin ?? rota, shear);
  const frena = (['granizo', 'supercelda'] as const).filter((q) => deja[q] === 1);
  if (frena.length) modelos.push(`a esta hora ${v?.shMin !== undefined && ship !== null && ship >= AMBIENTE.ship[1] && v.shMin < AMBIENTE.ship[1] ? 'los modelos no coinciden en que el aire acompañe' : 'el aire no acompaña'} para ${frena.length > 1 ? 'granizo ni supercelda' : frena[0]}`);
  // La supercelda, igual.
  // Si el aire medido tiene más energía que el del modelo, suma un poco (criterio de Nubento).
  const cg = propio(Math.max(chance('granizo', proba('granizo', dg, x?.aire ? 0.3 : 0)), claro ? (s.ot!.hace ? 2 : 3) : 0) as Chance, deja.granizo), [g0, g1] = piedraDe(dg), medio = (v: number) => Math.min(6, Math.max(0.5, Math.round(v * 2) / 2)), [c0, c1] = claro ? TOPE_CLARO.cm[s.ot!.hace ? 1 : 0] : [0, 0], cm = Math.max(c1, medio(g1)), cmDe = Math.min(cm, Math.max(c0, medio(g0)));
  // «Grande» y «muy grande» van por la cuenta de 4 cm o más, donde manda el tope: con el tope recién en la tropopausa no llega a «muy grande».
  const pg = proba('grande', dg), tam: Tamano = cg === 3 && pg >= GRANDE[1] ? 3 : pg >= GRANDE[0] || cmDe > 2 || claro ? 2 : 1;
  // Un sistema enorme no es una supercelda. Sin el ambiente de los modelos no se dice nada: el satélite no ve la rotación.
  // Con un tope que sobresale, rayos seguidos, SHIP de 0,3 y mucho viento en altura el radar vio rotación en 7 de cada 10: es «alta» aunque la cuenta quede corta.
  const clara = tope && ((claro && !s.ot!.hace) || s.perMin >= 5) && deja.supercelda >= 2 && (ship ?? 0) >= AMBIENTE.ship[2] && (shear ?? 0) >= CORTANTE_CLARA;
  const cs = d ? (clara ? 3 : propio(chance('supercelda', proba('supercelda', dg)), deja.supercelda)) : 0, sc = (s.big && cs > 1 ? 1 : cs) as Chance;
  const cl = Math.max(chance('intensa', proba('intensa', dt)), (l?.h1 ?? 0) >= SUMO_MM ? 2 : 0) as Chance;
  if (l && l.mmh >= LLUVIA_MMH[0]) ve.push(`el satélite estima lluvia ${l.mmh >= LLUVIA_MMH[2] ? 'torrencial' : l.mmh >= LLUVIA_MMH[1] ? 'muy fuerte' : 'fuerte'} abajo${s.motion && s.motion.kmh < 20 ? ', y casi no se mueve' : ''}`);
  const capeW = cape === null && !s.cape ? null : Math.max(cape ?? 0, s.cape?.cape ?? 0), w = corriente(sg, capeW, s.ot?.maxDiffK ?? 0);
  // Lo medido manda sobre lo estimado, siempre para arriba. Los avisos del SMN se muestran de referencia y no cambian nada.
  const sube = (c: Chance, ...a: number[]) => Math.max(c, ...a) as Chance;
  const piso = !x ? 0 : Math.max(x.rafaga > 1 ? 3 : x.rafaga, x.granizo) as Clase;
  return {
    granizo: { c: sube(cg, x?.granizo ? x.granizo + 1 : 0), tam, ...(n.frio && { frio: true }) },
    cm,
    cmDe,
    rafagas: { c: sube(cr as Chance, x?.bajon ? (Math.min(2, cr + 1) as Chance) : 0, x?.rafaga ? x.rafaga + 1 : 0), kmh },
    supercelda: { c: sc },
    intensa: { c: sube(cl, x?.llueve ? 3 : 0), mmh: l && Math.round(l.mmh), mm: mm === null ? null : Math.round(mm / 5) * 5 },
    // Si una estación ya midió más, manda eso.
    viento: Math.max(r1, medida && medida + 20),
    vientoDe: Math.max(r0, medida),
    sube: w && señales ? Math.round((w * 3.6) / 10) * 10 : null,
    sobre,
    altura: alturaKm === null ? null : Math.round(alturaKm * 10) / 10,
    ve,
    modelos,
    ...(x?.abajo.length ? { abajo: x.abajo } : {}),
    ...(x?.suma.length ? { suma: x.suma } : {}),
    ...(piso ? { piso } : {}),
  };
}

/**
 * Altura (km sobre el mar) de un tope a `k` kelvin, con la tropopausa y la isoterma de −20 °C del modelo: entre las dos,
 * proporcional; más frío que la tropopausa, un km más cada 8 K.
 */
export function alturaTope(k: number, hTrop: number, tTrop: number, h20: number): number | null {
  if (![k, hTrop, tTrop, h20].every(Number.isFinite) || hTrop <= h20 || tTrop >= 253.15) return null;
  if (k <= tTrop) return (hTrop + ((tTrop - k) / LAPSE_OT) * 1000) / 1000;
  return (h20 + (Math.max(0, 253.15 - k) / (253.15 - tTrop)) * (hTrop - h20)) / 1000;
}

/** Colores: muy baja, baja, media, alta. */
export const PEL_COLORS = ['#94a3b8', '#facc15', '#f97316', '#dc2626'] as const;
/** Altura del tope: [km, color]. */
export const ALT_STOPS: [number, string][] = [[8, '#38bdf8'], [10, '#22c55e'], [12, '#facc15'], [14, '#f97316'], [16, '#dc2626'], [18, '#a21caf']];

export const PEL_NOMBRE: Record<PeligroId, string> = { granizo: GRANIZO_NOMBRE, rafagas: 'Ráfagas', intensa: 'Lluvia intensa', supercelda: 'Supercelda', altura: 'Altura del tope' };

/** Color de una altura (km). */
export function colorAltura(km: number): string {
  let c = ALT_STOPS[0][1];
  for (const [v, k] of ALT_STOPS) if (km >= v) c = k;
  return c;
}
/** Color de una tormenta según el parámetro elegido. '' si no hay nada que marcar. */
export function colorPeligro(p: Peligros | null | undefined, q: PeligroId): string {
  if (!p) return '';
  if (q === 'altura') return p.altura ? colorAltura(p.altura) : '';
  const c = p[q]?.c ?? 0;
  return c ? PEL_COLORS[c] : '';
}

/** Lo que se escribe junto a la tormenta, en una línea. '' si no hay nada que decir. */
export function etiqueta(p: Peligros | null | undefined, q: PeligroId): string {
  if (!p) return '';
  if (q === 'altura') return p.altura === null ? '' : `Tope a ${n1(p.altura)} km`;
  const c = p[q]?.c;
  if (!c) return '';
  const w = CHANCE_TEXT[c].toLowerCase();
  if (q === 'granizo') return `Prob. de ${granizoTxt(p.granizo.frio)}: ${w}`;
  if (q === 'rafagas') return `Prob. de ráfagas: ${w}`;
  if (q === 'intensa') return `Prob. de lluvia intensa: ${w}`;
  return `Prob. de supercelda: ${w}`;
}

/** Un tope que sobresale de las últimas 2 h: por ahí pasó lo más fuerte de una tormenta. */
export interface TrazaTope {
  lon: number;
  lat: number;
  /** Minutos antes de la imagen pedida. */
  min: number;
}
export interface TrazaResponse {
  frame: string | null;
  topes: TrazaTope[];
}
/** Radio de la zona alrededor de un tope (km): la mitad de la distancia mínima entre dos, para que no se pisen. */
export const ZONA_KM = 7.5;

