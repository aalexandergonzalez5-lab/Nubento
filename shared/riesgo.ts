/**
 * Mapa de riesgo de Nubento: los peligros de un día en un lugar y la grilla de toda la región (GET /api/riesgo/:dia).
 * El mapa, la tira del inicio y la ficha de un punto salen de las mismas cuentas, así nunca se contradicen.
 */
import {
  chanceOf, consensus, dayProbs, KT_MS, SHIP_FAVORABLE, SUP_SHEAR_MS, WET_CAPE, WET_MM, type Chance, type ModelDay,
} from './modelos.ts';
import { SHIP_ALGO, type Tamano } from './peligros.ts';

/** Lluvia de un día que ya puede anegar calles (criterio de Nubento, no un umbral oficial). */
export const LLUVIA_FUERTE_MM = 30;
export type RiesgoId = 'granizo' | 'rafagas' | 'supercelda' | 'lluvia';
export const RIESGOS: RiesgoId[] = ['granizo', 'rafagas', 'supercelda', 'lluvia'];

type P = { n: number; of: number; c: Chance };
export interface PeligrosDia {
  tormenta: P;
  /** tam: tamaño posible si cae, por el ambiente. */
  granizo: P & { tam: Tamano };
  /** kmh: lo que podría dar una tormenta (0: nada). viento: ráfaga que da el propio modelo (km/h). */
  rafagas: P & { kmh: number; viento: number | null };
  supercelda: P;
  /** Entre cuánto y cuánto llueve según el modelo; null: ninguno lo da. mm: lo de acuerdo. */
  lluvia: P & { lo: number | null; hi: number | null; mm: number };
}
export function peligrosDia(ds: ModelDay[]): PeligrosDia {
  const p = dayProbs(ds), cd = p.cd, ship = cd.ship ?? 0;
  const mms = ds.flatMap((d) => (d.precip === null ? [] : [d.precip])), nl = mms.filter((x) => x >= LLUVIA_FUERTE_MM).length;
  return {
    tormenta: p.storm,
    granizo: { ...p.hail, tam: ship > SHIP_FAVORABLE ? 3 : ship >= SHIP_ALGO || (cd.shearStorm ?? 0) >= SUP_SHEAR_MS ? 2 : 1 },
    // La ráfaga puede ser de tormenta (WINDEX) o de viento que da el modelo: vale la más probable.
    rafagas: { ...(p.gust.c > p.sgust.c ? p.gust : p.sgust), kmh: p.storm.n && cd.windex ? Math.round((cd.windex * KT_MS * 3.6) / 5) * 5 : 0, viento: cd.gust === null ? null : cd.gust * 3.6 },
    supercelda: p.sup,
    lluvia: { n: nl, of: mms.length, c: chanceOf(nl, mms.length), lo: mms.length ? Math.min(...mms) : null, hi: mms.length ? Math.max(...mms) : null, mm: consensus(mms) ?? 0 },
  };
}

export const PARTES = ['Madrugada', 'Mañana', 'Tarde', 'Noche'], HORAS = ['0 a 6', '6 a 12', '12 a 18', '18 a 24'];
/** Tormenta en cada parte del día: cuántos modelos dan ahí lluvia con aire inestable. null: esa parte no la da ninguno. */
export function partesDe(ds: ModelDay[], dia: Chance = dayProbs(ds).storm.c): ({ c: Chance; mm: number } | null)[] {
  return PARTES.map((_, k) => {
    const xs = ds.flatMap((d) => { const q = d.partes?.[k]; return q && q.mm !== null && typeof q.cape === 'number' ? [{ mm: q.mm, cape: q.cape }] : []; });
    // Una parte no puede ser más probable que el día entero (pasa si a un modelo le falta esa parte).
    return xs.length ? { c: Math.min(dia, chanceOf(xs.filter((q) => q.mm >= WET_MM && q.cape >= WET_CAPE).length, xs.length)) as Chance, mm: consensus(xs.map((q) => q.mm))! } : null;
  });
}

/** Lo que cubre el mapa, cada 0,25°. */
export const CAJA = { oeste: -76, norte: -20, paso: 0.25, ni: 121, nj: 145 };
export const lonDe = (i: number) => CAJA.oeste + i * CAJA.paso;
export const latDe = (j: number) => CAJA.norte - j * CAJA.paso;

/** Una capa: un byte por casilla. c*: probabilidad 0–3. */
export const CAPAS = ['tormenta', 'granizo', 'rafagas', 'supercelda', 'lluvia', 'tam', 'kmh', 'mm', 'p0', 'p1', 'p2', 'p3'] as const;
export type CapaRiesgo = (typeof CAPAS)[number];
export const SIN_DATO = 255;
export interface RiesgoResponse {
  /** AAAA-MM-DD, hora argentina. */
  fecha: string;
  modelos: { nombre: string; run: string }[];
  /** Qué partes del día se saben. */
  partes: boolean[];
  /** Base64 de cada capa. */
  capas: Record<CapaRiesgo, string>;
}
