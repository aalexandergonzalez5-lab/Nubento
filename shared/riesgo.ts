/**
 * Mapa de riesgo de Nubento: los peligros de un día en un lugar y la grilla de toda la región (GET /api/riesgo/:dia).
 * El mapa, la tira del inicio y la ficha de un punto salen de las mismas cuentas, así nunca se contradicen.
 */
import {
  ambienteTornado, chanceOf, consensus, dayProbs, SHIP_CINCO_CM, SHIP_CON_SUP, STORM_MM, WET_CAPE, type Chance, type ModelDay,
} from './modelos.ts';
import type { Clase, Tamano } from './peligros.ts';
import type { Potencial } from './potencial.ts';

/** Lluvia de un día que ya puede anegar calles (criterio de Nubento, no un umbral oficial). */
export const LLUVIA_FUERTE_MM = 30;
export type RiesgoId = 'granizo' | 'rafagas' | 'supercelda' | 'tornado' | 'lluvia';
export const RIESGOS: RiesgoId[] = ['granizo', 'rafagas', 'supercelda', 'tornado', 'lluvia'];

type P = { n: number; of: number; c: Chance };
export interface PeligrosDia {
  tormenta: P;
  /** tam: tamaño posible si cae, por el ambiente. */
  granizo: P & { tam: Tamano };
  rafagas: P;
  supercelda: P;
  /** c: qué tan favorable es el ambiente (TORNADO_TEXT), no una probabilidad. */
  tornado: P;
  /** Entre cuánto y cuánto llueve según el modelo; null: ninguno lo da. */
  lluvia: P & { lo: number | null; hi: number | null };
}
const conSupercelda = (r: P, s: P): P => (s.c - 1 > r.c ? { ...s, c: (s.c - 1) as Chance } : r);
export function peligrosDia(ds: ModelDay[]): PeligrosDia {
  const p = dayProbs(ds), cd = p.cd, ship = cd.ship ?? 0;
  const mms = ds.flatMap((d) => (d.precip === null ? [] : [d.precip])), nl = mms.filter((x) => x >= LLUVIA_FUERTE_MM).length;
  return {
    tormenta: p.storm,
    granizo: { ...p.hail, tam: ship >= SHIP_CINCO_CM ? 3 : ship >= SHIP_CON_SUP ? 2 : 1 },
    // La ráfaga puede ser de una nube que se desploma (WINDEX) o de viento que da el modelo: vale la más probable. Las
    // superceldas también las dan y ningún modelo de estos las resuelve: cuentan un escalón menos.
    rafagas: conSupercelda(p.gust.c > p.sgust.c ? p.gust : p.sgust, p.sup),
    supercelda: p.sup,
    tornado: p.tor,
    lluvia: { n: nl, of: mms.length, c: chanceOf(nl, mms.length), lo: mms.length ? Math.min(...mms) : null, hi: mms.length ? Math.max(...mms) : null },
  };
}

export const PARTES = ['Madrugada', 'Mañana', 'Tarde', 'Noche'], HORAS = ['0 a 6', '6 a 12', '12 a 18', '18 a 24'];
/**
 * Tormenta en cada parte del día: cuántos modelos dan ahí lluvia con aire inestable. Los modelos aciertan más el día que la
 * hora: si uno la da en esa parte y los demás justo antes o después, es «media». null: esa parte no la da ninguno.
 */
export function partesDe(ds: ModelDay[], dia: Chance = dayProbs(ds).storm.c): ({ c: Chance; mm: number } | null)[] {
  return PARTES.map((_, k) => {
    const hay = (d: ModelDay, h: number) => { const q = d.partes?.[h]; return !!q && (q.mm ?? 0) >= STORM_MM && (q.cape ?? 0) >= WET_CAPE; };
    const xs = ds.flatMap((d) => { const q = d.partes?.[k]; return q && q.mm !== null && typeof q.cape === 'number' ? [{ mm: q.mm, aca: hay(d, k), cerca: hay(d, k - 1) || hay(d, k) || hay(d, k + 1) }] : []; });
    const n = xs.filter((q) => q.aca).length;
    // Una parte no puede ser más probable que el día entero (pasa si a un modelo le falta esa parte).
    return xs.length ? { c: Math.min(dia, n && xs.every((q) => q.cerca) ? Math.max(2, chanceOf(n, xs.length)) : chanceOf(n, xs.length)) as Chance, mm: consensus(xs.map((q) => q.mm))! } : null;
  });
}

/** Ambiente para tornados a la hora de la tormenta, en cada parte del día. null: ningún modelo lo da por parte. */
export const tornadoPartes = (ds: ModelDay[], ps = partesDe(ds)): (Chance | null)[] => PARTES.map((_, k) => {
  const xs = ds.flatMap((d) => { const v = d.partes?.[k]?.tor; return typeof v === 'number' ? [v] : []; });
  return xs.length && ps[k] ? ambienteTornado(xs, ps[k].c) : null;
});

/** La parte del día (0 a 3) de un momento, en hora argentina. */
export const parteDe = (now: number) => Math.floor(new Date(now - 3 * 3600_000).getUTCHours() / 6);
/** Las partes de `fecha` en que están las tormentas de una imagen: la de esa hora y, si falta menos de una hora, la que sigue. */
export const partesVivas = (hora: number, fecha: string) => {
  const t0 = Date.parse(`${fecha}T03:00:00Z`), H6 = 6 * 3600_000;
  return [0, 1, 2, 3].filter((k) => hora < t0 + (k + 1) * H6 && hora + 3600_000 > t0 + k * H6);
};
/** Las partes que quedan de un día: hoy, desde la de ahora. */
export const quedan = (hoy: boolean, now: number) => [0, 1, 2, 3].filter((k) => !hoy || k >= parteDe(now));

/**
 * Un peligro en una parte del día: no más probable que la tormenta en esas horas. El granizo grande y las superceldas miran
 * además el potencial de esas horas (los índices de los modelos son lo más alto del día): sin potencial bajan un escalón, y
 * con potencial alto suben uno, hasta «media», si algún modelo ya lo mostraba o si todos dan tormenta. `pot` null: no se sabe, no cambia nada.
 */
export function enParte(id: RiesgoId, c: number, tormenta: number, pot: number | null): Chance {
  const x = Math.min(c, tormenta);
  // El potencial sale de una cuenta hecha con granizo y con ráfagas: si es alto y puede haber tormenta, el viento no es «muy bajo».
  if (id === 'rafagas') return (pot === 3 && tormenta && !x ? 1 : x) as Chance;
  if (pot === null || (id !== 'granizo' && id !== 'supercelda')) return x as Chance;
  return (pot === 0 ? Math.max(0, x - 1) : pot === 3 && x < 2 && (x || tormenta === 3) ? x + 1 : x) as Chance;
}
/** Los peligros de un punto en esas partes (lo más probable de cada una). null: falta alguna, vale lo del día. */
export function peligrosEn(ds: ModelDay[], pots: (Potencial | null)[] | undefined, ks: number[]): (Record<RiesgoId, Chance> & { tormenta: Chance }) | null {
  const p = peligrosDia(ds), ps = partesDe(ds, p.tormenta.c);
  if (!ks.length || ks.some((k) => !ps[k])) return null;
  const ts = tornadoPartes(ds, ps);
  const max = (f: (k: number) => number) => Math.max(...ks.map(f)) as Chance;
  return { tormenta: max((k) => ps[k]!.c), ...(Object.fromEntries(RIESGOS.map((id) => [id, max((k) => (id === 'tornado' ? ts[k] : null) ?? enParte(id, p[id].c, ps[k]!.c, pots?.[k]?.c ?? null))])) as Record<RiesgoId, Chance>) };
}
/** El mayor potencial de esas partes. */
export const potencialDe = (pots: (Potencial | null)[] | undefined, ks: number[]): Potencial | null => ks.reduce<Potencial | null>((a, k) => { const q = pots?.[k]; return q && (!a || q.c > a.c) ? q : a; }, null);

/** Una tormenta severa vista por satélite y rayos (estimada, no un reporte confirmado). */
export interface SeveraVista { t: number; lon: number; lat: number }
/** El primer mapa que se armó ayer y las severas que se vieron ese día. */
export interface RiesgoAyerResponse { hecho: string; riesgo: RiesgoResponse; severas: SeveraVista[] }

/** Lo que cubre el mapa, cada 0,25°. */
export const CAJA = { oeste: -76, norte: -20, paso: 0.25, ni: 121, nj: 145 };
export const lonDe = (i: number) => CAJA.oeste + i * CAJA.paso;
export const latDe = (j: number) => CAJA.norte - j * CAJA.paso;

/** Una capa: un byte por casilla, 0 a 3. p*: tormenta en cada parte del día; q*: potencial; t*: ambiente para tornados en cada parte. */
export const CAPAS = ['tormenta', 'granizo', 'rafagas', 'supercelda', 'tornado', 'lluvia', 'p0', 'p1', 'p2', 'p3', 'q0', 'q1', 'q2', 'q3', 't0', 't1', 't2', 't3'] as const;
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
/** La tormenta más cercana a un lugar (GET /api/riesgo/cerca): la que llega antes o, si no viene ninguna, la que está más cerca. */
export const CERCA_KM = 200;
export interface CercaResponse {
  /** null: sin satélite o rayos recientes. */
  hora: string | null;
  t: { clase: Clase; km: number; hacia: number; mov: { kmh: number; heading: number } | null; /** Minutos que tarda; null: no viene. */ eta: number | null } | null;
}
/** Lo que suman las tormentas que hay ahora (GET /api/riesgo/vivo): mismas casillas; `tam`, tamaño posible del granizo. */
export const VIVAS = ['tormenta', 'granizo', 'tam', 'rafagas', 'supercelda', 'lluvia'] as const;
export interface RiesgoVivoResponse {
  /** De cuándo son los rayos (ISO). null: sin datos recientes. */
  hora: string | null;
  capas: Record<(typeof VIVAS)[number], string> | null;
}
