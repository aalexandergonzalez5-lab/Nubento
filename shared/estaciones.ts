/** Estaciones meteorológicas de superficie: tipos y reglas compartidos entre el servidor y la web. */

export type RedEstacion = 'SMN' | 'METAR' | 'DMH' | 'INUMET' | 'INA';
export type PaisEstacion = 'AR' | 'UY' | 'PY' | 'CL' | 'BR';

export interface EstacionMeteo {
  id: string;
  /** Quién la publica. Todas son de organismos oficiales. */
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
  /** Suma de las últimas 24 h (mm), si la fuente permite sumarla. */
  lluvia24?: number | null;
  /** Intensidad en este momento (mm/h). */
  lluviaAhora?: number | null;
  cielo: string | null;
  /** Octavos de cielo cubierto (0–8; 9: no se ve), si la fuente lo da en número. */
  nubes?: number;
  /** Temperatura medida menos la del modelo europeo a esa hora (°C). Solo a menos de 900 m: en la montaña no se compara. */
  mod?: number;
  /** Extremas y acumulados, si hay lecturas guardadas que alcancen. */
  r?: ResumenEst;
}

/** Temperatura de hoy, ráfaga más alta (hoy, 24 h, 7 días), lluvia sumada (hoy y últimas N horas) y cambio de temperatura (3 y 24 h) y de presión (3 h). */
export type ClaveResumen = 'tmax' | 'tmin' | 'rafHoy' | 'raf24' | 'raf7d' | 'mmHoy' | 'mm3' | 'mm6' | 'mm12' | 'mm24' | 'mm48' | 'mm72' | 'mm7d' | 'dt3' | 'dt24' | 'dp3';
/** [valor, hora (ms)]: cuándo se midió o, en la lluvia, hasta cuándo suma. */
export type ResumenEst = Partial<Record<ClaveResumen, [number, number]>>;

/** Días que se pueden pedir del historial. */
export const PERIODOS = [1, 7, 30, 365] as const;
export type Periodo = (typeof PERIODOS)[number];

/** Una lectura: hora (ms), °C, %, km/h, km/h, mm caídos desde la anterior, hPa. */
export type PuntoHist = [t: number, temp: number | null, hum: number | null, viento: number | null, rafaga: number | null, mm: number | null, presion: number | null];
/** Un día (hora argentina): máxima, mínima, viento y ráfaga más fuertes, lluvia. */
export interface DiaHist {
  d: string;
  max: number | null;
  min: number | null;
  viento: number | null;
  rafaga: number | null;
  mm: number | null;
}
/** [valor, hora en ms o día 'AAAA-MM-DD'] */
export type Extremo = [number, number | string] | null;
export interface HistorialEstacion {
  id: string;
  dias: Periodo;
  /** Hasta 7 días: las lecturas. Más largo: vacío, van los días. */
  puntos: PuntoHist[];
  porDia: DiaHist[];
  extremos: { max: Extremo; min: Extremo; viento: Extremo; rafaga: Extremo; mm: number | null };
  /** Primer dato del período (ms), o null si no hay nada. */
  desde: number | null;
  /** Primer día con viento, si empieza bastante después que el resto (el año del SMN trae solo temperaturas). */
  vientoDesde: string | null;
  /** Períodos que tiene sentido pedir para esta estación. */
  periodos: Periodo[];
  fuente: string;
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
}

/** Sur de Brasil: hasta un poco más arriba del norte de Paraguay (que llega a ~19,3° S). */
export const NORTE = -18.5;
/** Zona que se cubre (sin la Antártida). */
export const ZONA = { sur: -56, norte: NORTE, oeste: -76.5, este: -39 };
export const enZona = (lon: number, lat: number): boolean => lat >= ZONA.sur && lat <= ZONA.norte && lon >= ZONA.oeste && lon <= ZONA.este;

const HORA = 3600_000;
/** Desde VIEJA_MS no es un dato de «ahora»: en el mapa sale solo si la persona lo pide, apagada. Desde VENCE_MS, nunca (criterio de Nubento). */
export const VENCE_MS = 6 * HORA;
export const VIEJA_MS = 2 * HORA;
export const reciente = (e: Pick<EstacionMeteo, 't'>, now: number): boolean => now - Date.parse(e.t) <= VIEJA_MS;

const RUMBOS = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
export const rumbo = (g: number): string => RUMBOS[Math.round((((g % 360) + 360) % 360) / 45) % 8];

/** Humedad relativa a partir de temperatura y punto de rocío (Magnus, coeficientes de la OMM 17,62 y 243,12). */
export function humedadDe(t: number, td: number): number {
  const e = (x: number) => Math.exp((17.62 * x) / (243.12 + x));
  return Math.min(100, Math.round((100 * e(td)) / e(t)));
}
