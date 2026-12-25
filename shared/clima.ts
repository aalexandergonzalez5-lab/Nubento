/** Lo que mueve el clima de lejos: El Niño, la oscilación antártica (AAO) y la de Madden-Julian (MJO). Lo que va del servidor a la web. */
import type { Enso } from './nino.ts';

/** Chances (%) de un trimestre, de la NOAA. `t`: «dic-ene-feb». */
export interface Chance { t: string; nina: number; neutral: number; nino: number }
/** `pos` y `neg`: cuántas de `n` versiones dan más de medio punto para arriba o para abajo. */
export interface DiaAao { dia: string; medio: number; min: number; max: number; pos: number; neg: number; n: number }
export interface Antartica {
  /** Promedio de cada mes, los últimos dos años: [«2026-11», valor]. */
  meses: [string, number][];
  /** Cada día de los últimos cuatro meses, y lo que viene según las 31 versiones del modelo de la NOAA. Vacíos si no se pudo. */
  dias: [string, number][];
  prono: DiaAao[];
  /** De cada 100 días desde 1979, cuántos fueron más bajos que el último. */
  puesto: number | null;
}
/** Dónde anda la MJO: los dos números del índice (RMM1 y RMM2). */
export interface PuntoMjo { dia: string; x: number; y: number }
export interface Madden { hoy: PuntoMjo; fin: PuntoMjo | null; antes: PuntoMjo[] }
/** Lo que acompaña a El Niño, por mes («2026-11») en los últimos dos años: calor bajo el agua (°C, 0 a 300 m, 180° a 100° O) y la presión entre Tahití y Darwin (IOS). */
export interface Pacifico { calor: [string, number][]; ios: [string, number][] }
export interface ClimaResponse { enso: Enso | null; pacifico: Pacifico | null; chances: { mes: string; x: Chance[] } | null; aao: Antartica | null; mjo: Madden | null }

export const fuerzaMjo = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);
/** De 0 a 8: el entero de abajo más 1 es la fase (de 1 a 8), como en Wheeler y Hendon, 2004. */
export const giroMjo = (p: { x: number; y: number }) => (((Math.atan2(p.y, p.x) * 180) / Math.PI + 180) / 45) % 8;
export const faseMjo = (p: { x: number; y: number }) => Math.floor(giroMjo(p)) + 1;
