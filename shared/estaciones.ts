/** Estaciones meteorológicas de superficie: tipos y reglas compartidos entre el servidor y la web. */

export type RedEstacion = 'SMN' | 'METAR' | 'DMH' | 'INUMET' | 'WU';
export type PaisEstacion = 'AR' | 'UY' | 'PY' | 'CL' | 'BR';

export interface EstacionMeteo {
  id: string;
  /** Quién la publica. WU: estación particular que comparte sus datos en Weather Underground (no es oficial). */
  red: RedEstacion;
  /** Red u organismo dueño si no es el que la publica (Itaipú, INIA, INMET…). */
  de?: string;
  pais: PaisEstacion | null;
  nombre: string;
  lon: number;
  lat: number;
  alt: number | null;
  /** Hora de la medición (ISO). */
  t: string;
  /** °C */
  temp: number | null;
  rocio: number | null;
  /** Sensación térmica publicada por la fuente (°C). */
  st: number | null;
  /** % */
  hum: number | null;
  /** true: la fuente no publica la humedad; sale de la temperatura y el punto de rocío. */
  humCalc?: boolean;
  /** km/h; dir: de dónde viene (grados), null si es variable o no se sabe. */
  viento: number | null;
  dir: number | null;
  rafaga: number | null;
  /** hPa. `est`: a la altura de la estación; `mar`: llevada al nivel del mar; null: no se sabe cuál de las dos. */
  presion: number | null;
  presionEn: 'mar' | 'est' | null;
  /** mm, con el período que declara la fuente. */
  lluvia: { mm: number; que: 'hora' | 'dia' | 'dato' } | null;
  /** Intensidad en este momento (mm/h). */
  lluviaAhora?: number | null;
  cielo: string | null;
}

export interface FuenteEstaciones {
  id: string;
  label: string;
  url: string;
  ok: boolean;
  lastSuccess: string | null;
  error: string | null;
  items: number;
}

export interface EstacionesResponse {
  generado: string;
  estaciones: EstacionMeteo[];
  fuentes: FuenteEstaciones[];
  /** El servidor tiene clave de Weather Underground: se pueden pedir las particulares cerca de un punto. */
  wu: boolean;
}

export interface CercaResponse {
  estaciones: EstacionMeteo[];
  /** true: se llegó al cupo de consultas; va lo último que se tenía. */
  cupo: boolean;
}

/** Sur de Brasil: hasta un poco más arriba del norte de Paraguay (que llega a ~19,3° S). */
export const NORTE = -18.5;
/** Zona que se cubre (sin la Antártida). */
export const ZONA = { sur: -56, norte: NORTE, oeste: -76.5, este: -39 };
export const enZona = (lon: number, lat: number): boolean => lat >= ZONA.sur && lat <= ZONA.norte && lon >= ZONA.oeste && lon <= ZONA.este;

const HORA = 3600_000;
/** Más vieja que esto no se muestra; desde VIEJA_MS se dibuja apagada (criterio de Nubento). */
export const VENCE_MS = 6 * HORA;
export const VIEJA_MS = 2 * HORA;

const RUMBOS = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
export const rumbo = (g: number): string => RUMBOS[Math.round((((g % 360) + 360) % 360) / 45) % 8];

/** Humedad relativa a partir de temperatura y punto de rocío (Magnus, coeficientes de la OMM 17,62 y 243,12). */
export function humedadDe(t: number, td: number): number {
  const e = (x: number) => Math.exp((17.62 * x) / (243.12 + x));
  return Math.min(100, Math.round((100 * e(td)) / e(t)));
}
