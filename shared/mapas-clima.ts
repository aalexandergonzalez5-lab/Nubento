/** Mapas de Climatología: lo que sale de /api/clima/mapas. Cada grilla va en base64 (enteros de 16 bits), de norte a sur y de oeste a este. */
export interface Grilla { oeste: number; norte: number; paso: number; ni: number; nj: number }
export const REGION: Grilla = { oeste: -80, norte: -14, paso: 0.25, ni: 184, nj: 176 };
/** La lluvia medida viene cada medio grado. */
export const REGION_LLUVIA: Grilla = { oeste: -80, norte: -14, paso: 0.5, ni: 92, nj: 88 };
/** Del este de Australia a Sudamérica, para el dibujo de El Niño. */
export const PACIFICO: Grilla = { oeste: 118, norte: 32, paso: 0.5, ni: 384, nj: 128 };
export const POLO: Grilla = { oeste: -180, norte: -50, paso: 0.5, ni: 720, nj: 60 };
export const NADA = -32768;
export const DIAS_LLUVIA = [30, 90, 365] as const;
export type DiasLluvia = (typeof DIAS_LLUVIA)[number];
export interface Dato { dia: string; b: string }
/** Un grupo de focos de calor en unos 10 km: longitud, latitud, cuántos y la potencia del más fuerte (MW). */
export type Foco = [number, number, number, number];
export interface MapasClima {
  /** Agua en el campo (índice de Nubento) × 100. */
  campo: Dato | null;
  /** Suelo hasta un metro: % contra el promedio de la misma fecha en años anteriores. `anos`: con cuántos se comparó. */
  suelo: (Dato & { anos: number }) | null;
  /** Verdor de las plantas (NDVI) contra el promedio de la misma fecha × 1000. */
  plantas: (Dato & { anos: number }) | null;
  /** Lluvia medida: mm y % de lo normal en los últimos 30, 90 y 365 días. */
  lluvia: { dia: string; mm: Record<DiasLluvia, string>; pct: Record<DiasLluvia, string> } | null;
  /** Temperatura del mar contra lo normal × 10, de −3 a +3 (±31: más que eso). */
  mar: (Dato & { pacifico: string }) | null;
  /** Hielo del mar alrededor de la Antártida (%), y cuánto hay cada año en esta fecha contra el promedio de los años anteriores (%). */
  hielo: (Dato & { anos: [string, number][] }) | null;
  fuegos: { desde: string; hasta: string; x: Foco[] } | null;
}
export function empaca(x: Int16Array): string {
  let s = '';
  const u = new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  for (let k = 0; k < u.length; k += 8192) s += String.fromCharCode(...u.subarray(k, k + 8192));
  return btoa(s);
}
export function abre(b: string): Int16Array {
  const s = atob(b), u = new Uint8Array(s.length);
  for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k);
  return new Int16Array(u.buffer);
}
/** El valor en un lugar, suavizado entre las casillas de alrededor; null si ahí no hay dato. */
export function valorEn(x: Int16Array, g: Grilla, lon: number, lat: number): number | null {
  const fi = (lon - g.oeste) / g.paso - 0.5, fj = (g.norte - lat) / g.paso - 0.5, i = Math.floor(fi), j = Math.floor(fj);
  if (fi < -0.5 || fj < -0.5 || fi > g.ni - 0.5 || fj > g.nj - 0.5) return null;
  let s = 0, p = 0;
  for (let q = 0; q < 4; q++) {
    // En el borde de la grilla vale la casilla de la punta.
    const a = i + (q & 1), b = j + (q >> 1), v = x[Math.max(0, Math.min(g.nj - 1, b)) * g.ni + Math.max(0, Math.min(g.ni - 1, a))], w = (1 - Math.abs(fi - a)) * (1 - Math.abs(fj - b));
    if (v !== NADA) { s += v * w; p += w; }
  }
  // Con más de la mitad alrededor sin dato, ahí no hay: la costa queda en diagonal y no en escalera.
  return p >= 0.5 ? s / p : null;
}
