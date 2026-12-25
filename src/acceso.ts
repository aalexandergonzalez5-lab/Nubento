/** Sesión de PRIV en este navegador: mientras dure, todos los accesos, también los pagos cuando existan. */
import { puede as regla, type Nivel } from '../shared/accesos.ts';

const CLAVE = 'nb.priv';
/** El token es «vencimiento.firma»: la firma la controla el servidor; acá solo se mira si venció. */
export function tokenPriv(): string | null {
  const t = sessionStorage.getItem(CLAVE);
  if (t && Number(t.split('.')[0]) > Date.now()) return t;
  if (t) sessionStorage.removeItem(CLAVE);
  return null;
}
export const guardarPriv = (t: string | null) => (t ? sessionStorage.setItem(CLAVE, t) : sessionStorage.removeItem(CLAVE));
export const nivel = (): Nivel => (tokenPriv() ? 'total' : 'todos');
export const puede = (funcion: string): boolean => regla(funcion, nivel());
