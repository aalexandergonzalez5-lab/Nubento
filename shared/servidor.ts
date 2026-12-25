/** Cómo viene el servidor y cuánto falta para cada límite. Lo ve solo PRIV. */
export interface Punto { t: number; cpu: number; mem: number }
/** Un día del servidor (hora argentina); se guardan 90. */
export interface DiaServidor {
  d: string;
  cpuMax: number; memMax: number;
  /** Bytes ocupados del disco al final del día, y mandados a la red en el día. */
  disco: number; tx: number;
  pedidos: number; fallas: number;
  /** Veces que arrancó Nubento: por una actualización o porque se cayó. */
  arranques: number;
}
export interface Servidor {
  nucleos: number;
  /** % del procesador, promedio de los últimos 5 minutos; null: recién arranca. */
  cpu: number | null;
  mem: { usada: number; total: number };
  /** Memoria de JavaScript de Nubento y su techo: si lo pasa, el programa se cae y arranca de nuevo. */
  programa: { usada: number; total: number; todo: number };
  disco: { usado: number; total: number } | null;
  /** Lo que ocupa cada carpeta de datos, de mayor a menor. */
  carpetas: { nombre: string; bytes: number }[];
  /** Pedidos de los últimos 5 minutos: cuántos por minuto, cuánto tardan (ms) y cuántos fallaron en las últimas 24 h. */
  porMinuto: number; tarda: number | null; fallas24: number; pedidos24: number;
  version: { cuando: string; que: string } | null;
  /** Ubuntu pide reiniciarse para terminar de instalar mejoras de seguridad. */
  reiniciar: boolean;
  puntos: Punto[];
  dias: DiaServidor[];
}
/** Tráfico de salida por mes de Contabo Cloud VPS: https://contabo.com/en/vps-server/ (de más, bajan la velocidad; no cobran). */
export const TRAFICO_MES = 32e12;
export type Holgura = 'bien' | 'atento' | 'lleno';
export const holgura = (p: number): Holgura => (p >= 90 ? 'lleno' : p >= 75 ? 'atento' : 'bien');
export const pct = (usado: number, total: number) => (total > 0 ? Math.min(100, (usado / total) * 100) : 0);
export const traficoMes = (dias: DiaServidor[], hoy: string) => dias.filter((x) => x.d.slice(0, 7) === hoy.slice(0, 7)).reduce((s, x) => s + x.tx, 0);
/** Días hasta llenar el disco al ritmo de lo guardado; null: no crece, o hay menos de una semana para saberlo. */
export function diasParaLlenar(dias: DiaServidor[], total: number): number | null {
  const a = dias.at(-Math.min(30, dias.length)), b = dias.at(-1);
  if (!a || !b) return null;
  const n = (Date.parse(b.d) - Date.parse(a.d)) / 86400_000, ritmo = (b.disco - a.disco) / n;
  if (n < 7 || ritmo < 20e6) return null;
  return Math.round((total - b.disco) / ritmo);
}
