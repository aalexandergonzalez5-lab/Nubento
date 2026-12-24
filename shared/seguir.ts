/**
 * Seguir una sola tormenta de imagen en imagen. Los núcleos (server/providers/goes/partes.ts) no conservan el número entre
 * imágenes, así que se reconocen por el lugar: el que está donde tenía que estar según su velocidad y no es
 * más bien la continuación de otro. Si en una imagen no aparece se la busca en la siguiente; si tampoco, ahí se la perdió.
 */

/** Lo que se guarda de un núcleo en una imagen: lo justo para reconocerlo y contar cómo venía. */
export interface Nucleo {
  lon: number;
  lat: number;
  /** Nube a la que pertenece. */
  de: number;
  /** Radio de la zona con rayos (km). */
  r?: number;
  /** Tope más frío (°C) y rayos por minuto. */
  minC: number;
  perMin: number;
  /** Movimiento: hacia el este y hacia el norte (km/h). */
  v: [number, number] | null;
  /** Tope que sobresale y salto de rayos a esa hora. */
  ot?: true;
  salto?: true;
  /** Chances 0 a 3: granizo, ráfagas, lluvia intensa, supercelda. */
  p?: [number, number, number, number];
}
export interface Paso extends Nucleo {
  /** Hora de la imagen (ms). */
  t: number;
}
export interface Seguida {
  /** Del más viejo al más nuevo; siempre tiene al menos el que se tocó. */
  pasos: Paso[];
  /** Sigue en la última imagen. */
  viva: boolean;
  /** Antes de la primera no hay imágenes con datos: pudo haber empezado antes. */
  antes: boolean;
}

const KM = 111.32, RAD = Math.PI / 180;
/** Lejos de donde tenía que estar, a los 10 min: el centro de los rayos salta unos kilómetros entre imágenes, más si el núcleo es grande. */
const TOL_KM = 14;
const TOL_POR_MIN = 0.7;
const TOL_MAX_KM = 32;
/** Un núcleo de otra nube, o que es más bien la continuación de un vecino, tiene que estar esto más cerca para ganar. */
const OTRA_NUBE_KM = 8;
const AJENO_KM = 8;
/** Hueco más largo que se puede saltar (min). Con la barra de 24 h las imágenes viejas van cada 30. */
export const HUECO_MIN = 35;

const km = (aLon: number, aLat: number, bLon: number, bLat: number) => Math.hypot((bLon - aLon) * KM * Math.cos(((aLat + bLat) / 2) * RAD), (bLat - aLat) * KM);
/** Dónde estaría dentro de `min` minutos (negativo: dónde estaba). */
export function correrKm(n: { lon: number; lat: number }, v: [number, number] | null, min: number): [number, number] {
  if (!v) return [n.lon, n.lat];
  return [n.lon + (v[0] * min) / 60 / (KM * Math.cos(n.lat * RAD)), n.lat + (v[1] * min) / 60 / KM];
}

/** El mismo núcleo `min` minutos después (o antes, si es negativo) entre los de otra imagen; `hermanos`: los de la suya. */
export function mismo(n: Nucleo, hermanos: Nucleo[], otros: Nucleo[], min: number): Nucleo | null {
  const [x, y] = correrKm(n, n.v, min), tope = Math.min(TOL_MAX_KM, Math.max(TOL_KM, n.r ?? 0) + TOL_POR_MIN * Math.max(0, Math.abs(min) - 10));
  const cerca = otros.map((o) => ({ o, d: km(x, y, o.lon, o.lat) + (o.de === n.de ? 0 : OTRA_NUBE_KM) })).filter((c) => c.d < tope + AJENO_KM);
  if (!cerca.length) return null;
  const vecinos = hermanos.filter((h) => h !== n && km(h.lon, h.lat, n.lon, n.lat) < 120).map((h) => ({ h, p: correrKm(h, h.v, min) }));
  let best: Nucleo | null = null, bd = tope;
  for (const { o, d } of cerca) {
    // Si dos se juntan, la que se sigue es la que quedó.
    const ajeno = vecinos.some(({ h, p }) => km(p[0], p[1], o.lon, o.lat) + (o.de === h.de ? 0 : OTRA_NUBE_KM) < d * 0.6);
    if (d + (ajeno ? AJENO_KM : 0) < bd) (bd = d + (ajeno ? AJENO_KM : 0)), (best = o);
  }
  return best;
}

/** Sigue el núcleo `n` de la imagen `i0` para atrás y para adelante. `de(i)`: los núcleos de cada imagen (null: no se guardaron). */
export async function seguir(horas: number[], i0: number, n: Nucleo, de: (i: number) => Nucleo[] | null | Promise<Nucleo[] | null>): Promise<Seguida> {
  const lado = async (paso: 1 | -1) => {
    const out: Paso[] = [];
    let ult = n, tu = horas[i0], hermanos = (await de(i0)) ?? [], falto = false, i = i0 + paso;
    for (; i >= 0 && i < horas.length; i += paso) {
      const min = (horas[i] - tu) / 60_000;
      if (Math.abs(min) > HUECO_MIN) break;
      const xs = await de(i);
      if (!xs) continue;
      const m = mismo(ult, hermanos, xs, min);
      falto = !m;
      if (!m) continue;
      out.push({ ...m, t: horas[i] });
      ult = m;
      tu = horas[i];
      hermanos = xs;
    }
    return { out, falto };
  };
  const a = await lado(-1), b = await lado(1), pasos = [...a.out.reverse(), { ...n, t: horas[i0] }, ...b.out];
  return { pasos, viva: pasos.at(-1)!.t === horas.at(-1), antes: !a.falto };
}

/** El recorrido emparejado: el centro de los rayos salta un poco en cada imagen y la cámara temblaría. */
export function parejo(ps: { lon: number; lat: number; t: number }[]): { lon: number; lat: number; t: number }[] {
  let xs = ps.map((p) => ({ lon: p.lon, lat: p.lat, t: p.t }));
  for (let k = 0; k < 2; k++) xs = xs.map((p, i) => (i && i < xs.length - 1 ? { t: p.t, lon: (xs[i - 1].lon + 2 * p.lon + xs[i + 1].lon) / 4, lat: (xs[i - 1].lat + 2 * p.lat + xs[i + 1].lat) / 4 } : p));
  return xs;
}

/** Dónde estaba a una hora, entre imagen e imagen. Antes de la primera o después de la última, en esa. */
export function lugarEn(ps: { lon: number; lat: number; t: number }[], t: number): [number, number] {
  const j = ps.findIndex((p) => p.t >= t);
  if (j <= 0) {
    const p = j === 0 ? ps[0] : ps[ps.length - 1];
    return [p.lon, p.lat];
  }
  const a = ps[j - 1], b = ps[j], f = (t - a.t) / (b.t - a.t);
  return [a.lon + (b.lon - a.lon) * f, a.lat + (b.lat - a.lat) * f];
}
