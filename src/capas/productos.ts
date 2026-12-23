/** Lo que se puede poner en un panel del mapa: la lluvia estimada (con su escala) y las vistas del satélite. */
import { GRANIZO_NOMBRE } from '../../shared/tipo-precip.ts';
import { numero } from '../../shared/formato.ts';
import type { RainProductId } from '../../shared/lluvia.ts';
import { PEL_NOMBRE, PELIGROS, type PeligroId } from '../../shared/peligros.ts';

export type LluviaId = 'lluvia' | 'acumulado';
export type NubesId = 'foto' | 'color' | 'combo' | 'vapor';
/** Cualquier cosa que ocupa un panel de la pantalla dividida (los peligros van sobre las nubes en grises). */
export type VistaId = LluviaId | NubesId | PeligroId;
export type Horas = 1 | 3 | 24;

export interface Producto {
  id: LluviaId;
  name: string;
  short: string;
  unit: string;
  /** Extremos de la escala de colores (siempre logarítmica: lo poco ocupa tanto lugar como lo mucho). */
  range: [number, number];
  ticks: number[];
  words: { at: number; text: string }[];
  help: string;
}

export const PRODUCTOS: Record<LluviaId, Producto> = {
  lluvia: {
    id: 'lluvia',
    name: 'Lluvia ahora',
    short: 'Lluvia',
    unit: 'mm/h',
    range: [0.1, 150],
    ticks: [0.5, 2, 10, 50],
    words: [{ at: 0.9, text: 'débil' }, { at: 5, text: 'moderada' }, { at: 20, text: 'fuerte' }, { at: 90, text: 'muy fuerte' }],
    help: 'Cuánto estaría lloviendo en cada lugar, en milímetros por hora. Guiate por el color (débil, moderada, fuerte) y no por el número: debajo de un sistema de tormentas grande suele exagerar mucho.',
  },
  acumulado: {
    id: 'acumulado',
    name: 'Lluvia acumulada',
    short: 'Acumulado',
    unit: 'mm',
    range: [0.5, 200],
    ticks: [1, 5, 20, 100],
    words: [{ at: 1.5, text: 'poco' }, { at: 10, text: 'moderado' }, { at: 32, text: 'mucho' }, { at: 120, text: 'extremo' }],
    help: 'Cuánta lluvia se estima que cayó sumando las imágenes de 1, 3 o 24 horas, ajustada con lo que midieron en el día las estaciones oficiales de la zona (INA, INUMET y otras). Los picos muy locales pueden quedar cortos. 1 mm es 1 litro por metro cuadrado.',
  },
};

export const LIMITES =
  'Es una estimación de Nubento con las nubes y los rayos que ve el satélite (cada 10 min, en cuadros de ~2,5 km), no una medición: puede errarle a la cantidad y correrse unos km del lugar. Suele quedarse corta con lluvia de nubes bajas y cálidas, y puede marcar lluvia debajo de nubes altas que no llueven. Llega con unos 15 minutos de demora.';

export const NUBES: Record<NubesId, { name: string; short: string }> = {
  foto: { name: 'Nubes', short: 'Nubes' },
  color: { name: 'Infrarrojo', short: 'Infrarrojo' },
  combo: { name: 'Foto color', short: 'Foto color' },
  vapor: { name: 'Vapor de agua', short: 'Vapor' },
};
export const VISTAS: VistaId[] = ['color', 'combo', 'foto', 'vapor', 'lluvia', 'acumulado', ...PELIGROS];
export const esPeligro = (v: VistaId): v is PeligroId => (PELIGROS as string[]).includes(v);
const CORTO: Record<PeligroId, string> = { granizo: GRANIZO_NOMBRE, rafagas: 'Ráfagas', intensa: 'Lluvia int.', supercelda: 'Supercelda', altura: 'Altura' };
export const esLluvia = (v: VistaId): v is LluviaId => v === 'lluvia' || v === 'acumulado';
export const nombreDe = (v: VistaId) => (esLluvia(v) ? PRODUCTOS[v] : esPeligro(v) ? { name: PEL_NOMBRE[v], short: CORTO[v] } : NUBES[v]);

/** El producto del servidor: la lluvia del momento o el acumulado de esas horas. */
export const rainId = (p: LluviaId, horas: Horas): RainProductId => (p === 'lluvia' ? 'lluvia' : `acum${horas}`);

/** Posición (0–1) de un valor en una escala logarítmica. */
export const logPos = (v: number, lo: number, hi: number) => Math.log(v / lo) / Math.log(hi / lo);

/** Texto corto de milímetros: "0,4", "12", "85". */
export const fmtMm = (v: number) => (v < 10 ? numero(v, 1) : String(Math.round(v)));

/** Palabras del acumulado (las de la escala): poco < 5 mm ≤ moderado < 20 ≤ mucho < 50 ≤ extremo. */
export const accWord = (v: number) => (v < 5 ? 'poco' : v < 20 ? 'moderado' : v < 50 ? 'mucho' : 'extremo');
