/** Seguimiento diario del campo: lo que sale de /api/campo. Los días son del lugar (hora de Argentina). */
import type { Grilla } from './mapas-clima.ts';
/** Las casillas de los modelos (server/providers/modelos/region.ts), con el borde de cada una en vez del centro. */
export const GRILLA_CAMPO: Grilla = { oeste: -80.125, norte: -14.875, paso: 0.25, ni: 141, nj: 181 };
export interface PasoCampo { t: number; dt: number; te: number; hu: number; u: number; v: number; mm: number }
export interface ModeloCampo { nombre: string; run: string; pasos: PasoCampo[]; /** Peligro de incendio de cada día. */ fwi: [string, number][] }
export interface PuntoCampo {
  /** Día por día, de lo que calculó el ECMWF esa misma mañana. `mm`: las 24 h hasta la media tarde. */
  hist: { desde: string; tn: (number | null)[]; tx: (number | null)[]; mm: (number | null)[]; fwi: (number | null)[] } | null;
  modelos: ModeloCampo[];
  /** Lluvia medida en los últimos 90 días y lo normal (CPC, NOAA). */
  medida: { mm: number; pct: number } | null;
}
export interface Humo { lon: number; lat: number; n: number; /** Hacia dónde lo lleva el viento, cada 3 h. */ x: [number, number][] }
export interface MapasCampo {
  /** Peligro de incendio × 10 de cada día, el valor del medio entre los modelos. */
  fwi: { dia: string; de: number; b: string }[];
  /** Días seguidos sin 5 mm. */
  seco: { dia: string; b: string } | null;
  humo: Humo[];
}
/** Con menos de esto en un día, el suelo casi no lo nota (criterio de Nubento). */
export const LLUVIA_UTIL = 5;
