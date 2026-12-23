/**
 * Potencial de una zona en cada parte del día: si se forma una tormenta ahí, qué tan fuerte la deja ser el aire que hay. Junta
 * lo que muestran los mapas de la sinóptica (ECMWF, cada 3 h). No dice si va a haber tormenta: eso es la probabilidad.
 *
 * Los cortes salen de estudios hechos con tormentas de Sudamérica, no de Estados Unidos (docs/severo-inicio.md):
 * - Severa: la función de dos Santos, Nascimento y Allen (2023), ajustada con granizo grande y ráfagas del centro-sur de
 *   Brasil y usada para toda Sudamérica subtropical por dos Santos y otros (2025). Pesa mucho más el viento en altura.
 * - Muy severa: además CAPE × cortante de 20 000 m³/s³ (Craven y otros 2004), que en los globos de RELAMPAGO, en Córdoba,
 *   se dio el 37 % de los días con tormentas (Schumacher y otros 2021), y cortante de 20 m/s, el corte de Elkins y Hence
 *   (2024) para las tormentas con granizo de Córdoba.
 * Esas cuentas usan la CAPE de la capa mezclada y los mapas traen la más inestable, que da bastante más. La equivalencia se
 * midió con los 3671 globos de 2026 de diez observatorios de Argentina y el sur de Brasil (scripts/calibrar-potencial.ts).
 */
import { SUP_SHEAR_MS, WET_CAPE, type Chance, type Grado } from './modelos.ts';

export const SEVERA = 13_355_291, SEVERA_EXP = 3.88, SEVERA_CAPE = 100, SEVERA_CORTE = 4;
/** Cuánto de la CAPE más inestable es de la capa mezclada, y con cuánto rocío en el suelo vale (si no, la energía está más arriba). */
export const MEZCLADA = 0.4, ROCIO_MIN_C = 14;
/** Craven, pasado a la CAPE más inestable: da una cantidad parecida de globos (60 contra 52) que 20 000 con la mezclada. */
export const MUY_SEVERA = 40_000;
/** Tanta energía con tanto viento que alcanza sola para «alto»: 6 de los 3671 globos de 2026. */
export const EXTREMA = 80_000;
/** Dentro de cada nivel de arriba, el mapa separa dos: con cuánta energía por viento se pasa a «muy alto» y a «extremo» (criterio de Nubento). */
export const POT_MUY = 90_000, POT_EXTREMO = 160_000;
/** Desde qué parte de «severa» ya es «bajo». */
export const ALGO = 0.25;
/** 1 o más: ambiente de tormenta severa en Sudamérica. */
export const severa = (mezclada: number, corte: number) => (mezclada >= SEVERA_CAPE && corte >= SEVERA_CORTE ? (mezclada * corte ** SEVERA_EXP) / SEVERA : 0);

/** Lo que ayuda a que se dispare o crezca. Bits, en este orden. */
export const AYUDAS = ['frente', 'norte', 'frio', 'giro', 'rota'] as const;
export type Ayuda = (typeof AYUDAS)[number];
export const AYUDA_TEXT: Record<Ayuda, string> = {
  frente: 'hay un frente cerca', norte: 'entra aire cálido y húmedo del norte', frio: 'hay aire frío arriba', giro: 'pasa una vaguada en altura', rota: 'el viento gira con la altura en los primeros 3 km',
};
/** Frente a menos de esto (km); viento del norte a unos 750 o 1500 m (m/s, el de Bonner 1968 para la corriente en chorro en capas bajas; se miran dos alturas porque acá el máximo va de menos de 1 a 2 km); 850 menos 500 hPa (°C); giro a 500 hPa (10⁻⁵/s); helicidad 0–3 km (m²/s²), que en Sudamérica separa mejor el tamaño del granizo que el viento en altura solo (Bechis y otros 2025). */
export const FRENTE_KM = 150, NORTE_MS = 12, FRIO_C = 30, GIRO = 6, ROTA = 150;

/** NaN: sin dato (la cordillera está más arriba que ese nivel, o falta la carta). */
export interface Aire { cape: number; corte: number; rocio: number; norte: number; dT: number; giro: number; frente: number; /** Positiva: favorece la rotación en el hemisferio sur. */ rota: number }
export interface Potencial { c: Chance; /** Lo mismo en los seis niveles del mapa. */ r: Grado; /** Energía y viento en altura, 0 a 3. */ e: Chance; v: Chance; a: Ayuda[] }

const nivel = (x: number, k: readonly number[]): Chance => (x >= k[2] ? 3 : x >= k[1] ? 2 : x >= k[0] ? 1 : 0);
export const energiaDe = (cape: number) => nivel(cape, [WET_CAPE, 1000, 2500]);
export const corteDe = (ms: number) => nivel(ms, [10, SUP_SHEAR_MS, 25]);

/**
 * Con energía y viento pero sin nada que dispare la tormenta, baja un escalón. «Alto» pide dos ayudas, y que una sea algo que dispare la
 * tormenta (un frente, una vaguada o la corriente del norte). Lo que no se sabe no resta.
 */
export function potencialDe(x: Aire): Potencial | null {
  if (!Number.isFinite(x.cape) || !Number.isFinite(x.corte)) return null;
  const q: [Ayuda, number, boolean][] = [['frente', x.frente, x.frente <= FRENTE_KM], ['norte', x.norte, x.norte >= NORTE_MS], ['frio', x.dT, x.dT >= FRIO_C], ['giro', x.giro, x.giro >= GIRO], ['rota', x.rota, x.rota >= ROTA]];
  const a = q.filter((y) => y[2]).map((y) => y[0]), n = a.length + (q.some((y) => Number.isNaN(y[1])) ? 1 : 0);
  const v = corteDe(x.corte), s = x.rocio < ROCIO_MIN_C ? 0 : severa(x.cape * MEZCLADA, x.corte);
  const b = s >= 1 ? (v >= 2 && x.cape * x.corte >= MUY_SEVERA ? 3 : 2) : s >= ALGO ? 1 : 0;
  const dispara = q.slice(0, 4).some((y) => y[0] !== 'frio' && (y[2] || Number.isNaN(y[1])));
  const extrema = b === 3 && x.cape * x.corte >= EXTREMA;
  const c = (extrema ? 3 : !dispara ? Math.max(0, b - 1) : n === 1 ? Math.min(2, b) : b) as Chance, xs = x.cape * x.corte;
  const r = (c === 3 ? (xs >= POT_EXTREMO ? 6 : xs >= POT_MUY ? 5 : 4) : c === 2 ? (b === 3 ? 4 : 3) : c === 1 ? (s >= ALGO * 2 ? 2 : 1) : 0) as Grado;
  return { c, r, e: energiaDe(x.cape), v, a };
}
