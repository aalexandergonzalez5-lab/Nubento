/** Tormentas vistas por satélite (server/providers/goes/tormentas.ts). Tipos compartidos entre servidor y web. */

import type { Peligros } from './peligros.ts';
import type { TipoTormenta } from './tipo-tormenta.ts';

/** Señales de tormenta severa con método publicado: tope que sobresale, U/V fría, salto de rayos. */
export type SatSignal = 'ot' | 'uv' | 'salto';

export interface SatStorm {
  /** Id de seguimiento: la misma tormenta conserva el id entre imágenes. */
  id: number;
  /** Punto más frío del tope. */
  lon: number;
  lat: number;
  /** Centro de la nube fría. */
  cx: number;
  cy: number;
  /** Área de la nube a −38 °C o menos (km²). */
  areaKm2: number;
  /** Tope más frío (°C). */
  minC: number;
  /** Rayos en los últimos 10 min y por minuto. */
  flashes10: number;
  perMin: number;
  /** Rayos por minuto en tramos de 2 min (20 min, del más viejo al más nuevo); null si falta parte de los datos. */
  rates: number[] | null;
  jump: { at: string; rate: number } | null;
  /** Se pudo evaluar el salto de rayos (hay 20 min de rayos sin huecos). */
  jumpOk: boolean;
  /** `hace`: ahora no se ve ninguno, el último fue hace tantos minutos. `veces`: en cuántas de las últimas imágenes tuvo. */
  ot: { n: number; minC: number; maxDiffK: number; hace?: number; veces?: number } | null;
  uv: { diffK: number; km: number } | null;
  mega: { n: number; maxKm: number } | null;
  /** Cambio del tope más frío desde la imagen anterior (°C; negativo = se enfría). `merged`: se unió o partió. */
  cool: { dC: number; minutes: number; merged?: boolean } | null;
  /** Para dónde va: sus rayos, el viento de los modelos y las tormentas vecinas (server/rumbo.ts). */
  motion: { kmh: number; heading: number } | null;
  /** El movimiento es el de otro núcleo del sistema: del suyo no hay datos. */
  prestado?: boolean;
  /** Lo que midieron sus propios rayos, sin juntarlo con el viento ni con las vecinas: para ver si se aparta de ellos. */
  medido?: { kmh: number; heading: number };
  /** Cómo se mueve, en el medio, el resto de los núcleos del sistema (si hay tres o más con movimiento propio). */
  resto?: { kmh: number; heading: number };
  /** Minutos desde que se la ve (como mucho las últimas 2 h de imágenes). */
  ageMin: number;
  /** Inestabilidad en el cielo despejado más cercano (a `km` del borde de la nube). */
  cape: { cape: number; li: number; km: number } | null;
  place: string | null;
  /** Contorno aproximado de la nube fría. */
  hull: [number, number][];
  signals: SatSignal[];
  /** Del tamaño de un complejo convectivo (Maddox 1980): es un sistema de muchas tormentas, no una sola. */
  big: boolean;
  /** Topes que sobresalen de esta tormenta: [lon, lat, °C más fríos que el yunque]. */
  topes?: [number, number, number][];
  /** Lo más fuerte de esta tormenta, como polígonos cerrados. Ausente en lo guardado antes de que existiera. */
  zonas?: [number, number][][];
  /** Los núcleos de una nube con varios, cada uno con lo suyo (server/providers/goes/partes.ts). El mapa muestra estos en vez de la nube entera. */
  partes?: SatStorm[];
  /** Si es un núcleo: la nube a la que pertenece y el radio de la zona con rayos (km). */
  de?: number;
  r?: number;
  /** Qué puede traer (shared/peligros.ts). */
  pel?: Peligros | null;
  /** Qué tipo de tormenta es lo más probable. Ausente en lo guardado antes de que existiera. */
  tipo?: TipoTormenta;
}

/** Cada núcleo por separado; la nube entera si es una sola tormenta (o si se guardó antes de que hubiera núcleos). */
export const porNucleo = (xs: SatStorm[]): SatStorm[] => xs.flatMap((s) => (s.partes?.length ? s.partes : [s]));

export interface SatStormsResponse {
  generatedAt: string;
  frame: string | null;
  /** Hora del barrido sobre Argentina (ISO). */
  time: string | null;
  flashesFrom: string | null;
  storms: SatStorm[];
  reason: string | null;
}
