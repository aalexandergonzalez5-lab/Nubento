/** Preguntas a Nubi (POST /api/nubi): tipos compartidos servidor ↔ web. */
export const PREGUNTA_MAX = 240;
export interface NubiPedido {
  pregunta: string;
  lat: number;
  lon: number;
  /** Lo que se entendió de la pregunta anterior, para seguir la charla («¿y mañana?»). */
  antes?: Contexto;
}
export interface Contexto {
  temas: string[];
  fechas: string[];
  lugar: { nombre: string; lat: number; lon: number } | null;
  /** De qué se hablaba («asado», «paraguas»), para seguir con «¿y mañana?». */
  act?: string;
}
export interface Respuesta {
  titulo: string;
  texto?: string;
  puntos?: string[];
  /** De dónde sale, y si es medido o pronóstico. */
  fuente: string;
  /** Para ver en el mapa. */
  ir?: 'tormentas' | 'lluvia' | 'acp' | 'alertas' | 'rayos' | 'rios' | 'sondeos';
  en?: { lon: number; lat: number };
  /** Lo que se entendió de la pregunta: «Lluvia · sábado 26 · Rosario». */
  entendi?: string;
  /** Para mandar con la próxima pregunta. */
  ctx?: Contexto;
  /** Preguntas que siguen, para tocar. */
  seguir?: string[];
  links?: { texto: string; url: string }[];
}
