/** Pide lo de /api/campo una sola vez para Incendios y para Agro, y dibuja lo que comparten: la tabla de horas. */
import type { MapasCampo, PuntoCampo } from '../../shared/campo.ts';
import type { IncendiosResponse } from '../../shared/incendios.ts';
import type { MapasClima } from '../../shared/mapas-clima.ts';
import { nombreDia, type Celda } from './campo-texto.ts';
import type { Lugar } from './mapa-capas.ts';

type Pedido = { at: number; v: Promise<unknown> };
const hechos = new Map<string, Pedido>();
export class Armando extends Error {}
/** Media hora en memoria. Si todavía se está armando en el servidor, falla con `Armando` y no se guarda. */
function pedir<T>(url: string): Promise<T> {
  const x = hechos.get(url);
  if (x && Date.now() - x.at < 30 * 60_000) return x.v as Promise<T>;
  const v = fetch(url).then(async (r) => {
    if (r.status === 503) throw new Armando('armando');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  });
  hechos.set(url, { at: Date.now(), v });
  v.catch(() => hechos.delete(url));
  if (hechos.size > 30) hechos.delete(hechos.keys().next().value!);
  return v;
}
export const pideMapas = () => pedir<MapasCampo>('/api/campo/mapas');
export const pideClima = () => pedir<MapasClima>('/api/clima/mapas');
export const pidePunto = (l: Lugar) => pedir<PuntoCampo>(`/api/campo/punto?lat=${l.lat.toFixed(2)}&lon=${l.lon.toFixed(2)}`);
export const pideJson = <T>(url: string) => pedir<T>(url);
let ult: Pedido | null = null;
/** El seguimiento cambia cada 10 minutos: se guarda dos. */
export function pideIncendios(): Promise<IncendiosResponse> {
  if (!ult || Date.now() - ult.at > 2 * 60_000) { hechos.delete('/api/incendios'); ult = { at: Date.now(), v: pedir<IncendiosResponse>('/api/incendios') }; ult.v.catch(() => (ult = null)); }
  return ult.v as Promise<IncendiosResponse>;
}
export const porQue = (e: unknown) => (e instanceof Armando ? 'Se está armando por primera vez con los últimos cuatro meses. Tarda unos minutos.' : 'No se pudieron cargar los datos. Salí y volvé a entrar para probar de nuevo.');

const HS = [0, 3, 6, 9, 12, 15, 18, 21];
/** Días por horas. El color dice en cuántos modelos se cumple; el número también, para no depender del color. */
export function tablaHtml(x: { dia: string; c: (Celda | null)[] }[], now: number, tono: 'bien' | 'mal', que: string): string {
  const f = (c: Celda | null) => (c ? `<td class="${c.si ? `n${Math.round((c.si / c.de) * 3)}` : ''}">${c.si ? `${c.si}<span>/${c.de}</span>` : '·'}</td>` : '<td></td>');
  return `<table class="ca-t ${tono}"><caption>${que}</caption><thead><tr><th></th>${HS.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${x.map((d) => `<tr><th scope="row">${nombreDia(d.dia, now)}</th>${d.c.map(f).join('')}</tr>`).join('')}</tbody></table>`;
}
