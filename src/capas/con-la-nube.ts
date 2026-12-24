/**
 * Los rayos acompañan a su tormenta. Un rayo de hace 10 minutos cayó donde la tormenta estaba entonces: dibujado ahí, queda atrás de
 * la nube, que ya siguió. Con el movimiento medido entre las dos imágenes más cercanas a ese momento (server/movimiento.ts) se lo
 * lleva hasta la hora de la imagen que se mira. Es solo para el dibujo: distancias, conteos y avisos usan el lugar donde cayó.
 */
import { MOV_H, MOV_PASO, MOV_U, MOV_W } from '../../shared/movimiento.ts';
import { SAT_REGION } from '../../shared/satelite.ts';

const MIN = 60_000;
/** Más atrás que esto ya no se sabe bien por dónde fue: se corre solo hasta acá. */
export const LLEVAR_MIN = 20;

/** Las dos imágenes (de `horas`, en orden) entre las que cayó algo a la hora `t`; si es más nuevo que todas, las dos últimas. */
export function par(horas: number[], t: number): [number, number] | null {
  if (horas.length < 2) return null;
  let i = horas.findIndex((h) => h >= t);
  if (i < 0) i = horas.length - 1;
  return [horas[Math.max(1, i) - 1], horas[Math.max(1, i)]];
}

/** Grados por minuto (este, norte) que se movía la nube en ese lugar, o null si no hay dato. */
export function velocidad(m: Int8Array | null | undefined, ms: number, lon: number, lat: number): [number, number] | null {
  const i = Math.floor((lon - SAT_REGION.w) / MOV_PASO), j = Math.floor((SAT_REGION.n - lat) / MOV_PASO);
  if (!m || ms <= 0 || i < 0 || j < 0 || i >= MOV_W || j >= MOV_H) return null;
  const k = 2 * (j * MOV_W + i), f = (MOV_U * MIN) / ms;
  return [m[k] * f, m[k + 1] * f];
}

/** Dónde queda, respecto de la tormenta, un rayo de la hora `t` en la imagen de la hora `ref`. Los más nuevos que ella no se tocan. */
export function llevado(v: [number, number] | null, lon: number, lat: number, t: number, ref: number): [number, number] {
  const m = Math.min(LLEVAR_MIN, (ref - t) / MIN);
  return v && m > 0 ? [lon + v[0] * m, lat + v[1] * m] : [lon, lat];
}
