/**
 * Lluvia estimada por satélite: curva «temperatura del tope (canal 13) → mm/h» calibrada en el momento con los
 * radares, por emparejamiento de distribuciones (probability matching; la idea de Calheiros y Zawadzki, 1987, para
 * calibrar Z‑R, aplicada al infrarrojo): donde miran los radares se ordenan las nubes de la más fría a la más cálida
 * y la lluvia de mayor a menor, y se emparejan. Así la parte de la zona que llueve y lo fuerte que llueve salen de lo
 * que miden los radares hoy, no de coeficientes fijos.
 *
 * Funciones puras (sin red), para poder probarlas.
 */

/** Escalones de lluvia del histograma (mm/h, escala logarítmica de 0,1 a 300). Debajo de 0,1: «no llueve». */
export const RB_N = 120;
const RB_LO = Math.log(0.1), RB_HI = Math.log(300);
export const rbOf = (r: number): number => (r < 0.1 ? -1 : Math.min(RB_N - 1, Math.floor(((Math.log(r) - RB_LO) / (RB_HI - RB_LO)) * RB_N)));
/** Valor central de un escalón. */
export const rbMid = (b: number): number => Math.exp(RB_LO + ((b + 0.5) / RB_N) * (RB_HI - RB_LO));

/** Histogramas de una comparación: temperaturas (código de satCode, 1–255) y lluvias, en las mismas celdas. */
export interface RainHist {
  t: Float64Array; // 256
  r: Float64Array; // RB_N
  dry: number;
}

export const emptyHist = (): RainHist => ({ t: new Float64Array(256), r: new Float64Array(RB_N), dry: 0 });

/** Suma a `h` las celdas donde hay radar (rain no NaN) y satélite (ir > 0). */
export function addPairs(h: RainHist, ir: Uint8Array, rain: Float32Array): number {
  let n = 0;
  for (let k = 0; k < ir.length; k++) {
    const r = rain[k];
    if (Number.isNaN(r) || !ir[k]) continue;
    h.t[ir[k]]++;
    const b = rbOf(r);
    if (b < 0) h.dry++;
    else h.r[b]++;
    n++;
  }
  return n;
}

export function mergeHists(hs: RainHist[]): RainHist {
  const o = emptyHist();
  for (const h of hs) {
    for (let i = 0; i < 256; i++) o.t[i] += h.t[i];
    for (let i = 0; i < RB_N; i++) o.r[i] += h.r[i];
    o.dry += h.dry;
  }
  return o;
}

/** Celdas con lluvia de al menos `mm` mm/h. */
export function wetCells(h: RainHist, mm = 1): number {
  let n = 0;
  for (let b = 0; b < RB_N; b++) if (rbMid(b) >= mm) n += h.r[b];
  return n;
}

/**
 * Curva código de temperatura → mm/h. Las celdas más frías reciben las lluvias más fuertes, en orden. Cada código
 * se queda con el promedio de lo que le tocó. Más frío que lo que se vio sobre los radares: el valor del más frío
 * visto (no se extrapola). Entre códigos sin datos: se interpola. Más cálido: 0.
 */
export function pmmCurve(h: RainHist): Float32Array {
  const curve = new Float32Array(256).fill(NaN);
  let b = RB_N - 1;
  let left = h.r[b];
  for (let c = 1; c < 256; c++) {
    const n = h.t[c];
    if (!n) continue;
    let need = n, sum = 0;
    while (need > 0) {
      while (b >= 0 && left <= 0) left = --b >= 0 ? h.r[b] : 0;
      if (b < 0) break; // lo que queda es seco
      const take = Math.min(need, left);
      sum += take * rbMid(b);
      need -= take;
      left -= take;
    }
    curve[c] = sum / n;
  }
  // Huecos: frío sin datos → el más frío visto; entre datos → interpolado; cálido sin datos → 0.
  let first = -1, last = -1;
  for (let c = 1; c < 256; c++) if (!Number.isNaN(curve[c])) (first < 0 && (first = c), (last = c));
  if (first < 0) return curve.fill(0);
  for (let c = 0; c < first; c++) curve[c] = curve[first];
  for (let c = last + 1; c < 256; c++) curve[c] = 0;
  for (let c = first + 1; c < last; c++) {
    if (!Number.isNaN(curve[c])) continue;
    let d = c + 1;
    while (Number.isNaN(curve[d])) d++;
    const a = c - 1;
    curve[c] = curve[a] + ((curve[d] - curve[a]) * (c - a)) / (d - a);
  }
  curve[0] = 0;
  return curve;
}

/** Estado de la calibración que ve el navegador. */
export interface SatRainInfo {
  ok: boolean;
  /** Por qué no hay estimación (sin lluvia sobre los radares, sin datos…). */
  reason: string | null;
  /** Hora de la última comparación con los radares (ISO). */
  calibratedAt: string | null;
  /** Radares que entraron en la última comparación. */
  radars: string[];
  /** Celdas (~2,5 km) con lluvia ≥ 1 mm/h usadas para calibrar. */
  wetCells: number;
  /** Lo mínimo que se pinta (mm/h). */
  minMm: number;
  /** Temperatura (°C) desde la que la curva da al menos `minMm`, para la ayuda. */
  onsetC: number | null;
  /** Algunos puntos de la curva [°C, mm/h], para mostrar en la ayuda. */
  points: [number, number][];
  /** Versión de la curva (va en la dirección de las teselas). Solo en la respuesta de la API. */
  v?: number;
  /** Corrida del GFS usada para el tipo (lluvia, nieve…). Solo en la respuesta de la API. */
  gfs?: { run: string; valid: string } | null;
}
