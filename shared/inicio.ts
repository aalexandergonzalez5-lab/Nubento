/** Lo que muestra la pantalla de inicio de un lugar (GET /api/inicio): tipos compartidos servidor ↔ web. */
import type { Chance, Grado } from './modelos.ts';
import type { EstacionMeteo } from './estaciones.ts';
import type { Clase, Peligros } from './peligros.ts';
import type { NearLightning } from './rayos.ts';

/** Hasta dónde llega el círculo «A tu alrededor». */
export const ALREDEDOR_KM = 150;

export interface EstacionCerca extends EstacionMeteo {
  km: number;
  /** Rumbo desde el lugar hacia la estación (grados). */
  hacia: number;
}

export interface TormentaCerca {
  id: number;
  /** Distancia al borde de la nube fría (0: la tenés encima) y rumbo hacia su punto más frío. */
  km: number;
  hacia: number;
  lon: number;
  lat: number;
  hull: [number, number][];
  mov: { kmh: number; heading: number } | null;
  /** Minutos que tardaría en llegar si sigue igual; null: no viene hacia acá o no se sabe. */
  eta: number | null;
  /** De tormenta común a severa. */
  clase: Clase;
  /** Un complejo grande de muchas tormentas, no una sola. */
  grande: boolean;
  rayosMin: number;
  topeC: number;
  /** Qué puede traer, ya escrito (solo las que están encima o vienen). */
  riesgos: string | null;
}

/** Lo que traen las tormentas de ahora que ya están o llegan al lugar en las próximas 2 h si siguen igual. */
export interface Vivo {
  /** Cada peligro en los seis niveles del mapa. Ausente en lo guardado antes. */
  r?: Record<'granizo' | 'rafagas' | 'supercelda' | 'lluvia', Grado>;
  /** La más fuerte de ellas. */
  id: number;
  clase: Clase;
  /** Minutos que tarda (0: ya está), km hasta su zona activa y rumbo hacia ella. */
  eta: number;
  km: number;
  hacia: number;
  rayosMin: number;
  salto: boolean;
  /** Lo que midieron las estaciones por donde pasa. */
  abajo?: string[];
  granizo: Peligros['granizo'];
  rafagas: Peligros['rafagas'];
  supercelda: Peligros['supercelda'];
  /** Lluvia intensa. */
  lluvia?: Chance;
}

/** Una de las tormentas que más podrían traer ahora en toda la región. */
export interface TormentaSevera {
  id: number;
  lon: number;
  lat: number;
  /** Departamento y provincia, o la estación oficial más cercana si es fuera de Argentina. */
  lugar: string;
  /** Distancia y rumbo desde el lugar elegido hasta su punto más frío. */
  km: number;
  hacia: number;
  granizo: Peligros['granizo'];
  rafagas: Peligros['rafagas'];
  supercelda: Peligros['supercelda'];
  altura: number | null;
  rayosMin: number;
}
/** El último globo cercano: lo medido, para comparar con los modelos. */
export interface SondeoCerca {
  nombre: string;
  km: number;
  t: string;
  cape: number | null;
}

/** Lo que da un modelo para este momento en el lugar: completa lo que la estación no informa. Es una estimación, no una medición. */
export interface SuperficieModelo {
  nombre: string;
  run: string;
  temp: number;
  hum: number;
  /** Al nivel del mar (hPa). */
  presion: number;
  viento: number;
  dir: number;
  /** La más fuerte y la lluvia (mm) del paso en curso, de `horas` horas. */
  rafaga: number;
  mm: number;
  horas: number;
  /** % de cielo cubierto. */
  nubes: number;
}

export interface InicioResponse {
  generado: string;
  /** Se le pueden hacer preguntas libres a Nubi. */
  ia: boolean;
  estacion: EstacionCerca | null;
  modelo?: SuperficieModelo | null;
  /** Otras oficiales alrededor, repartidas para que no se amontonen en el dibujo. */
  vecinas: EstacionCerca[];
  /** Las que siguen en distancia a la principal, sin repartir. */
  cercanas?: EstacionCerca[];
  /** null: todavía no hay imagen del satélite. */
  tormentas: { hora: string; lista: TormentaCerca[] } | null;
  rayos: NearLightning | null;
  vivo?: Vivo | null;
  /** Las de probabilidad media o alta de algo severo en la región, de más a menos. null: sin imagen reciente. */
  severas?: { hora: string; n: number; lista: TormentaSevera[] } | null;
  sondeo?: SondeoCerca | null;
  /** Rayos de la última media hora a ALREDEDOR_KM o menos: [lon, lat, minutos atrás]. Como mucho uno por cuadrito. */
  puntos: [number, number, number][];
  /** Cuántos rayos son en total (los puntos van raleados). */
  rayosN: number;
  /** Para los botones: cuántas cosas hay en todo el mapa ahora. */
  total: { tormentas: number | null; rayos: number | null; estaciones: number; riosAltos: number };
}
