/** El Niño y los ríos: lo que va del servidor a la web. */

/** Índice de El Niño por trimestres (RONI, NOAA): de julio a junio, cada valor es el del trimestre centrado en ese mes. null: todavía no está. */
export interface AnioNino {
  /** «1982-83». */
  n: string;
  x: (number | null)[];
}
export interface Enso {
  /** «El Niño» o «La Niña» si la NOAA tiene uno activo o en vigilancia; null: neutral. */
  que: 'El Niño' | 'La Niña' | null;
  /** «Advertencia de El Niño»: como lo escribe la NOAA. */
  estado: string;
  /** La frase del informe y su fecha, como vienen. */
  dice: string;
  fecha: string;
  /** Lo último del índice por trimestres. */
  indice: { v: number; trimestre: string } | null;
  /** Agua del Pacífico central contra lo normal (°C), cada semana: [día, valor]. El último año. */
  semanas: [string, number][];
  /** Lo mismo en la última semana, en las cuatro zonas que se miden: [Niño 1+2 (Perú y Ecuador), 3, 3.4, 4 (hacia Oceanía)]. */
  zonas: number[];
  /** Este y los tres más fuertes que se comparan. */
  anios: AnioNino[];
}
/** La crecida de un año: la altura más alta (m) de cada 3 días desde el 1 de julio. */
export interface Crecida {
  n: string;
  max: number;
  dia: string;
  x: (number | null)[];
}
export interface PuertoNino {
  id: string;
  hist: Crecida[];
  ahora: Crecida | null;
}
export interface NinoResponse {
  enso: Enso | null;
  puertos: PuertoNino[];
}
/** Las crecidas arrancan el 1 de julio: así entra entera la del verano y la del otoño que sigue. */
export const inicioTemporada = (now: number): string => { const d = new Date(now - 3 * 3600_000), y = d.getUTCFullYear() - (d.getUTCMonth() < 6 ? 1 : 0); return `${y}-07-01`; };
export const temporada = (inicio: string): string => `${inicio.slice(0, 4)}-${String((Number(inicio.slice(0, 4)) + 1) % 100).padStart(2, '0')}`;
/** Días de cada punto de una crecida. */
export const PASO = 3;
