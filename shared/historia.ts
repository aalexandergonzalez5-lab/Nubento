/**
 * Historia de 24 h: qué imágenes se guardan y cuáles se muestran según hasta dónde llega la barra de tiempo. Más atrás,
 * más separadas: todas (cada 10 min) no entran en la memoria de un celular ni hacen falta para ver cómo evolucionó el día.
 */
export const DIA_MIN = 1440;
/** Cada cuántos minutos va una imagen con la barra de `min` minutos. */
export const pasoDe = (min: number): number => (min <= 360 ? 10 : min <= 720 ? 20 : 30);

/** El minuto del reloj de una imagen, redondeado a su turno de 10 min (las del satélite empiezan unos segundos después). */
const turno = (t: number) => Math.floor(t / 600_000) * 10;

/** ¿Va en la barra de `min` minutos? */
export const enBarra = (t: number, min: number): boolean => turno(t) % pasoDe(min) === 0;

/** Las imágenes de los últimos `min` minutos separadas por `pasoDe(min)`; la más nueva va siempre. `xs` en orden. */
export function ralear<T>(xs: T[], hora: (x: T) => number, min: number): T[] {
  if (!xs.length) return [];
  const fin = hora(xs[xs.length - 1]);
  return xs.filter((x, i) => fin - hora(x) <= min * 60_000 && (i === xs.length - 1 || enBarra(hora(x), min)));
}

/** ¿Una imagen de esa hora todavía la usa alguna de las barras? (Si no, no se guarda ni se baja.) */
export function sirve(t: number, ahora: number): boolean {
  const edad = (ahora - t) / 60_000, m = turno(t);
  return edad <= 380 || (edad <= 740 && m % 20 === 0) || (edad <= DIA_MIN + 40 && m % 30 === 0);
}

/** Imagen más vieja que esto respecto de la hora pedida: falta la que corresponde (no se muestra otra en su lugar). */
const HUECO_MS = 35 * 60_000;
/** La imagen de una hora: la última que empezó antes o hasta 5 min después. null: de esa hora no hay. `t` null: la más nueva. */
export function cuadroDe<T extends { time: string }>(fs: T[], t: number | null): T | null {
  if (t === null) return fs[fs.length - 1] ?? null;
  let best: T | null = null;
  for (const f of fs) if (Date.parse(f.time) <= t + 5 * 60_000) best = f;
  return best && t - Date.parse(best.time) <= HUECO_MS ? best : null;
}
