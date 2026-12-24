/** Lo que muestra la pantalla de inicio de un lugar (GET /api/inicio): tipos compartidos servidor ↔ web. */
import type { NubeId } from './nubes.ts';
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
  /** Falso: podría llegar, pero no es seguro. Ausente: no se pudo medir. */
  firme?: boolean;
  /** Se está debilitando. */
  baja?: boolean;
  /** De tormenta común a severa. */
  clase: Clase;
  /** Un complejo grande de muchas tormentas, no una sola. */
  grande: boolean;
  rayosMin: number;
  topeC: number;
  /** Qué puede traer, ya escrito (solo las que están encima o vienen). */
  riesgos: string | null;
}

/**
 * Entre qué horas llegaría: 15 minutos si falta media hora o menos, y 20 si falta más. Corta a propósito, para que sirva; por eso va con
 * «más o menos» (cuánto acierta: docs/seguimiento.md). `desde`: la hora de los datos; de a 5 minutos.
 */
export function ratoDe(desde: number, eta: number): [number, number] {
  const M = 60_000, medio = eta < 15 ? eta + 8 : eta > 45 ? eta - 4 : eta, ancho = eta <= 30 ? 15 : 20;
  const a = Math.round((desde + Math.max(0, medio - ancho / 2) * M) / (5 * M)) * 5 * M;
  return [a, a + ancho * M];
}
/** «entre las 17:20 y las 17:40, más o menos». Si falta más de una hora no se da la hora: erra demasiado. */
export function llegadaTxt(desde: number, eta: number, hora: (ms: number) => string): string {
  if (eta > 60) return 'en más de una hora';
  if (eta <= 10) return 'en los próximos 20 minutos';
  const [a, b] = ratoDe(desde, eta);
  return `entre las ${hora(a)} y las ${hora(b)}, más o menos`;
}

/** Lo que traen las tormentas de ahora que ya están o llegan al lugar en la próxima hora y media si siguen igual. */
export interface Vivo {
  /** Cada peligro en los seis niveles del mapa. Ausente en lo guardado antes. */
  r?: Record<'granizo' | 'rafagas' | 'supercelda' | 'lluvia', Grado>;
  /** La más fuerte de ellas. */
  id: number;
  clase: Clase;
  /** Minutos que tarda (0: ya está), km hasta su zona activa y rumbo hacia ella. */
  eta: number;
  /** Falso: podría llegar, pero no es seguro. */
  firme?: boolean;
  /** Se está debilitando. */
  baja?: boolean;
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

/** Las nubes hacia un lado, a cierta distancia: la más común ahí. */
export interface ParteCielo {
  az: number;
  km: number;
  tipo: NubeId;
  /** Parte cubierta (0 a 1) y altura del tope (km). */
  cubierto: number;
  alto: number;
}
/** El cielo del lugar según el satélite. */
export interface CieloSat {
  hora: string;
  cubierto: number;
  /** Cuánta luz tapan (0 a 1): un cirrus cubre pero deja pasar el sol. */
  tapa: number;
  tipo: NubeId | null;
  partes: ParteCielo[];
  /** Hacia dónde y a cuánto van las nubes, medido entre las dos últimas imágenes. null: casi quietas o no se sabe. */
  mov: { kmh: number; hacia: number } | null;
  /** Lo que llegaría en una hora si las nubes siguen como van, y de dónde. null: casi no se mueven o no se sabe. */
  luego: { cubierto: number; tipo: NubeId | null; de: number } | null;
  /** Llueve ahí según la lluvia estimada. */
  llueve: boolean;
}

export interface InicioResponse {
  generado: string;
  /** Se le pueden hacer preguntas libres a Nubi. */
  ia: boolean;
  estacion: EstacionCerca | null;
  modelo?: SuperficieModelo | null;
  /** null: sin imagen reciente. */
  cielo?: CieloSat | null;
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
