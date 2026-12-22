/** El tiempo en el camino (POST /api/viaje): tipos compartidos servidor ↔ web. */
export interface PuntoViaje {
  lat: number;
  lon: number;
}
export interface ViajePedido {
  de: PuntoViaje;
  a: PuntoViaje;
  /** Hora de salida (ISO); sin esto, ahora. */
  salida?: string;
}
export type QuePeligro = 'acp' | 'alerta' | 'tormenta' | 'rayos' | 'rio' | 'niebla' | 'viento' | 'lluvia' | 'ambiente';
/** De dónde sale: nunca se mezclan. */
export type Clase = 'oficial' | 'medido' | 'estimado' | 'pronostico';
export const CLASE_TEXTO: Record<Clase, string> = { oficial: 'Aviso oficial', medido: 'Medido', estimado: 'Estimado', pronostico: 'Pronóstico' };

export interface Tramo {
  que: QuePeligro;
  clase: Clase;
  /** 1: atención · 2: importante · 3: grave. */
  nivel: 1 | 2 | 3;
  titulo: string;
  detalle: string;
  /** Kilómetros desde la salida. */
  desde: number;
  hasta: number;
  /** A qué hora se pasaría por ahí (ISO). */
  entra: string;
  sale: string;
  /** Localidades más cercanas al principio y al final. */
  lugares: string[];
}
/** Lo del día entero no se pinta sobre el camino: no dice en qué parte ni a qué hora. */
export const sePinta = (t: Tramo) => t.que !== 'ambiente';
export interface RutaViaje {
  /** «RN 9 y RN 11» */
  via: string;
  km: number;
  /** Sin tránsito, cortes ni paradas. */
  min: number;
  llegada: string;
  linea: [number, number][];
  tramos: Tramo[];
  nivel: 0 | 1 | 2 | 3;
  titulo: string;
  texto: string;
}
export interface ViajeResponse {
  salida: string;
  de: { nombre: string } & PuntoViaje;
  a: { nombre: string } & PuntoViaje;
  rutas: RutaViaje[];
  /** Lo que no se sabe: se muestra siempre. */
  faltan: string[];
}
/** Hasta cuándo se puede elegir la salida: más allá los modelos no tienen el detalle por parte del día. */
export const SALIDA_MAX_H = 36;
