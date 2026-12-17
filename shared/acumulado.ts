/**
 * Lluvia acumulada (1 h, 3 h o 24 h), calculada por Nubento en el servidor sumando la lluvia estimada (Z‑R) de cada
 * barrido de Z a 0,5° de la ventana. Lo comparten el servidor (que la calcula) y el navegador (que la pinta).
 *
 * Cómo viaja: el servidor arma una tesela PNG por radar y barrido final, pintada con una paleta "lectora" propia
 * (un color distinto cada ACC_STEP mm, de 0 a ACC_MAX), igual que las de WebMet; el navegador lee el valor de cada
 * píxel y lo pinta con la paleta elegida.
 */
export type AccHours = 1 | 3 | 24;

/**
 * 24 h: se suma en teselas de zoom ACC24_ZOOM (~2,5 km por píxel) y se amplía para los zooms de más detalle. Así
 * son ~160 barridos por tesela una sola vez (quedan en la caché del servidor) y después uno nuevo cada ~10 min.
 */
export const ACC24_ZOOM = 6;
/** 1 h y 3 h: zoom de cálculo (~1 km por píxel, como el radar); más zoom amplía esa tesela. */
export const ACC_ZOOM = 7;
export type AccZR = 'conv' | 'mp';

/** Resolución y tope de la tesela (mm). */
export const ACC_STEP = 0.25;
export const ACC_MAX = 300;
export const ACC_N = Math.round(ACC_MAX / ACC_STEP) + 1;

/** Escala que se muestra (mm, logarítmica): menos de 0,5 mm no se pinta. */
export const ACC_RANGE: [number, number] = [0.5, 250];

/** Un intervalo entre barridos más largo que esto (radar caído) no se rellena: se cuenta solo este tramo. */
export const ACC_MAX_GAP_MIN = 15;

/** Colores de la paleta lectora: distintos entre sí y fáciles de leer exactos (sin degradé). */
export function accColor(i: number): string {
  const r = 16 + (i >> 8) * 40;
  const g = i & 255;
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}63`;
}

export const accColors = (): string[] => Array.from({ length: ACC_N }, (_, i) => accColor(i));

/**
 * Nombre de la "fuente" de las teselas de acumulado: lleva la ventana y la relación Z‑R, así cada combinación
 * tiene su propia caché (servidor y navegador). Ej.: acum1hconvt = 1 h, convectiva, con tope de granizo.
 */
/** Nombre de la fuente de teselas: horas, Z‑R, tope de granizo ('t') y filtro de ecos falsos ('f'). */
export function accSrc(hours: AccHours, zr: AccZR, cap: boolean, qc = false): string {
  return `acum${hours}h${zr}${cap ? 't' : ''}${qc ? 'f' : ''}`;
}

export function parseAccSrc(src: string): { hours: AccHours; zr: AccZR; cap: boolean; qc: boolean } | null {
  const m = /^acum(1|3|24)h(conv|mp)(t?)(f?)$/.exec(src);
  return m ? { hours: Number(m[1]) as AccHours, zr: m[2] as AccZR, cap: m[3] === 't', qc: m[4] === 'f' } : null;
}

/**
 * Peso (horas) de cada barrido en la suma: la lluvia de un barrido vale desde el anterior hasta él (tope
 * ACC_MAX_GAP_MIN), recortado al inicio de la ventana. `times` en ms, ordenados de más viejo a más nuevo; el último
 * define el final. `coverage`: parte de la ventana cubierta por barridos (1 = completa).
 */
export function accWeights(times: number[], hours: AccHours): { w: number[]; coverage: number } {
  const w = times.map(() => 0);
  if (!times.length) return { w, coverage: 0 };
  const end = times[times.length - 1];
  const start = end - hours * 3600_000;
  const gap = ACC_MAX_GAP_MIN * 60_000;
  let covered = 0;
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (t <= start || t > end) continue;
    const from = Math.max(i > 0 ? times[i - 1] : t - gap, start, t - gap);
    const ms = Math.max(0, t - from);
    w[i] = ms / 3600_000;
    covered += ms;
  }
  return { w, coverage: Math.min(1, covered / (hours * 3600_000)) };
}
