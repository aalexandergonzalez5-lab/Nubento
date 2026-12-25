/** Seguimiento de incendios: lo que sale de /api/incendios. */
export type EstadoFuego = 'crece' | 'sigue' | 'baja' | 'nubes' | 'sin';
export interface Incendio {
  id: number;
  lon: number;
  lat: number;
  lugar: string;
  /** Primera y última vez que el satélite vio calor (ms). */
  ini: number;
  ult: number;
  /** Ya estaba en la primera imagen que miramos: empezó antes. */
  antes: boolean;
  estado: EstadoFuego;
  /** Potencia de la última hora y la más alta (MW). */
  mw: number;
  max: number;
  /** De punta a punta de lo que se vio con calor (km). */
  largo: number;
  /** Hacia dónde se corrió el calor en las últimas horas. */
  avanza: { rumbo: string; km: number } | null;
  /** Cada media hora, hasta 24 h: hora y potencia; null, tapado por nubes. */
  curva: [number, number | null][];
  /** Cada pedazo de suelo de unos 2 a 4 km: lugar, primera y última vez con calor. */
  px: [number, number, number, number][];
  /** Hacia dónde llevaría el viento el humo, cada 3 h hasta 12. */
  humo: [number, number][] | null;
}
export interface IncendiosResponse { hora: number; x: Incendio[]; /** Cuántos más chicos hay. */ otros: number }
