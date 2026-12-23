/**
 * Qué tipo de tormenta es lo más probable, con lo que se ve desde el satélite (nube, rayos, topes) y el ambiente de los
 * modelos. Es un CRITERIO DE NUBENTO (docs/tipo-tormenta.md): sin radar no se ve la rotación ni la estructura de la lluvia,
 * así que se dice lo más probable y qué otra cosa podría ser, nunca una certeza. Lo que falta no resta: se avisa.
 */
import { numero } from './formato.ts';
import type { SatStorm } from './tormentas-sat.ts';
import type { Chance } from './modelos.ts';

export type TipoId = 'simple' | 'multicelda' | 'supercelda' | 'linea' | 'scm';
/** Qué tan seguro: 1 podría ser, 2 probable, 3 muy probable. */
export type Seguro = 1 | 2 | 3;

export interface TipoTormenta {
  id: TipoId;
  c: Seguro;
  /** Lo segundo más probable, si quedó cerca. */
  otra?: TipoId;
  /** Qué chance hay de que tenga una supercelda adentro (sistemas y multiceldas). */
  adentro?: Seguro;
  /** Nube del tamaño de un complejo convectivo de mesoescala (Maddox 1980). */
  ccm?: boolean;
  ve: string[];
  /** Qué dato faltó. */
  falta?: string;
}

export const TIPO: Record<TipoId, { nombre: string; es: string }> = {
  simple: { nombre: 'Celda simple', es: 'Una tormenta sola y chica. Suele durar menos de una hora.' },
  multicelda: { nombre: 'Multicelda', es: 'Varias celdas juntas: mientras unas se apagan nacen otras al lado, y por eso dura más.' },
  supercelda: { nombre: 'Supercelda', es: 'Una sola corriente que sube y rota. Dura mucho y es la que más granizo grande puede dar.' },
  linea: { nombre: 'Línea de tormentas', es: 'Muchas tormentas en fila que avanzan juntas (es un SCM con forma de línea). Lo típico son las ráfagas en el borde de adelante.' },
  scm: { nombre: 'SCM', es: 'Sistema convectivo de mesoescala: muchas tormentas unidas en más de 100 km. Puede llover fuerte durante horas.' },
};
export const SEGURO: Record<Seguro, string> = { 1: 'podría ser', 2: 'probable', 3: 'muy probable' };

export interface Forma {
  /** Largo y ancho (km) de la zona con rayos; null: muy pocos rayos para medirla. */
  zona: { largo: number; ancho: number } | null;
  /** Celdas de rayos separadas (server/celdas-rayos.ts). */
  celdas: number;
  /** Supercelda, según shared/peligros.ts: de la única celda o de la que más chance tiene. */
  sup: Chance;
}
export interface AmbienteTipo {
  /** Cortante 0–6 km (m/s). null: no hay modelos. */
  shear: number | null;
}

/** SCM: zona de tormentas de 100 km o más (Glosario de la AMS). */
export const SCM_KM = 100;
const SCM_KM2 = 10_000;
/** Tres veces más larga que ancha: el GLM ubica cada rayo con unos 10 km de error y ensancha las líneas. */
const LINEA_X = 3;
/** Cortante (m/s): menos de esto no organiza (NWS: 20 nudos). */
const SHEAR_POCO = 10;
const n0 = (x: number) => numero(Math.round(x));

/** Largo y ancho de una nube de puntos (km), sin el 5 % de cada punta. */
export function medir(ps: { lon: number; lat: number }[]): Forma['zona'] {
  if (ps.length < 20) return null;
  const n = ps.length, my = ps.reduce((a, p) => a + p.lat, 0) / n, mx = ps.reduce((a, p) => a + p.lon, 0) / n, k = Math.cos((my * Math.PI) / 180);
  const xy = ps.map((p) => [(p.lon - mx) * 111.32 * k, (p.lat - my) * 111.32]);
  let a = 0, b = 0, c = 0;
  for (const [x, y] of xy) (a += x * x), (b += x * y), (c += y * y);
  const g = Math.atan2(2 * b, a - c) / 2, u = Math.cos(g), v = Math.sin(g);
  const ancho = (f: (p: number[]) => number) => {
    const s = xy.map(f).sort((p, q) => p - q);
    return s[Math.floor(0.95 * (n - 1))] - s[Math.ceil(0.05 * (n - 1))];
  };
  return { largo: Math.round(ancho(([x, y]) => x * u + y * v)), ancho: Math.round(ancho(([x, y]) => y * u - x * v)) };
}

type Mirada = Pick<SatStorm, 'areaKm2' | 'big' | 'ageMin' | 'ot' | 'signals'>;

export function tipoDe(s: Mirada, f: Forma, a: AmbienteTipo): TipoTormenta {
  const z = f.zona, sh = a.shear, topes = s.ot?.n ?? 0, ve: string[] = [];
  const extensa = !!z && z.largo >= SCM_KM && f.celdas >= 3 && s.areaKm2 >= SCM_KM2;
  const fila = !!z && f.celdas >= 3 && z.largo >= LINEA_X * Math.max(z.ancho, 10);
  const p: Record<TipoId, number> = { simple: 0, multicelda: 0, supercelda: 0, linea: 0, scm: 0 };

  p.simple = (f.celdas <= 1 ? 2 : 0) + (s.areaKm2 < 1500 ? 1 : 0) + (sh !== null && sh < SHEAR_POCO ? 1.5 : 0) + (s.ageMin < 60 ? 0.5 : 0) - (s.signals.length ? 1 : 0) - (s.areaKm2 >= 5000 ? 1.5 : 0);
  // Un sistema así de grande está hecho de multiceldas: no es otra posibilidad.
  // Con chance media o alta de supercelda, tener varias zonas de rayos no la baja: el radar vio rotación en el 45 % de las
  // que tenían una o dos y en el 48 % de las de tres o más (86 tormentas). El GLM ubica cada rayo con unos 10 km de error y una sola tormenta da varias.
  const fuerte = f.sup >= 2;
  p.multicelda = extensa || s.big ? 0 : (f.celdas >= 2 ? (fuerte ? 1.5 : 3) : 0) + (topes >= 3 && !fuerte ? 1 : 0) + (s.areaKm2 >= 2000 ? 1 : 0) + (sh !== null && sh >= SHEAR_POCO ? 0.5 : 0) + (s.ageMin >= 60 ? 0.5 : 0);
  // En un sistema, la supercelda es una de sus celdas: va como «adentro», no como el tipo de todo el conjunto.
  p.supercelda = extensa || s.big ? 0 : [0, 1, 4, 5.5][f.sup] - (fuerte ? 0 : f.celdas >= 2 ? 1 : 0);
  // El yunque de una sola supercelda también puede pasar ese tamaño: ahí manda la zona con rayos.
  p.scm = s.big ? 6 : extensa ? 5.5 : s.areaKm2 >= 3 * SCM_KM2 ? (fuerte && z && z.largo < SCM_KM ? 3 : 4.5) : 0;
  p.linea = fila && z!.largo >= SCM_KM ? p.scm + 1.5 : 0;

  const ord = (Object.keys(p) as TipoId[]).sort((x, y) => p[y] - p[x]), id = ord[0];
  // Una línea ya es un SCM: que quede segundo no es una duda.
  const seg = ord.slice(1).find((t) => !(id === 'linea' && t === 'scm'))!, dif = p[id] - p[seg];
  let c: Seguro = dif >= 2.5 ? 3 : dif >= 1 ? 2 : 1;
  // El satélite no ve la rotación: dice lo mismo que la probabilidad de la ficha («podría ser» con media, «probable» con alta).
  if (id === 'supercelda') c = f.sup === 3 ? 2 : 1;
  // Sin los modelos no se puede descartar una supercelda en una tormenta con señales.
  if (sh === null && s.signals.length && (id === 'simple' || id === 'multicelda')) c = Math.min(c, 2) as Seguro;

  // Recién nacida, o en un ambiente que puede organizarla: todavía puede cambiar.
  if (id === 'simple' && (s.ageMin < 30 || f.sup)) c = Math.min(c, 2) as Seguro;
  // Una sola zona de rayos: que sean varias celdas se supone por el tamaño, no se ve.
  if (id === 'multicelda' && f.celdas < 2) c = 1;
  if (id === 'multicelda' && f.sup === 3) c = Math.min(c, 2) as Seguro;

  if (f.celdas > 1) ve.push(`${f.celdas} zonas de rayos separadas`);
  else ve.push(f.celdas ? 'una sola zona de rayos' : 'pocos rayos');
  if (z) ve.push(`la parte activa mide unos ${n0(z.largo)} km de largo${fila ? ` y ${n0(z.ancho)} de ancho` : ''}`);
  ve.push(`nube fría de ${n0(s.areaKm2)} km²`);
  if (topes) ve.push(topes > 1 ? `${topes} topes que sobresalen` : 'un tope que sobresale');
  if (sh !== null) ve.push(sh >= 20 ? 'el viento cambia mucho con la altura: puede organizar superceldas' : sh >= SHEAR_POCO ? 'el viento cambia algo con la altura: ayuda a que se organicen' : 'el viento cambia poco con la altura: cuesta que se organicen');

  const adentro = id !== 'supercelda' && f.celdas >= 2 && f.sup >= 2;
  const otra = dif < 2 && p[seg] >= 1 && !(adentro && seg === 'supercelda') ? seg : null;
  return {
    id, c, ve,
    ...(otra ? { otra } : {}),
    ...(adentro ? { adentro: (f.sup - 1) as Seguro } : {}),
    ...(s.big ? { ccm: true } : {}),
    ...(sh === null ? { falta: 'Faltan los modelos: no se puede saber si podría ser una supercelda.' } : {}),
  };
}

/** En una frase corta, para Nubi. */
export const tipoCorto = (t: TipoTormenta): string => `${TIPO[t.id].nombre} (${SEGURO[t.c]})${t.adentro ? `, ${t.adentro > 1 ? 'probablemente' : 'quizás'} con una supercelda adentro` : ''}`;
