/**
 * Productos calculados por Nubento a partir de lo que mide el radar. Son **estimaciones**: en el mapa y en la
 * leyenda se dicen así, con la fórmula a la vista en la (i).
 *
 * Lluvia (mm/h): relación Z‑R, Z = a·R^b con Z en mm⁶/m³ (dBZ = 10·log10 Z), sobre el barrido más bajo (0,5°).
 *  - Convectiva (WSR-88D, NWS): a = 300, b = 1,4. La de uso por defecto en tormentas.
 *  - Marshall‑Palmer (1948): a = 200, b = 1,6. Lluvia estratiforme, pareja.
 *  - Tope de granizo: por encima de ~53 dBZ suele haber granizo, que devuelve mucho más eco que el agua que trae;
 *    el radar WSR-88D corta ahí la conversión para no inflar la lluvia. Se ofrece como opción (encendida).
 * Límites (van en la (i)): en banda C la lluvia fuerte atenúa la señal y lo que queda detrás de un núcleo se
 * subestima; lejos del radar el haz pasa alto; no hay corrección con pluviómetros.
 */
export type ZR = 'conv' | 'mp';

export const ZR_PARAMS: Record<ZR, { a: number; b: number; name: string; short: string }> = {
  conv: { a: 300, b: 1.4, name: 'Convectiva (WSR-88D): Z = 300·R^1,4', short: 'Convectiva' },
  mp: { a: 200, b: 1.6, name: 'Marshall‑Palmer: Z = 200·R^1,6', short: 'Marshall‑Palmer' },
};

/** dBZ desde el que se deja de sumar (posible granizo). */
export const HAIL_CAP_DBZ = 53;

/** Lo mínimo que se pinta (mm/h): menos que esto es llovizna imperceptible o ruido. */
export const RR_MIN = 0.1;
export const RR_MAX = 200;

/** Intensidad de lluvia estimada (mm/h) para una reflectividad (dBZ). */
export function rainRate(dbz: number, zr: ZR = 'conv', cap = true): number {
  const { a, b } = ZR_PARAMS[zr];
  const d = cap ? Math.min(dbz, HAIL_CAP_DBZ) : dbz;
  return Math.pow(Math.pow(10, d / 10) / a, 1 / b);
}

/** Posición (0–1) de un valor en la escala logarítmica de la leyenda de lluvia. */
export function logPos(v: number, lo = RR_MIN, hi = RR_MAX): number {
  return (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
}

/** Texto corto de una intensidad: "0,4", "12", "85". */
export function fmtRate(r: number): string {
  return r < 1 ? r.toLocaleString('es-AR', { maximumFractionDigits: 1 }) : String(Math.round(r));
}

/** Palabras de intensidad (umbrales de la OMM: 2,5, 10 y 50 mm/h). */
export function rateWord(r: number): string {
  return r < 2.5 ? 'débil' : r < 10 ? 'moderada' : r < 50 ? 'fuerte' : 'torrencial';
}
