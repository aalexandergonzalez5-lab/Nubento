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

/**
 * Señal de granizo: HDR (Hail Differential Reflectivity, Aydin, Seliga y Balaji 1986), con Z y ZDR del mismo
 * barrido. La lluvia, por más fuerte que sea, tiene gotas achatadas (ZDR alto) y su Z no pasa de cierto valor
 * para cada ZDR; el granizo da Z muy alto con ZDR cerca de 0. HDR = Z − f(ZDR):
 *   f = 27 si ZDR ≤ 0 · 19·ZDR + 27 si 0 < ZDR ≤ 1,74 · 60 si ZDR > 1,74
 * HDR > 0: el eco ya no se explica con lluvia. Cuanto más alto, más clara la señal (no más probabilidad ni más
 * tamaño: eso sería POH y MESH, que necesitan el volumen del radar, y acá solo hay el barrido más bajo).
 * Límites (van en la (i)): umbrales de banda S (los radares RMA son banda C), un error de calibración de ZDR de
 * 0,5 dB corre la señal unos 10 dB, y es solo el barrido más bajo (no hay volumen para ver en altura).
 */
export function hdr(dbz: number, zdr: number): number {
  const f = zdr <= 0 ? 27 : zdr <= 1.74 ? 19 * zdr + 27 : 60;
  return dbz - f;
}

/** Escala en que se guarda y se pinta el HDR (dB): por debajo de 0, sin señal (transparente). */
/** Con la opción "solo eco fuerte": por debajo de esto no se marca granizo (dBZ). */
export const HAIL_MIN_DBZ = 45;

export const HDR_RANGE: [number, number] = [0, 40];
export const HDR_STEPS = 256;

/**
 * Granizo con contexto: los escalones guardados son dos escalas pegadas. 0…255: la reflectividad (gris, de fondo),
 * de CTX_DBZ[0] a CTX_DBZ[1]; 256…511: la señal de granizo (HDR). Así el «máximo» del mosaico y del alejar
 * prefiere siempre la señal de granizo sobre el gris.
 */
export const CTX_DBZ: [number, number] = [15, 65];

export function hailWord(h: number): string {
  return h < 10 ? 'señal débil de granizo' : h < 21 ? 'señal moderada de granizo' : 'señal fuerte de granizo';
}
