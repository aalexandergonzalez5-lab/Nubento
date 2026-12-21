import type { EstacionMeteo } from '../../../shared/estaciones.ts';

/** Baja bytes: hay fuentes en zip y en gzip. */
export type Bajar = (url: string) => Promise<Uint8Array>;

const UA = 'Nubento/0.1 (estaciones meteorologicas; cache propia, pocos pedidos)';
export const bajarHttp: Bajar = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${new URL(url).hostname}`);
  return new Uint8Array(await r.arrayBuffer());
};

export const KT = 1.852;
export const r1 = (x: number) => Math.round(x * 10) / 10;

/** Número dentro de lo físicamente posible, o null (sensores rotos, vacíos, "No se calcula"). */
export function val(x: unknown, min: number, max: number): number | null {
  if (x === null || x === undefined || x === '') return null;
  const n = typeof x === 'number' ? x : Number(String(x).trim().replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}
export const temp = (x: unknown) => val(x, -60, 55);
export const hum = (x: unknown) => val(x, 1, 100);
export const grados = (x: unknown) => val(x, 0, 360);
export const hpa = (x: unknown) => val(x, 500, 1080);

/** ¿Trae algo para mostrar? */
export const conDatos = (e: EstacionMeteo) => e.temp !== null || e.viento !== null || e.lluvia !== null;
