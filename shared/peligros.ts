/**
 * Qué puede traer cada tormenta: granizo (y de qué tamaño), ráfagas, supercelda y altura del tope. Junta lo que se VE
 * de la tormenta por satélite (topes que sobresalen, U/V fría, salto de rayos, si crece) con lo que dan los MODELOS para
 * ese lugar y ese día (SHIP, WINDEX, CAPE y cortante, el acuerdo entre ECMWF, GFS e ICON).
 *
 * Es un CRITERIO DE NUBENTO, no un producto oficial, y no está comparado todavía con granizo denunciado: el satélite no
 * ve el granizo, ni la rotación, ni el viento en el suelo. Se dice en palabras, nunca un porcentaje. Los umbrales de los
 * índices sí son publicados (shared/modelos.ts: SHIP y supercelda del SPC, ráfaga severa del NWS).
 */
import { numero } from './formato.ts';
import { CHANCE_TEXT, FUERZA, gradoDe, KT_MS, SHIP_CINCO_CM, SHIP_FAVORABLE, SUP_CAPE, SUP_SHEAR_MS, SUP_SUR, SUPERCELL_SHEAR_MS, WET_CAPE, type Chance, type Grado, type ModelDay } from './modelos.ts';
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
  granizo: { c: Chance; tam: Tamano };
  /** Tamaño estimado de la piedra más grande (cm), solo para la ficha: ni avisos ni mapa. null: no alcanza para calcularlo. Ausente en lo guardado antes. */
  cm?: number | null;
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
  /** Lo medido o el SMN ya dicen que es por lo menos así de fuerte. */
  piso?: Clase;
}

/**
 * Los seis niveles del mapa para una tormenta que ya está. Lo que se ve pesa: nunca queda en «apenas» (fuerza 1 o más si es
 * probable), y en una severa lo que sea al menos «media» marca «alto». «Extremo» pide además que sea severa.
 */
export function gradosVivos(p: Peligros, clase: Clase, salto = false): Record<'granizo' | 'rafagas' | 'supercelda' | 'lluvia', Grado> {
  const n = (v: number | null | undefined, k: readonly number[]) => k.filter((x) => (v ?? 0) >= x).length;
  const de = (c: Chance, f: number, piso = clase === 3 ? 2 : 1) => Math.min(clase === 3 ? 6 : 5, gradoDe(c, Math.max(piso, f))) as Grado;
  const enorme = p.granizo.tam === 3 && ((p.cm ?? 0) >= 7 || (clase === 3 && salto));
  return {
    granizo: de(p.granizo.c, enorme ? 3 : p.granizo.tam - 1),
    rafagas: de(p.rafagas.c, n(p.viento ?? p.rafagas.kmh, FUERZA.rafagas)),
    supercelda: de(p.supercelda.c, enorme && clase === 3 && p.granizo.c === 3 ? 3 : 1),
    lluvia: de(p.intensa?.c ?? 0, Math.max(n(p.intensa?.mmh, [25, 40, 80]), n(p.intensa?.mm, [30, 45, 80])), 1),
  };
}

/** El viento de los modelos a esa hora donde está la tormenta (server/providers/modelos: `CLAVES_VIENTO`). */
export interface VientoAhora { mu: number; mv: number; cu: number; cv: number; v5: number; h3: number; wi: number }
/** La lluvia que estima el satélite en un núcleo: la más fuerte y el promedio de la zona de 10 mm/h o más (mm/h), el ancho de esa zona (km) y lo más que sumó en 1 h (mm). */
export interface LluviaNucleo { mmh: number; media: number; ancho: number; h1: number | null }
/** Lo propio de cada núcleo, además de lo que se ve en la imagen. Lo que falta no le baja nada. */
export interface Propio { viento?: VientoAhora | null; lluvia?: LluviaNucleo | null; /** Altura de la tropopausa (km). */ trop?: number | null }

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
  /** Aviso a corto plazo del SMN donde está la tormenta, y qué nombra. */
  acp: { granizo: boolean; rafagas: boolean; severa: boolean } | null;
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
export const ANCHA_KM2 = 5000;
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

/**
 * Junta lo que muestra la tormenta (s) con el ambiente (e). El ambiente es el mismo para todas las de la zona: solo, no pasa de «baja».
 * «Media» pide dos puntos de la propia tormenta y «alta», tres (con uno, una de cada tres salía «media»: docs/peligros.md).
 */
export function nivel(s: number, e: number): Chance {
  if (s <= 0) return e >= 2 ? 1 : 0;
  const t = s + e;
  return t >= 5 && s >= 3 ? 3 : t >= 4 && s >= 2 ? 2 : t >= 1 ? 1 : 0;
}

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

/** SHIP desde el que se empieza a sumar para granizo (la mitad del umbral del SPC para 5 cm). */
export const SHIP_ALGO = 0.5;
/** Ráfagas medidas (km/h): aviso por viento y tormenta severa del NWS. */
export const MEDIDA_KMH = [74, 93] as const;
/** Isoterma de 0 °C muy alta (m sobre el suelo): el granizo chico se derrite antes de llegar. */
const FZL_ALTA = 4500;

/** Enfriamiento de un tope que pasa la tropopausa (K/km): el medio de los 7–9 que usan los métodos de topes. */
const LAPSE_OT = 8;

/** Helicidad 0–3 km (m²/s²) desde la que el ambiente ayuda a que rote. Criterio de Nubento. */
export const HELICIDAD = 150;

const n1 = (x: number) => numero(x, 1);

/**
 * Tamaño estimado de la piedra más grande que podría sostener la tormenta (cm), de 0,5 en 0,5. La corriente ascendente W sale de
 * dos lados y vale la mayor: (1) una parte de la máxima teórica √(2·CAPE), de 25 a 45 % según las señales `sg`; (2) lo que el tope
 * pasa de largo: h = ΔT / 8 K/km y W = N·h, con N = 0,02 1/s. La piedra que cae a esa velocidad mide D = 3·Cd·ρaire·W² / (4·g·ρhielo),
 * con Cd 0,6, aire 0,8 y hielo 900 kg/m³: W² / 245 en cm. Queda siempre dentro del rango `tam`. Criterio de Nubento.
 */
export function tamanoCm(tam: Tamano, sg: number, cape: number | null, topeK: number, fzl: number | null): number | null {
  const w = corriente(sg, cape, topeK);
  if (w === null) return null;
  const d = (w * w) / 245 - ((fzl ?? 0) > FZL_ALTA ? 0.5 : 0), [a, b] = ([[0.5, 1.5], [2, 4.5], [5, 8]] as const)[tam - 1];
  return Math.round(Math.min(b, Math.max(a, d)) * 2) / 2;
}
/** La corriente que sube, W (m/s), con las dos cuentas de arriba. */
export const corriente = (sg: number, cape: number | null, topeK: number): number | null =>
  cape === null && !topeK ? null : Math.max((0.25 + 0.04 * Math.min(5, sg)) * Math.sqrt(2 * Math.max(0, cape ?? 0)), (0.02 * 1000 * topeK) / LAPSE_OT);
/** Lluvia (mm/h): fuerte, muy fuerte y torrencial (la del satélite casi nunca pasa de 40 aunque llueva más: por eso pesa también cuánto deja); lo que deja (mm), y agua en el aire (mm): bastante y mucha. Criterio de Nubento. */
export const LLUVIA_MMH = [15, 25, 40] as const;
export const DEJA_MM = [30, 45] as const;
export const AGUA_MM = [32, 45] as const;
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
  const cape = d?.cape ?? null, ship = d?.shipDia ?? d?.ship ?? null, shear = d?.shear ?? null, v = n.viento ?? null;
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
  // Si el modelo no da la tormenta que el satélite sí ve, vale el viento del día con energía de sobra.
  const sup = (d?.shearStorm ?? 0) >= SUP_SHEAR_MS || ((shear ?? 0) >= SUP_SHEAR_MS && (cape ?? 0) >= SUP_CAPE);
  const casi = !sup && (shear ?? 0) >= SUPERCELL_SHEAR_MS && (cape ?? 0) >= 1000;
  // Lo que puede caer el aire a esta hora (WINDEX). El más alto del día puede ser de otra: solo se usa si falta el de ahora, o en parte si baja mucho.
  const wi = v ? Math.max(v.wi, 0.6 * (d?.windex ?? 0)) : (d?.windex ?? null), kmh = wi === null ? null : Math.round((wi * KT_MS * 3.6) / 5) * 5;
  if (ship !== null) modelos.push(`SHIP ${n1(ship)} (granizo muy grande: desde 1)`);
  if (cape !== null) modelos.push(`CAPE ${Math.round(cape)} J/kg`);
  if (shear !== null) modelos.push(`cortante 0–6 km de ${Math.round(shear / KT_MS)} nudos`);
  if (kmh) modelos.push(`techo de ráfaga del aire: ${kmh} km/h (WINDEX; casi ninguna tormenta lo alcanza)`);
  if (v && v.h3 >= HELICIDAD) modelos.push('viento que gira con la altura: ayuda a que rote');
  if ((d?.pwat ?? 0) >= AGUA_MM[0]) modelos.push(`${Math.round(d!.pwat!)} mm de agua en el aire`);

  const señales = (s.ot ? 1 : 0) + (s.uv ? 1 : 0) + (s.signals.includes('salto') ? 1 : 0);
  // Granizo: necesita una corriente ascendente que sostenga las piedras.
  const sg = señales + elec + ((s.ot?.maxDiffK ?? 0) >= 10 && !s.ot?.hace ? 1 : 0) + (crece ? 1 : 0) + (sigue ? 1 : 0);
  // «Alta» pide tres puntos de la tormenta: en un día con mucho ambiente, dos los juntaba casi cualquiera.
  const cg = (e: number) => Math.min(sg < 3 ? 2 : 3, nivel(sg, e)) as Chance;
  let eg = (ship ?? 0) >= 1 ? 2 : (ship ?? 0) >= SHIP_ALGO ? 1 : 0;
  if (eg && (sup || casi)) eg++;
  if (cape !== null && cape < WET_CAPE && (s.cape?.cape ?? 0) < WET_CAPE) eg--;
  if ((d?.fzl ?? 0) > FZL_ALTA) eg--;
  if (x?.aire) eg++;
  const tam: Tamano = ((ship ?? 0) >= SHIP_CINCO_CM && sg >= 2) || ((ship ?? 0) >= SHIP_FAVORABLE && sup && señales && sg >= 4) ? 3 : ((ship ?? 0) >= SHIP_ALGO && sg >= 1) || (señales && sg >= 4) ? 2 : 1;
  // Los rayos se le van a la mitad de golpe después de haber tenido topes altos: se cuenta, pero en las tormentas medidas no cambió la ráfaga.
  const rs = s.rates ?? [], pico = Math.max(0, ...rs), afloja = pico >= RAYOS_MIN[0] && rs.length > 2 && (rs.at(-1)! + rs.at(-2)!) / 2 <= pico / 2;
  if (afloja && s.ot) ve.push('los rayos cayeron a menos de la mitad: puede estar largando el aire frío');
  // Ráfagas: la probabilidad y los km/h salen de la misma cuenta, así no se contradicen. En un sistema enorme los rayos son de muchas tormentas. Un tope que sobresale está por lo menos en la tropopausa.
  const sobre = alturaKm !== null && n.trop ? Math.round((alturaKm - n.trop) * 10) / 10 : null;
  const [r0, rh] = rafagaDe(wi === null ? null : wi * KT_MS, v ? Math.hypot(v.mu, v.mv) : null, sobre ?? (s.ot ? 0 : null), s.perMin / (s.big ? 4 : 1)), medida = x?.rafaga ? MEDIDA_KMH[x.rafaga - 1] : 0;
  // Una nube de frente casi sin rayos ni señales: con mucho viento en altura la cuenta la inflaba, y de ésas solo 2 de cada 100 pasaron los 70 km/h.
  const r1 = s.perMin < 1 && !s.signals.length ? Math.min(rh, RAFAGA_PROB[1] - 5) : rh;
  const cr = RAFAGA_PROB.filter((q) => r1 >= q).length;
  // Supercelda: pide una señal en el tope o en los rayos, y dura. Si se sabe en cuántas imágenes tuvo topes, «alta» pide 20 minutos o más. El satélite no ve la rotación; sin el ambiente de los modelos no se dice nada. Un sistema enorme no es una.
  // El giro del viento de los modelos suma aunque la energía o el viento no lleguen por poco; si falta, no baja nada.
  const es = sup || (d?.rotaDia ?? d?.rota ?? 0) >= SUP_SUR || (casi && (v?.h3 ?? 0) >= HELICIDAD) ? 2 : casi ? 1 : 0;
  const c = es ? nivel(señales + (señales ? elec / 2 + (gira ? 1 : 0) + (sigue ? 1 : 0) : Math.min(1, elec)), es) : 0, sc = ((s.big || !señales) && c > 1 ? 1 : c === 3 && s.ot && (s.ot.veces ?? 3) < 3 ? 2 : c) as Chance;
  // Lluvia intensa: cuánto llueve, si va lento y cuánto ya dejó. Sin la lluvia del satélite, por los rayos y el tope.
  const l = n.lluvia ?? null, mm = l && s.motion && !s.big ? dejaria(l, s.motion.kmh) : null;
  const sl = l
    ? LLUVIA_MMH.filter((q) => l.mmh >= q).length + (l.mmh >= LLUVIA_MMH[0] && s.motion && s.motion.kmh < 20 ? 1 : 0) + ((l.h1 ?? 0) >= 40 ? 2 : (l.h1 ?? 0) >= 20 ? 1 : 0) + DEJA_MM.filter((q) => (mm ?? 0) >= q).length
    : Math.min(2, señales + (elec > 1 ? 1 : 0));
  const el = (d?.pwat ?? 0) >= AGUA_MM[1] ? 2 : (d?.pwat ?? 0) >= AGUA_MM[0] ? 1 : 0;
  // Sin lluvia estimada, una tormenta con señales y aire húmedo llega igual a «media»: la falta del dato no la baja.
  const cl = Math.min(l && l.mmh >= LLUVIA_MMH[1] && Math.max(mm ?? 0, l.h1 ?? 0) >= DEJA_MM[0] ? 3 : 2, nivel(sl, l || sl < 2 || !el ? el : 2)) as Chance;
  if (l && l.mmh >= LLUVIA_MMH[0]) ve.push(`el satélite estima lluvia ${l.mmh >= LLUVIA_MMH[2] ? 'torrencial' : l.mmh >= LLUVIA_MMH[1] ? 'muy fuerte' : 'fuerte'} abajo${s.motion && s.motion.kmh < 20 ? ', y casi no se mueve' : ''}`);
  const capeW = cape === null && !s.cape ? null : Math.max(cape ?? 0, s.cape?.cape ?? 0), w = corriente(sg, capeW, s.ot?.maxDiffK ?? 0);
  // Lo medido manda sobre lo estimado, siempre para arriba. Que el SMN lo nombre alcanza para «media».
  const sube = (c: Chance, ...a: number[]) => Math.max(c, ...a) as Chance;
  const piso = !x ? 0 : Math.max(x.rafaga > 1 ? 3 : x.rafaga, x.granizo, x.acp ? (x.acp.severa ? 3 : 1) : 0) as Clase;
  return {
    granizo: { c: sube(cg(eg), x?.granizo ? x.granizo + 1 : 0, x?.acp?.granizo ? 2 : 0), tam },
    cm: tamanoCm(tam, sg, capeW, s.ot?.maxDiffK ?? 0, d?.fzl ?? null),
    rafagas: { c: sube(cr as Chance, x?.bajon ? (Math.min(2, cr + 1) as Chance) : 0, x?.rafaga ? x.rafaga + 1 : 0, x?.acp?.rafagas ? 2 : 0), kmh },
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

export const PEL_NOMBRE: Record<PeligroId, string> = { granizo: 'Granizo', rafagas: 'Ráfagas de tormenta', intensa: 'Lluvia intensa', supercelda: 'Supercelda', altura: 'Altura del tope' };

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
  if (q === 'granizo') return `Prob. de granizo: ${w}`;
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

