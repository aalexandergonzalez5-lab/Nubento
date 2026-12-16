/**
 * Modelo normalizado de radar meteorológico. Compartido entre servidor y cliente:
 * el cliente nunca ve las respuestas originales del proveedor.
 *
 * Lo que se muestra es REFLECTIVIDAD OBSERVADA (dBZ), no lluvia medida: la relación
 * entre dBZ y mm/h depende del tipo de precipitación y tiene error grande con granizo.
 */
import type { SourceStatus } from './warnings.ts';

/** Un radar. */
export interface RadarSite {
  /** Código del proveedor (p. ej. "RMA18"). */
  code: string;
  name: string;
  lat: number;
  lon: number;
  /** Alcance nominal en km (240 para los radares de WebMet). */
  rangeKm: number;
  /** Caja aproximada de cobertura [oeste, sur, este, norte]: para saber qué radares cubren la vista. */
  extent: [number, number, number, number];
}

/** Un barrido de un radar, listo para dibujar como teselas. */
export interface RadarFrame {
  /** Id del barrido en el proveedor (el "cogId" de WebMet). */
  id: number;
  radar: string;
  /** Hora de observación, ISO UTC. */
  time: string;
  /** Extensión de la imagen [oeste, sur, este, norte]. */
  bbox: [number, number, number, number];
  /** Eco más fuerte del barrido (dBZ), si el proveedor lo informa. */
  dbzMax: number | null;
  /** Volumen / barrido dentro de la estrategia de escaneo ("01", "02"…). */
  vol: string | null;
}

/** Escala de colores de las teselas: `colors` se reparte en partes iguales entre vmin y vmax. */
export interface RadarLegend {
  colormap: string;
  vmin: number;
  vmax: number;
  colors: string[];
}

/** GET /api/radar */
export interface RadarInfoResponse {
  generatedAt: string;
  /** true si los datos son simulados (modo desarrollo). La UI lo tiene que decir siempre. */
  simulation: boolean;
  attribution: string;
  product: { key: string; label: string; unit: 'dBZ' };
  radars: RadarSite[];
  legend: RadarLegend | null;
  /** Plantilla de teselas servidas por Nubento: reemplazar {id}, {z}, {x}, {y}. */
  tileTemplate: string;
  /** Nivel de zoom de máximo detalle de las teselas del proveedor. */
  nativeZoom: number;
  status: SourceStatus;
}

/** GET /api/radar/cuadros?radares=A,B */
export interface RadarFramesResponse {
  generatedAt: string;
  simulation: boolean;
  frames: RadarFrame[];
  status: SourceStatus;
}
