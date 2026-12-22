/** Preguntas libres a Nubi (POST /api/nubi): tipos compartidos servidor ↔ web. */
export const PREGUNTA_MAX = 240;
export interface NubiPedido {
  pregunta: string;
  lat: number;
  lon: number;
}
export interface NubiRespuesta {
  texto: string;
  /** Trae valores con unidad que no están en los datos de Nubento: se avisa. */
  ajenos: boolean;
}
