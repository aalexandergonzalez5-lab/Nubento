/**
 * Lo que Nubento calcula con lo que miden las estaciones. Fórmulas publicadas; las fuentes están en docs/estaciones.md.
 * Cada cuenta devuelve null si falta un dato o si está fuera del rango en que la fórmula vale.
 */
import type { EstacionMeteo } from '../../shared/estaciones.ts';

type E = Pick<EstacionMeteo, 'temp' | 'hum' | 'rocio' | 'viento' | 'st'>;

/** Punto de rocío: el que publica la fuente o, si no, el de temperatura y humedad (Magnus, coeficientes de la OMM). */
export function rocioDe(e: Pick<E, 'temp' | 'hum' | 'rocio'>): number | null {
  if (e.rocio !== null) return e.rocio;
  if (e.temp === null || e.hum === null || e.hum < 1) return null;
  const g = Math.log(e.hum / 100) + (17.62 * e.temp) / (243.12 + e.temp);
  return (243.12 * g) / (17.62 - g);
}

/** Índice de calor del NWS (Rothfusz, con sus ajustes). °C. */
export function indiceCalor(tC: number, h: number): number {
  const t = tC * 1.8 + 32, simple = 0.5 * (t + 61 + (t - 68) * 1.2 + h * 0.094);
  let i = (simple + t) / 2;
  if (i >= 80) {
    i = -42.379 + 2.04901523 * t + 10.14333127 * h - 0.22475541 * t * h - 0.00683783 * t * t - 0.05481717 * h * h + 0.00122874 * t * t * h + 0.00085282 * t * h * h - 0.00000199 * t * t * h * h;
    if (h < 13 && t >= 80 && t <= 112) i -= ((13 - h) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
    else if (h > 85 && t >= 80 && t <= 87) i += ((h - 85) / 10) * ((87 - t) / 5);
  }
  return (i - 32) / 1.8;
}
/** Sensación por viento (índice de 2001 de Canadá y Estados Unidos). °C, km/h. */
export const frioViento = (t: number, v: number) => 13.12 + 0.6215 * t - 11.37 * v ** 0.16 + 0.3965 * t * v ** 0.16;

/** Sensación térmica: la publicada o, si no, el índice que corresponda. Entre 10 y 27 °C es la temperatura. */
export function sensacion(e: E): number | null {
  if (e.st !== null) return e.st;
  if (e.temp === null) return null;
  if (e.temp <= 10) return e.viento === null ? null : e.viento >= 4.8 ? Math.min(e.temp, frioViento(e.temp, e.viento)) : e.temp;
  if (e.temp >= 27) return e.hum === null ? null : e.hum >= 40 ? Math.max(e.temp, indiceCalor(e.temp, e.hum)) : e.temp;
  return e.temp;
}

/** Cuántos grados le faltan al aire para saturarse. */
export function separacion(e: E): number | null {
  const r = rocioDe(e);
  return r === null || e.temp === null ? null : Math.max(0, e.temp - r);
}
/** Altura de la base de una nube que se forme con el aire del suelo (Espy: 125 m por grado). km. */
export function baseNubes(e: E): number | null {
  const s = separacion(e);
  return s === null ? null : (s * 125) / 1000;
}

/** Temperatura de bulbo húmedo (Stull 2011). °C. */
export function bulboHumedo(t: number, h: number): number | null {
  if (h < 5 || h > 99 || t < -20 || t > 50) return null;
  return t * Math.atan(0.151977 * Math.sqrt(h + 8.313659)) + Math.atan(t + h) - Math.atan(h - 1.676331) + 0.00391838 * h ** 1.5 * Math.atan(0.023101 * h) - 4.686035;
}
/** Delta T: temperatura menos bulbo húmedo. Dice qué tan rápido se evapora una gota al pulverizar. */
export function deltaT(e: E): number | null {
  if (e.temp === null || e.hum === null) return null;
  if (e.hum > 99) return 0;
  const w = bulboHumedo(e.temp, e.hum);
  return w === null ? null : Math.max(0, e.temp - w);
}
/** Índice de temperatura y humedad para el ganado (NRC 1971). */
export const ith = (e: E): number | null => (e.temp === null || e.hum === null ? null : 1.8 * e.temp + 32 - (0.55 - 0.0055 * e.hum) * (1.8 * e.temp - 26));
/** Regla de los tres 30: 30 °C o más, humedad de 30 % o menos, viento de 30 km/h o más. Cuántas se cumplen. */
export const tres30 = (e: E): number | null => (e.temp === null || e.hum === null || e.viento === null ? null : +(e.temp >= 30) + +(e.hum <= 30) + +(e.viento >= 30));

const n0 = (x: number) => String(Math.round(Math.abs(x)));
/** Dos o tres frases que traducen los números de una estación. */
export function lectura(e: EstacionMeteo): string[] {
  const out: string[] = [], s = separacion(e), se = sensacion(e), d = e.r?.dt24?.[0], d3 = e.r?.dt3?.[0], p = e.r?.dp3?.[0], m = e.mod;
  if (d3 !== undefined && d3 <= -5) out.push(`La temperatura bajó ${n0(d3)} °C en 3 horas: suele ser el aire frío de una tormenta o de un frente.`);
  else if (d !== undefined) out.push(Math.abs(d) < 1.5 ? 'Está casi igual que ayer a esta hora.' : `Hace ${n0(d)} °C ${d > 0 ? 'más' : 'menos'} que ayer a esta hora.`);
  if (p !== undefined && Math.abs(p) >= 2) out.push(p < 0 ? 'La presión baja rápido: el tiempo puede desmejorar.' : 'La presión sube rápido: suele entrar aire más frío y seco.');
  if (s !== null && s <= 1.5 && (e.viento ?? 0) < 15) out.push('El aire está casi saturado: puede haber niebla o rocío.');
  else if (se !== null && e.temp !== null && se - e.temp >= 3) out.push('La humedad hace que se sienta más calor que el que marca el termómetro.');
  else if (se !== null && e.temp !== null && e.temp - se >= 3) out.push('El viento hace que se sienta más frío.');
  if (tres30(e) === 3) out.push('Calor, aire seco y viento juntos: cualquier fuego se propaga rápido.');
  if (m !== undefined && Math.abs(m) >= 3) out.push(`Mide ${n0(m)} °C ${m > 0 ? 'más' : 'menos'} de lo que daba el modelo europeo para esta hora.`);
  return out.slice(0, 3);
}
