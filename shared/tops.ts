/** Rankings de las estaciones: tipos compartidos entre el servidor y la web. */
import type { PaisEstacion, RedEstacion } from './estaciones.ts';

export const PERIODOS_TOP = ['ahora', '24h', 'ayer', '7d', '30d', 'anio'] as const;
export type PeriodoTop = (typeof PERIODOS_TOP)[number];
/** `AQ`: bases antárticas. Van aparte: si no, ganarían siempre el frío. */
export type ZonaTop = PaisEstacion | 'AQ';
/** En `ahora`, max y min son la temperatura del momento. amp: diferencia entre máxima y mínima de un mismo día. */
export type DatoTop = 'max' | 'min' | 'amp' | 'mm' | 'raf' | 'viento' | 'sens' | 'rocio' | 'seco' | 'dt24';
/** [valor, hora en ms o día 'AAAA-MM-DD', 1 si faltan lecturas: fue eso o más] */
export type ValorTop = [number, number | string, 1?];

export interface FilaTop {
  id: string;
  nombre: string;
  red: RedEstacion;
  zona: ZonaTop | null;
  prov: string | null;
  lon: number;
  lat: number;
  v: Partial<Record<DatoTop, ValorTop>>;
}
/** Lo más alto (o frío) de un día en una zona; `todas`: la región sin la Antártida. */
export interface DiaTop {
  d: string;
  zonas: Partial<Record<ZonaTop | 'todas', Partial<Record<'max' | 'min' | 'mm' | 'raf', { id: string; nombre: string; v: number }>>>>;
}
/** Ese día fue la más alta o la más baja desde `desde` (null: en todo el último año). */
export interface MarcaTop {
  id: string;
  nombre: string;
  prov: string | null;
  que: 'max' | 'min';
  v: number;
  desde: string | null;
  dias: number;
}
export interface TopsResponse {
  p: PeriodoTop;
  generado: number;
  filas: FilaTop[];
  dias?: DiaTop[];
  marcas?: MarcaTop[];
  /** Día al que corresponden las marcas (el último que publicó el SMN). */
  marcasDe?: string;
}
