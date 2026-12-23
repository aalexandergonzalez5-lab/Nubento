/** Altura de los ríos: tipos y reglas compartidos entre el servidor y la web. */

/**
 * 0 normal · 1 atención (solo Brasil la publica) · 2 alerta · 3 evacuación (en Brasil, inundación).
 * null: la estación no tiene niveles de referencia publicados, así que no se puede decir si está alta.
 */
export type EstadoRio = 0 | 1 | 2 | 3 | null;

export interface PronosticoRio {
  /** Altura central más alta prevista de acá en adelante (m) y cuándo. */
  max: number;
  t: string;
  /** Cuándo se hizo. */
  emitido: string;
  /** Primer momento en que la altura prevista llega al nivel de alerta (si hoy está por debajo). */
  alerta: string | null;
}

export interface EstacionRio {
  id: string;
  /** INA (Argentina), DMH (Paraguay), SGB (Brasil). */
  fuente: 'INA' | 'DMH' | 'SGB';
  pais: 'AR' | 'PY' | 'BR' | 'UY';
  nombre: string;
  rio: string;
  lon: number | null;
  lat: number | null;
  /** Altura en metros sobre el cero de esa escala. No se compara entre puertos. null: solo se conoce el estado. */
  h: number | null;
  /** Hora de la medición (ISO). */
  t: string | null;
  /** true: es una lectura por día, sin hora exacta. */
  dia: boolean;
  /** Cambio respecto de 24 h antes (m). */
  d24: number | null;
  /** Cambio en las últimas 3 h (m), en las automáticas. */
  d3?: number;
  /** Altura cada 3 h en las últimas 24 (la última es la de ahora), para la curva chiquita de la lista. */
  mini?: (number | null)[];
  /** Lo más que midió un pluviómetro a menos de 50 km en 72 h (mm). */
  mm72?: number;
  alerta: number | null;
  evac: number | null;
  estado: EstadoRio;
  /** Máximo del registro que publica la DMH (m, fecha). */
  max?: { h: number; fecha: string };
  pr?: PronosticoRio;
}

/** Días que se pueden pedir de la curva (Brasil publica solo la suya). */
export const DIAS_CURVA = [10, 30, 90] as const;
export type DiasCurva = (typeof DIAS_CURVA)[number];

export interface FuenteRios {
  id: string;
  label: string;
  url: string;
  ok: boolean;
  lastSuccess: string | null;
  error: string | null;
  items: number;
}

export interface RiosResponse {
  generado: string;
  estaciones: EstacionRio[];
  fuentes: FuenteRios[];
}

export interface CurvaRio {
  id: string;
  /** [ms, m] */
  medido: [number, number][];
  /** [ms, central, mínimo, máximo] */
  previsto: [number, number, number, number][];
  /** Niveles de referencia: los de la estación o, en Brasil, los del boletín. */
  niveles: { nombre: string; h: number; estado: 1 | 2 | 3 }[];
  /** Altura y hora actuales cuando la lista solo trae el estado (Brasil). */
  h: number | null;
  t: string | null;
}

export function estadoDe(h: number | null, alerta: number | null, evac: number | null): EstadoRio {
  if (alerta === null && evac === null) return null;
  if (h === null) return null;
  if (evac !== null && h >= evac) return 3;
  if (alerta !== null && h >= alerta) return 2;
  return 0;
}

export const estadoTexto = (e: Pick<EstacionRio, 'estado' | 'pais'>): string =>
  e.estado === null ? 'Sin nivel de referencia' : e.estado === 3 ? (e.pais === 'BR' ? 'Inundación' : 'Evacuación') : e.estado === 2 ? 'Alerta' : e.estado === 1 ? 'Atención' : 'Normal';

/** Río de la Plata y su costa: donde la crecida la trae el viento del sudeste (sudestada) y no el agua de río arriba. */
export const esRioDeLaPlata = (e: Pick<EstacionRio, 'rio' | 'id'>): boolean => e.rio === 'Río de la Plata' || e.id === 'ina-52' || e.id === 'ina-49';

/** ¿La medición es de las últimas 48 h? Más vieja no se usa para decir "está en alerta". */
export const esActual = (e: Pick<EstacionRio, 't'>, now: number): boolean => e.t === null || now - Date.parse(e.t) < 48 * 3600_000;

/** Para el mapa y los rankings: medida hace 12 h o menos, o la lectura diaria de hoy o de ayer. Sin hora (Brasil): es el estado vigente. Criterio de Nubento. */
export const alDia = (e: Pick<EstacionRio, 't' | 'dia'>, now: number): boolean => e.t === null || now - Date.parse(e.t) <= (e.dia ? 36 : 12) * 3600_000;

export const metros = (h: number): string => `${h.toFixed(2).replace('.', ',')} m`;
/** 0.24 → "subió 24 cm". */
export const cambioTexto = (d: number): string => (Math.abs(d) < 0.01 ? 'sin cambios' : `${d > 0 ? 'subió' : 'bajó'} ${Math.abs(d) >= 1 ? metros(Math.abs(d)) : `${Math.round(Math.abs(d) * 100)} cm`}`);
/** "Paraná" → "río Paraná"; "Riacho Barranqueras" y "Cuenca del Uruguay" quedan como están. */
export const rioTexto = (rio: string): string => (/^(R[ií]o|Cuenca|Arroyo|Riacho|Delta|Canal|Laguna|Lago|Embalse|Sistema|Dique|Compuerta|Afluente)\b/i.test(rio) ? rio : `río ${rio}`);
