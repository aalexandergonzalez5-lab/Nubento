/** Sondeos: lo que midió el globo de un observatorio. Se comparte entre el servidor y la página. */
export interface Nivel {
  /** Presión (hPa). */
  p: number;
  /** Temperatura y punto de rocío (°C); null si ese nivel solo trae viento. */
  t: number | null;
  td: number | null;
  /** Viento: de dónde viene (°) y velocidad (m/s). */
  dir: number | null;
  v: number | null;
}
export interface Sondeo {
  /** Hora nominal (ISO UTC): 00 o 12 UTC casi siempre. */
  t: string;
  /** Hora en que se soltó el globo (ISO UTC), si el parte la trae. */
  largada: string | null;
  fuente: 'GTS' | 'IGRA';
  niveles: Nivel[];
}
export type PaisSondeo = 'AR' | 'CL' | 'PY' | 'BR';
export interface EstacionSondeo {
  id: string;
  nombre: string;
  pais: PaisSondeo;
  lat: number;
  lon: number;
  /** Altura de la estación (m sobre el mar). */
  alt: number;
}
/** De cada sondeo, para la lista: la energía de la parcela más inestable (null si el globo no llegó alto) y si llegó a 300 hPa. */
export interface ResumenSondeo {
  t: string;
  cape: number | null;
  techo: number;
}
export interface SondeosResponse {
  generado: string;
  estaciones: (EstacionSondeo & { sondeos: ResumenSondeo[] })[];
  fuentes: { id: string; label: string; url: string; ok: boolean; lastSuccess: string | null; error: string | null; items: number }[];
}
export interface PerfilResponse {
  estacion: EstacionSondeo;
  sondeo: Sondeo;
}

const E = (id: string, nombre: string, pais: PaisSondeo, lat: number, lon: number, alt: number): EstacionSondeo => ({ id, nombre, pais, lat, lon, alt });
/** Observatorios que sueltan globos en la zona de Nubento (Brasil: solo el sur). Coordenadas y altura: lista de IGRA (NOAA/NCEI). */
export const ESTACIONES_SONDEO: EstacionSondeo[] = [
  E('87155', 'Resistencia', 'AR', -27.4389, -59.046, 53),
  E('87244', 'Villa de María', 'AR', -29.9058, -63.7276, 341),
  E('87344', 'Córdoba', 'AR', -31.2966, -64.2119, 493),
  E('87418', 'Mendoza', 'AR', -32.8438, -68.7963, 705),
  E('87585', 'Buenos Aires', 'AR', -34.5902, -58.484, 25),
  E('87623', 'Santa Rosa', 'AR', -36.5931, -64.2799, 190),
  E('87715', 'Neuquén', 'AR', -38.952, -68.1367, 270),
  E('87860', 'Comodoro Rivadavia', 'AR', -45.7923, -67.4619, 46),
  E('85442', 'Antofagasta', 'CL', -23.4536, -70.4453, 112),
  E('85586', 'Santo Domingo', 'CL', -33.655, -71.6142, 77),
  E('85799', 'Puerto Montt', 'CL', -41.435, -73.0978, 87),
  E('85934', 'Punta Arenas', 'CL', -53.0016, -70.8386, 43),
  E('86218', 'Asunción', 'PY', -25.2358, -57.5147, 83),
  E('83612', 'Campo Grande', 'BR', -20.4667, -54.6667, 567),
  E('83768', 'Londrina', 'BR', -23.3333, -51.1333, 569),
  E('83779', 'San Pablo', 'BR', -23.5, -46.6333, 722),
  E('83827', 'Foz do Iguaçu', 'BR', -25.6003, -54.485, 239),
  E('83840', 'Curitiba', 'BR', -25.5167, -49.1667, 908),
  E('83899', 'Florianópolis', 'BR', -27.6667, -48.55, 5),
  E('83928', 'Uruguaiana', 'BR', -29.7833, -57.0333, 74),
  E('83937', 'Santa Maria', 'BR', -29.7167, -53.7, 85),
];
