/**
 * Qué puede traer cada tormenta: granizo (y de qué tamaño), ráfagas, supercelda y altura del tope. Junta lo que se VE
 * de la tormenta por satélite (topes que sobresalen, U/V fría, salto de rayos, si crece) con lo que dan los MODELOS para
 * ese lugar y ese día (SHIP, WINDEX, CAPE y cortante, el acuerdo entre ECMWF, GFS e ICON).
 *
 * Es un CRITERIO DE NUBENTO, no un producto oficial, y no está comparado todavía con granizo denunciado: el satélite no
 * ve el granizo, ni la rotación, ni el viento en el suelo. Se dice en palabras, nunca un porcentaje. Los umbrales de los
 * índices sí son publicados (shared/modelos.ts: SHIP y supercelda del SPC, ráfaga severa del NWS).
 */
import { CHANCE_TEXT, KT_MS, SHIP_CINCO_CM, SHIP_FAVORABLE, SUP_CAPE, SUP_SHEAR_MS, STP_ALGO, STP_FAVORABLE, SUPERCELL_SHEAR_MS, TORNADO_TEXT, WET_CAPE, type Chance, type ModelDay } from './modelos.ts';
import type { SatStorm } from './tormentas-sat.ts';

export type PeligroId = 'granizo' | 'rafagas' | 'supercelda' | 'tornado' | 'altura';
export const PELIGROS: PeligroId[] = ['granizo', 'rafagas', 'supercelda', 'tornado', 'altura'];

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
  /** kmh: la ráfaga más fuerte que podría dar una tormenta hoy ahí, según los modelos (WINDEX). null: no lo dan. */
  rafagas: { c: Chance; kmh: number | null };
  supercelda: { c: Chance };
  /** Solo para el mapa de tornado: ni avisos, ni inicio, ni Nubi. Ambiente donde está la tormenta (TORNADO_TEXT). Nunca pasa de «favorable»: el satélite no ve la rotación. Ausente en datos guardados antes. */
  tornado?: { c: Chance };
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

/** Lo demás que se sabe de una tormenta. Solo suma: lo que falta no le baja nada. */
export interface Evidencia {
  /** Ráfaga medida: 1 fuerte (74 km/h), 2 muy fuerte (93 km/h). */
  rafaga: 0 | 1 | 2;
  /** Granizo informado por un aeropuerto: 1 chico, 2 de 5 mm o más. */
  granizo: 0 | 1 | 2;
  bajon: boolean;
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

/** Junta lo que muestra la tormenta (s) con el ambiente (e). Sin señales en la tormenta no pasa de «baja». */
export function nivel(s: number, e: number): Chance {
  if (s <= 0) return e >= 2 ? 1 : 0;
  const t = s + e;
  return t >= 5 && s >= 2 ? 3 : t >= 3 ? 2 : t >= 1 ? 1 : 0;
}

/** SHIP desde el que se empieza a sumar para granizo (la mitad del umbral del SPC para 5 cm). */
export const SHIP_ALGO = 0.5;
/** Ráfagas (km/h): empieza a sumar, severa (58 mph) y muy severa (75 mph). */
export const RAFAGA_KMH = [70, 93, 121] as const;
/** Ráfagas medidas (km/h): aviso por viento y tormenta severa del NWS. */
export const MEDIDA_KMH = [74, 93] as const;
/** Isoterma de 0 °C muy alta (m sobre el suelo): el granizo chico se derrite antes de llegar. */
const FZL_ALTA = 4500;

/** Enfriamiento de un tope que pasa la tropopausa (K/km): el medio de los 7–9 que usan los métodos de topes. */
const LAPSE_OT = 8;

const n1 = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 1 });

/**
 * Tamaño estimado de la piedra más grande que podría sostener la tormenta (cm), de 0,5 en 0,5. La corriente ascendente W sale de
 * dos lados y vale la mayor: (1) una parte de la máxima teórica √(2·CAPE), de 25 a 45 % según las señales `sg`; (2) lo que el tope
 * pasa de largo: h = ΔT / 8 K/km y W = N·h, con N = 0,02 1/s. La piedra que cae a esa velocidad mide D = 3·Cd·ρaire·W² / (4·g·ρhielo),
 * con Cd 0,6, aire 0,8 y hielo 900 kg/m³: W² / 245 en cm. Queda siempre dentro del rango `tam`. Criterio de Nubento.
 */
export function tamanoCm(tam: Tamano, sg: number, cape: number | null, topeK: number, fzl: number | null): number | null {
  if (cape === null && !topeK) return null;
  const w = Math.max((0.25 + 0.04 * Math.min(5, sg)) * Math.sqrt(2 * Math.max(0, cape ?? 0)), (0.02 * 1000 * topeK) / LAPSE_OT);
  const d = (w * w) / 245 - ((fzl ?? 0) > FZL_ALTA ? 0.5 : 0), [a, b] = ([[0.5, 1.5], [2, 4.5], [5, 8]] as const)[tam - 1];
  return Math.round(Math.min(b, Math.max(a, d)) * 2) / 2;
}
/** Con qué se compara una piedra de ese tamaño. */
export const comoEs = (cm: number): string => (cm < 1 ? 'como una arveja' : cm < 2 ? 'como una uva' : cm < 3 ? 'como una aceituna grande' : cm < 4 ? 'como una nuez' : cm < 5 ? 'como una pelota de golf' : cm < 6.5 ? 'como un huevo' : 'como una pelota de tenis');

/** `d`: el día de acuerdo entre modelos en ese lugar (consensusDay), o null. `alturaKm`: del tope más frío. `x`: lo que miden las estaciones y demás. */
export function peligrosDe(s: SatStorm, d: ModelDay | null, alturaKm: number | null = null, x: Evidencia | null = null): Peligros {
  const ve: string[] = [], modelos: string[] = [];
  const crece = !!s.cool && !s.cool.merged && s.cool.dC <= -5;
  const cae = !!s.cool && !s.cool.merged && s.cool.dC >= 5;
  if (s.ot) ve.push(`tope que sobresale ${n1(Math.round(s.ot.maxDiffK))} °C sobre el yunque: corriente ascendente muy fuerte${s.ot.hace ? ` (hace ${s.ot.hace} min; ahora no se ve)` : ''}`);
  const sigue = (s.ot?.veces ?? 0) >= 3;
  if (sigue) ve.push('los topes se repiten hace 20 minutos o más: la corriente se mantiene');
  if (s.uv) ve.push('U/V fría junto al tope');
  if (s.signals.includes('salto')) ve.push('salto de rayos: se intensificó de golpe');
  const elec = electrico(s.perMin, s.big);
  if (elec) ve.push(`${elec > 1 ? 'muchísimos' : 'muchos'} rayos: ${Math.round(s.perMin)} por minuto`);
  if (crece) ve.push('el tope se enfría rápido: está creciendo');
  if (cae && s.ot) ve.push('el tope se calienta rápido: puede estar largando el aire frío');

  const cape = d?.cape ?? null, ship = d?.shipDia ?? d?.ship ?? null, shear = d?.shear ?? null;
  // Si el modelo no da la tormenta que el satélite sí ve, vale el viento del día con energía de sobra.
  const sup = (d?.shearStorm ?? 0) >= SUP_SHEAR_MS || ((shear ?? 0) >= SUP_SHEAR_MS && (cape ?? 0) >= SUP_CAPE);
  const casi = !sup && (shear ?? 0) >= SUPERCELL_SHEAR_MS && (cape ?? 0) >= 1000;
  const kmh = d?.windex ? Math.round((d.windex * KT_MS * 3.6) / 5) * 5 : null;
  if (ship !== null) modelos.push(`SHIP ${n1(ship)} (granizo muy grande: desde 1)`);
  if (cape !== null) modelos.push(`CAPE ${Math.round(cape)} J/kg`);
  if (shear !== null) modelos.push(`cortante 0–6 km de ${Math.round(shear / KT_MS)} nudos`);
  if (kmh) modelos.push(`ráfagas de tormenta de hasta ~${kmh} km/h (WINDEX)`);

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
  // Ráfagas: tormenta intensa, rápida o que se desarma, con aire que favorece descensos fuertes.
  const sr = señales + (elec > 1 ? 1 : 0) + ((s.motion?.kmh ?? 0) >= 50 ? 1 : 0) + (cae && s.ot ? 1 : 0) + (x?.bajon ? 1 : 0);
  const er = (kmh ?? 0) >= RAFAGA_KMH[1] ? 2 : (kmh ?? 0) >= RAFAGA_KMH[0] ? 1 : kmh !== null && kmh < 50 ? -1 : 0;
  // Supercelda: dura. Si se sabe en cuántas imágenes tuvo topes, «alta» pide 20 minutos o más. El satélite no ve la rotación; sin el ambiente de los modelos no se dice nada. Un sistema enorme no es una.
  const es = sup ? 2 : casi ? 1 : 0;
  const c = es ? nivel(señales + (señales ? elec : Math.min(1, elec)), es) : 0, sc = (s.big && c > 1 ? 1 : c === 3 && s.ot && (s.ot.veces ?? 3) < 3 ? 2 : c) as Chance, stp = d?.stpDia ?? d?.stp ?? 0;
  // Lo medido manda sobre lo estimado, siempre para arriba. Que el SMN lo nombre alcanza para «media».
  const sube = (c: Chance, ...a: number[]) => Math.max(c, ...a) as Chance;
  const piso = !x ? 0 : Math.max(x.rafaga > 1 ? 3 : x.rafaga, x.granizo, x.acp ? (x.acp.severa ? 3 : 1) : 0) as Clase;
  return {
    granizo: { c: sube(cg(eg), x?.granizo ? x.granizo + 1 : 0, x?.acp?.granizo ? 2 : 0), tam },
    cm: tamanoCm(tam, sg, cape === null && !s.cape ? null : Math.max(cape ?? 0, s.cape?.cape ?? 0), s.ot?.maxDiffK ?? 0, d?.fzl ?? null),
    rafagas: { c: sube(nivel(sr, er), x?.rafaga ? x.rafaga + 1 : 0, x?.acp?.rafagas ? 2 : 0), kmh },
    supercelda: { c: sc },
    tornado: { c: Math.min(sc, stp >= STP_FAVORABLE ? 2 : stp >= STP_ALGO ? 1 : 0) as Chance },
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

export const PEL_NOMBRE: Record<PeligroId, string> = { granizo: 'Granizo', rafagas: 'Ráfagas fuertes', supercelda: 'Supercelda', tornado: 'Ambiente de tornado', altura: 'Altura del tope' };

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
  // «Poco favorable» en cada tormenta alarma sin decir nada: queda en el color y en la ficha.
  if (q === 'tornado') return c < 2 ? '' : `Tornado: ambiente ${TORNADO_TEXT[c].toLowerCase()}`;
  const w = CHANCE_TEXT[c].toLowerCase();
  if (q === 'granizo') return `Granizo: ${w}`;
  if (q === 'rafagas') return `Ráfagas: ${w}`;
  return `Supercelda: ${w}`;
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

