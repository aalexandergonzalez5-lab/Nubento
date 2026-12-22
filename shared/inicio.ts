/** Lo que muestra la pantalla de inicio de un lugar (GET /api/inicio): tipos compartidos servidor ↔ web. */
import type { EstacionMeteo } from './estaciones.ts';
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
  fuerte: boolean;
  /** Un complejo grande de muchas tormentas, no una sola. */
  grande: boolean;
  rayosMin: number;
  topeC: number;
  /** Qué puede traer, ya escrito (solo las que están encima o vienen). */
  riesgos: string | null;
}

export interface InicioResponse {
  generado: string;
  /** Se le pueden hacer preguntas libres a Nubi. */
  ia: boolean;
  estacion: EstacionCerca | null;
  /** Otras oficiales alrededor, repartidas para que no se amontonen en el dibujo. */
  vecinas: EstacionCerca[];
  /** null: todavía no hay imagen del satélite. */
  tormentas: { hora: string; lista: TormentaCerca[] } | null;
  rayos: NearLightning | null;
  /** Rayos de la última media hora a ALREDEDOR_KM o menos: [lon, lat, minutos atrás]. Como mucho uno por cuadrito. */
  puntos: [number, number, number][];
  /** Cuántos rayos son en total (los puntos van raleados). */
  rayosN: number;
  /** Para los botones: cuántas cosas hay en todo el mapa ahora. */
  total: { tormentas: number | null; rayos: number | null; estaciones: number; riosAltos: number };
}
