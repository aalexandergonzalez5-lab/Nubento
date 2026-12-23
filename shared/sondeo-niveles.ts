/**
 * Qué tan alto es cada valor de un sondeo: 0 bajo … 3 muy alto. Los cortes son los de uso corriente en meteorología de
 * tormentas y los que Nubento ya usa con los modelos; las palabras y dónde cortar son criterio de Nubento.
 */
import { KT_MS, ORG_SHEAR_MS, SHIP_CINCO_CM, SHIP_FAVORABLE, SUPERCELL_SHEAR_MS } from './modelos.ts';

export type N = 0 | 1 | 2 | 3;
export interface Nivel4 {
  n: N;
  /** La palabra: el color nunca va solo. */
  w: string;
}
const COMUN = ['bajo', 'medio', 'alto', 'muy alto'];
const INESTABLE = ['estable', 'algo inestable', 'inestable', 'muy inestable'];
const kt = (n: number) => n * KT_MS;

/** `sg`: −1 si lo que cuenta es cuán negativo es (tapa, LI, helicidad del hemisferio sur). Cortante en m/s. */
const DEF = {
  cape: { c: [100, 1000, 2500], w: ['casi nada', 'algo', 'alta', 'muy alta'], sg: 1 },
  cin: { c: [25, 100, 200], w: ['casi sin tapa', 'algo de tapa', 'tapa fuerte', 'muy fuerte'], sg: -1 },
  li: { c: [0, 3, 6], w: INESTABLE, sg: -1 },
  sho: { c: [0, 3, 6], w: INESTABLE, sg: -1 },
  cort1: { c: [kt(10), kt(15), kt(25)], w: COMUN, sg: 1 },
  cort3: { c: [kt(15), kt(25), kt(35)], w: COMUN, sg: 1 },
  cort6: { c: [8, ORG_SHEAR_MS, SUPERCELL_SHEAR_MS], w: COMUN, sg: 1 },
  hel1: { c: [50, 100, 200], w: COMUN, sg: -1 },
  hel3: { c: [50, 150, 250], w: COMUN, sg: -1 },
  dcape: { c: [500, 800, 1200], w: COMUN, sg: 1 },
  agua: { c: [25, 38, 50], w: COMUN, sg: 1 },
  grad75: { c: [5.5, 6.5, 7.5], w: COMUN, sg: 1 },
  ship: { c: [SHIP_FAVORABLE / 2, SHIP_FAVORABLE, SHIP_CINCO_CM], w: COMUN, sg: 1 },
  k: { c: [20, 30, 36], w: COMUN, sg: 1 },
  tt: { c: [44, 50, 55], w: COMUN, sg: 1 },
} satisfies Record<string, { c: [number, number, number]; w: string[]; sg: 1 | -1 }>;
export type Medida = keyof typeof DEF;

export const cortesDe = (k: Medida): [number, number, number] => DEF[k].c as [number, number, number];
/** El valor como se compara con los cortes (la tapa, el LI y la helicidad cuentan al revés). */
export const aEscala = (k: Medida, v: number): number => v * DEF[k].sg;
export function nivelDe(k: Medida, v: number | null | undefined): Nivel4 | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const x = aEscala(k, v), [a, b, c] = DEF[k].c, n = x >= c ? 3 : x >= b ? 2 : x >= a ? 1 : 0;
  return { n, w: DEF[k].w[n]! };
}

/** Dónde cae en una barra de cuatro tramos iguales (0–100). */
export function lugarEnBarra(k: Medida, v: number): number {
  const [a, b, c] = DEF[k].c, x = aEscala(k, v), t = (lo: number, hi: number) => Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  // Abajo del primer corte y arriba del último, un tramo tan largo como el de al lado.
  const p = x >= c ? 75 + 25 * t(c, c + (c - b)) : x >= b ? 50 + 25 * t(b, c) : x >= a ? 25 + 25 * t(a, b) : 25 * t(a === 0 ? -b : 0, a);
  return Math.min(98, Math.max(2, p));
}

/** Lo que resalta en la tabla de niveles: aire casi saturado, aire seco y viento fuerte. */
export const HUM_ALTA = 85, HUM_BAJA = 30, VIENTO_FUERTE_KT = 50;
