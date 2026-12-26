/**
 * Funciones para quien tiene cuenta. Van las de analizar y crear; el tiempo, los mapas, las alertas, los avisos y Nubi son siempre para todos.
 * Se pide solo en la pantalla: nada de esto da datos que no estén también a la vista.
 * Si el registro está apagado, o ese día no se pueden mandar códigos, no se le pide a nadie.
 */
import { tokenPriv } from './acceso.ts';

/** id → cómo sigue «Para … necesitás una cuenta». */
export const CON_CUENTA = {
  analisis: 'dibujar y medir en el mapa',
  tresd: 'ver las nubes en 3D',
  guardar: 'guardar fotos y animaciones del mapa',
} as const;
export type Funcion = keyof typeof CON_CUENTA;

let pedir: ((f: Funcion) => Promise<boolean>) | null = null;
export const ponerRegistro = (p: typeof pedir) => void (pedir = p);
/** true: puede seguir. Si le falta la cuenta, se la ofrece y espera a que la haga o cierre. */
export const conCuenta = async (f: Funcion): Promise<boolean> => !pedir || !!tokenPriv() || pedir(f);
