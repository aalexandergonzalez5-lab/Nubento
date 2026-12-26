/**
 * Qué funciones son pagas y quién las puede usar. Hoy no hay ninguna: todo es para todos.
 * Para que una función sea paga: sumarla a PAGAS, preguntar `puede()` donde se muestra y, si trae datos, también en el servidor
 * (`nivelDe` en server/api.ts): lo que se tapa solo en la pantalla no queda protegido.
 */
import type { Servidor } from './servidor.ts';

export type Nivel = 'todos' | 'total';
/** id → nombre como se lo muestra. */
export const PAGAS: Record<string, string> = {};
export const puede = (funcion: string, nivel: Nivel, pagas = PAGAS): boolean => nivel === 'total' || !Object.hasOwn(pagas, funcion);

/** Una fuente de datos, como la ve PRIV. */
export interface FuentePriv { nombre: string; grupo: string; ok: boolean; ultima: string | null; error: string | null; items: number }
/** GET /api/priv/resumen */
export interface ResumenPriv {
  nivel: Nivel;
  pagas: string[];
  /** Desde cuándo está prendido el servidor. */
  desde: string;
  /** null: sin medir. */
  servidor: Servidor | null;
  /** Cupos de los planes gratis; null: apagado. */
  cupos: { ia: { usadas: number; tope: number } | null; correos: { usados: number; tope: number } | null };
  /** Avisos mandados desde que se prendió. */
  avisosMandados: number;
  /** Celulares con avisos activados; null: los avisos están apagados. */
  avisos: number | null;
  comentarios: { total: number; ultimo: string | null };
  comunidad: { prendida: boolean; social: boolean; denuncias: number; cuentas: number };
  fuentes: FuentePriv[];
}
