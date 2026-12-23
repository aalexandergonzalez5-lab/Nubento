/** Colores y palabras de la energía de un sondeo. Los cortes son los que Nubento ya usa con los modelos. */

export const COLORES = { nada: '#64a5dc', algo: '#eab308', moderada: '#f97316', mucha: '#dc2626' } as const;
export const capeColorSondeo = (c: number | null) => (c === null ? '#94a3b8' : c < 100 ? COLORES.nada : c < 1000 ? COLORES.algo : c < 2500 ? COLORES.moderada : COLORES.mucha);
export const capeTexto = (c: number) => (c < 100 ? 'casi nada' : c < 1000 ? 'baja' : c < 2500 ? 'moderada' : c < 4000 ? 'fuerte' : 'extrema');
/** Color de cada nivel (sondeo-niveles.ts), siempre con su palabra al lado. */
export const COLOR_NIVEL = [COLORES.nada, COLORES.algo, COLORES.moderada, COLORES.mucha] as const;
