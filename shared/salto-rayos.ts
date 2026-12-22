/**
 * Salto de rayos (lightning jump, Schultz y otros 2009, algoritmo «2σ»):
 *  - Se cuentan los rayos de la tormenta cada 2 min → ritmo FR (rayos/min).
 *  - DFRDT = cuánto cambió el ritmo de un tramo al siguiente (rayos/min²).
 *  - Hay salto si el último DFRDT supera 2 veces el desvío estándar (σ) de los 5 anteriores (los 10 min previos) y
 *    el ritmo es de al menos JUMP_MIN_RATE.
 *  - Un salto suele adelantarse 10–30 min al granizo, viento fuerte o tornado en superficie: es un aviso de que la
 *    tormenta se está intensificando, no una garantía.
 * Los rayos son del satélite GOES-19 (GLM), que ve algo menos que las redes en tierra: por eso el ritmo mínimo es
 * menor que el de Schultz (10/min con redes LMA).
 */
export const BIN_MIN = 2;
/** Tramos de 2 min que se miran (20 min): 5 de historia + el actual, y unos tramos más para ver saltos recientes. */
export const BINS = 10;
/** Ritmo mínimo (rayos/min) para que un aumento cuente como salto. */
export const JUMP_MIN_RATE = 5;
const MIN = 60_000;

export interface Jump {
  /** Fin del tramo de 2 min en que saltó (ms). */
  at: number;
  /** Ritmo en ese tramo y aumento (rayos/min y rayos/min²). */
  rate: number;
  dfrdt: number;
  sigma: number;
}

/** El salto más reciente (2σ) en una serie de ritmos de tramos de 2 min. null: no hubo (o falta historia). */
export function lightningJump(rates: number[], end: number): Jump | null {
  const d = rates.slice(1).map((r, i) => (r - rates[i]) / BIN_MIN);
  // d[k] es el cambio que termina en el tramo k+1. Para evaluarlo hacen falta los 5 cambios anteriores.
  for (let k = d.length - 1; k >= 5; k--) {
    const hist = d.slice(k - 5, k);
    const mean = hist.reduce((a, b) => a + b, 0) / hist.length;
    const sigma = Math.sqrt(hist.reduce((a, b) => a + (b - mean) ** 2, 0) / hist.length);
    const rate = rates[k + 1];
    if (rate >= JUMP_MIN_RATE && d[k] > 0 && d[k] > 2 * sigma) return { at: end - (rates.length - 1 - (k + 1)) * BIN_MIN * MIN, rate, dfrdt: d[k], sigma };
  }
  return null;
}
