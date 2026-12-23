/**
 * Potencial de una zona en cada parte del día: si se forma una tormenta ahí, qué tan fuerte la deja ser el aire que hay. Junta
 * lo que muestran los mapas de la sinóptica (ECMWF, cada 3 h). No dice si va a haber tormenta: eso es la probabilidad.
 *
 * La base es CAPE × cortante 0–6 km (Craven y Brooks 2004): con CAPE de capa mezclada, desde 20 000 m³/s³ se separan las
 * tormentas comunes de las que dan granizo de 5 cm o ráfagas de 120 km/h. Acá la CAPE es la más inestable, que da bastante
 * más, y la cortante llega a 500 hPa: por eso los cortes son más altos. Esos cortes y las ayudas son un criterio de Nubento.
 */
import { WET_CAPE, type Chance } from './modelos.ts';

export const FUERZA = [15_000, 30_000, 60_000] as const;
/** Lo que ayuda a que se dispare o crezca. Bits, en este orden. */
export const AYUDAS = ['frente', 'norte', 'frio', 'giro', 'humedo'] as const;
export type Ayuda = (typeof AYUDAS)[number];
export const AYUDA_TEXT: Record<Ayuda, string> = {
  frente: 'hay un frente cerca', norte: 'entra aire cálido y húmedo del norte', frio: 'hay aire frío arriba', giro: 'pasa una vaguada en altura', humedo: 'el aire está muy húmedo abajo',
};
/** Frente a menos de esto (km); viento del norte a 1500 m (m/s, el de Bonner 1968 para la corriente en chorro en capas bajas); 850 menos 500 hPa (°C); giro a 500 hPa (10⁻⁵/s); rocío (°C). */
export const FRENTE_KM = 150, NORTE_MS = 12, FRIO_C = 30, GIRO = 6, ROCIO_C = 20;
export const POTENCIAL_TEXT: Record<Chance, string> = { 0: 'Muy bajo', 1: 'Bajo', 2: 'Medio', 3: 'Alto' };

/** NaN: sin dato (la cordillera está más arriba que ese nivel, o falta la carta). */
export interface Aire { cape: number; corte: number; rocio: number; norte: number; dT: number; giro: number; frente: number }
export interface Potencial { c: Chance; /** Energía y viento en altura, 0 a 3. */ e: Chance; v: Chance; a: Ayuda[] }

const nivel = (x: number, k: readonly number[]): Chance => (x >= k[2] ? 3 : x >= k[1] ? 2 : x >= k[0] ? 1 : 0);
export const energiaDe = (cape: number) => nivel(cape, [WET_CAPE, 1000, 2500]);
export const corteDe = (ms: number) => nivel(ms, [10, 18, 25]);

/**
 * Con energía y viento pero sin nada que ayude, baja un escalón. «Alto» pide dos ayudas, y que una sea algo que dispare la
 * tormenta (un frente, una vaguada o la corriente del norte). Lo que no se sabe no resta. Sin viento que la ordene (menos de
 * 18 m/s), por más energía que haya, no pasa de «medio»; con menos de 10, de «bajo».
 */
export function potencialDe(x: Aire): Potencial | null {
  if (!Number.isFinite(x.cape) || !Number.isFinite(x.corte)) return null;
  const q: [Ayuda, number, boolean][] = [['frente', x.frente, x.frente <= FRENTE_KM], ['norte', x.norte, x.norte >= NORTE_MS], ['frio', x.dT, x.dT >= FRIO_C], ['giro', x.giro, x.giro >= GIRO], ['humedo', x.rocio, x.rocio >= ROCIO_C]];
  const a = q.filter((y) => y[2]).map((y) => y[0]), n = a.length + (q.some((y) => Number.isNaN(y[1])) ? 1 : 0);
  const v = corteDe(x.corte), b = x.cape < WET_CAPE ? 0 : Math.min(v >= 2 ? 3 : v + 1, nivel(x.cape * x.corte, FUERZA));
  const dispara = q.slice(0, 4).some((y) => y[0] !== 'frio' && (y[2] || Number.isNaN(y[1])));
  return { c: (n === 0 ? Math.max(0, b - 1) : n === 1 || !dispara ? Math.min(2, b) : b) as Chance, e: energiaDe(x.cape), v, a };
}
