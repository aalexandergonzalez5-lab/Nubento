/**
 * Topes que sobresalen (overshooting tops) en el infrarrojo del GOES-19: la nube de una tormenta muy fuerte
 * atraviesa la tropopausa y su tope queda como una "burbuja" más fría que el yunque que la rodea. Es la señal
 * satelital de una corriente ascendente muy intensa, la que sostiene el granizo grande.
 *
 * Método «IRW-texture» de Bedka y otros (2010), J. Appl. Meteor. Climatol. 49:181–202, sección 3a, con sus
 * números tal cual:
 *  - Píxeles fríos: temperatura de brillo ≤ 215 K y ≤ la temperatura de la tropopausa del modelo (GFS) en ese lugar.
 *  - Se recorren del más frío al más cálido; un píxel no se procesa si está a menos de 15 km de otro más frío de
 *    la lista (es parte del mismo tope).
 *  - Yunque: para imágenes de 2 km (ABI) se miran los píxeles a 4 píxeles (8 km) en 16 direcciones cada 22,5°.
 *    Cuentan los de 225 K o menos, y tiene que haber al menos 5 de 16.
 *  - Es un tope que sobresale si es al menos 6,5 K más frío que el promedio del yunque. Con 7–9 K por km
 *    (Negri 1982; Adler y otros 1983), 6,5 K son ~0,7–0,9 km por encima del yunque.
 *
 * La grilla de Nubento tiene celdas de 0,025° (~2,5 km): las distancias se miden en km, no en celdas.
 */
import { satTemp, type GridSpec } from './satelite.ts';

export const OT_MAX_K = 215;
export const OT_SEP_KM = 15;
export const ANVIL_KM = 8;
export const ANVIL_DIRS = 16;
export const ANVIL_MAX_K = 225;
export const ANVIL_MIN_N = 5;
export const OT_MIN_DIFF_K = 6.5;
/** Enfriamiento del tope por km de subida (K/km), para pasar la diferencia con el yunque a altura. */
export const OT_LAPSE_K_KM: [number, number] = [7, 9];
/** Rayos que se asocian a un tope: a menos de 10 km (la distancia que usa Bedka y otros 2010 con los rayos). */
export const OT_FLASH_KM = 10;

const KM_DEG = 111.32;

export interface OvershootingTop {
  lon: number;
  lat: number;
  /** Temperatura de brillo del tope (K). */
  btK: number;
  /** Promedio del yunque alrededor (K). */
  anvilK: number;
  /** Tropopausa del modelo en ese lugar (K). */
  tropK: number;
}

/**
 * Busca los topes que sobresalen de una imagen. `ir`: códigos de satCode en la grilla `g`; `trop(lon, lat)`:
 * temperatura de la tropopausa del modelo (K), NaN si no se sabe (ahí no se detecta nada).
 */
export function findOvershootingTops(ir: Uint8Array, g: GridSpec, trop: (lon: number, lat: number) => number): OvershootingTop[] {
  const lonOf = (i: number) => g.w + (i + 0.5) * g.step;
  const latOf = (j: number) => g.n - (j + 0.5) * g.step;
  // 1) Píxeles fríos (≤ 215 K y ≤ tropopausa). La tropopausa cambia despacio: se pide una vez por cada ~0,5°.
  const cold: number[] = [];
  const tropCache = new Map<number, number>();
  const tropAt = (i: number, j: number) => {
    const key = Math.floor(j / 20) * 100000 + Math.floor(i / 20);
    let t = tropCache.get(key);
    if (t === undefined) tropCache.set(key, (t = trop(lonOf(i), latOf(j))));
    return t;
  };
  for (let k = 0; k < ir.length; k++) {
    const c = ir[k];
    if (!c) continue;
    const bt = satTemp(c);
    if (bt > OT_MAX_K) continue;
    const i = k % g.W, j = (k - i) / g.W;
    const tt = tropAt(i, j);
    if (!(bt <= tt)) continue;
    cold.push(k);
  }
  if (!cold.length) return [];
  cold.sort((a, b) => ir[a] - ir[b] || a - b);
  // 2) Del más frío al más cálido; se descarta el que tiene otro más frío a menos de 15 km.
  const bucketDeg = OT_SEP_KM / KM_DEG;
  // Ancho en longitud de cada casillero: el del lugar más cercano al polo (así nunca mide menos de 15 km).
  const bucketLon = bucketDeg / Math.cos((Math.max(Math.abs(g.s), Math.abs(g.n)) * Math.PI) / 180);
  const buckets = new Map<string, number[]>();
  const out: OvershootingTop[] = [];
  for (const k of cold) {
    const i = k % g.W, j = (k - i) / g.W;
    const lon = lonOf(i), lat = latOf(j);
    const cos = Math.cos((lat * Math.PI) / 180);
    const bx = Math.floor(lon / bucketLon), by = Math.floor(lat / bucketDeg);
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++)
      for (let dx = -1; dx <= 1 && !near; dx++) {
        const list = buckets.get(`${bx + dx},${by + dy}`);
        if (!list) continue;
        for (const m of list) {
          // En la lista solo están los ya recorridos: todos igual o más fríos.
          const mi = m % g.W, mj = (m - mi) / g.W;
          const dKm = Math.hypot((lonOf(mi) - lon) * KM_DEG * cos, (latOf(mj) - lat) * KM_DEG);
          if (dKm < OT_SEP_KM) {
            near = true;
            break;
          }
        }
      }
    const bk = `${bx},${by}`;
    const list = buckets.get(bk);
    if (list) list.push(k);
    else buckets.set(bk, [k]);
    if (near) continue;
    // 3) Yunque: 16 direcciones a 8 km.
    let sum = 0, n = 0;
    for (let d = 0; d < ANVIL_DIRS; d++) {
      const a = (d * 2 * Math.PI) / ANVIL_DIRS;
      const alat = lat + (ANVIL_KM * Math.sin(a)) / KM_DEG;
      const alon = lon + (ANVIL_KM * Math.cos(a)) / (KM_DEG * cos);
      const ai = Math.floor((alon - g.w) / g.step), aj = Math.floor((g.n - alat) / g.step);
      if (ai < 0 || aj < 0 || ai >= g.W || aj >= g.H) continue;
      const c = ir[aj * g.W + ai];
      if (!c) continue;
      const t = satTemp(c);
      if (t > ANVIL_MAX_K) continue;
      sum += t;
      n++;
    }
    if (n < ANVIL_MIN_N) continue;
    const anvil = sum / n;
    const bt = satTemp(ir[k]);
    // 4) Al menos 6,5 K más frío que el yunque.
    if (anvil - bt < OT_MIN_DIFF_K) continue;
    out.push({ lon: round3(lon), lat: round3(lat), btK: round1(bt), anvilK: round1(anvil), tropK: round1(tropAt(i, j)) });
  }
  return out;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Altura aproximada (km) del tope sobre el yunque, con 7–9 K por km: [mínimo, máximo]. */
export function otHeightKm(t: Pick<OvershootingTop, 'btK' | 'anvilK'>): [number, number] {
  const d = t.anvilK - t.btK;
  return [d / OT_LAPSE_K_KM[1], d / OT_LAPSE_K_KM[0]];
}

/**
 * U o V fría (enhanced-V) y anillo frío: el tope que sobresale frena el viento de arriba, que lo rodea y deja
 * del lado de abajo del viento una zona más cálida encerrada por "brazos" fríos. Al par tope frío + zona cálida
 * se lo llama «anvil thermal couplet» (ATC). Método objetivo de Bedka y otros (2010) según la guía de buenas
 * prácticas del Convection Working Group de EUMETSAT (BP-EUMETSAT 2014, sección 4.5), con sus números tal cual:
 *  - Se parte de los topes que sobresalen.
 *  - La zona cálida (CWA) se busca a menos de 35 km del tope y a ±45° de la dirección del viento en 250 hPa (modelo).
 *  - El tope tiene que ser al menos 10 K más frío que el promedio de 3×3 píxeles centrado en la zona cálida.
 *  - La zona cálida tiene que tener 225 K o menos (es parte del yunque, no cielo despejado).
 *  - Controles espaciales para que sea una zona cálida rodeada de yunque frío y no el borde del yunque. La guía
 *    no da los números; Nubento usa: el promedio 3×3 es el más cálido de su entorno de 5×5 y en las 16
 *    direcciones a 8 km (como el yunque del tope) todo es yunque (≤ 225 K) y en promedio más frío.
 * Validación (EE.UU., AVHRR/MODIS): POD ~53 %, FAR 20 %; el 76 % de las tormentas con ATC detectado dieron
 * tiempo severo (62 % de las que tenían U fría pero no se detectó).
 */
export const UV_SEARCH_KM = 35;
export const UV_HALF_ANGLE_DEG = 45;
export const UV_MIN_DIFF_K = 10;
export const UV_MAX_K = 225;
/** Brunner y otros (2007): con tope ≤ 205 K y ATC ≥ 7 K, más del 90 % dio tiempo severo (veranos 2003–2004, EE.UU.). */
export const UV_STRONG_K = 205;

export interface ColdUV {
  /** Centro de la zona cálida. */
  lon: number;
  lat: number;
  /** Promedio 3×3 de la zona cálida (K) y cuánto más cálida que el tope (K). */
  cwaK: number;
  diffK: number;
  /** Distancia al tope (km). */
  km: number;
}

/**
 * Busca la zona cálida de una U/V fría junto a un tope. `wind`: viento en 250 hPa (m/s, hacia el este y el norte)
 * en el tope; null si no se sabe (no se busca). Devuelve la zona con más diferencia, o null.
 */
export function findColdUV(top: Pick<OvershootingTop, 'lon' | 'lat' | 'btK'>, ir: Uint8Array, g: GridSpec, wind: { u: number; v: number } | null): ColdUV | null {
  if (!wind || !(Math.hypot(wind.u, wind.v) > 0)) return null;
  const cos = Math.cos((top.lat * Math.PI) / 180);
  const to = Math.atan2(wind.v, wind.u);
  const half = (UV_HALF_ANGLE_DEG * Math.PI) / 180;
  const ci = Math.floor((top.lon - g.w) / g.step), cj = Math.floor((g.n - top.lat) / g.step);
  const ri = Math.ceil(UV_SEARCH_KM / (KM_DEG * cos * g.step)) + 1, rj = Math.ceil(UV_SEARCH_KM / (KM_DEG * g.step)) + 1;
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= g.W || j >= g.H ? 0 : ir[j * g.W + i]);
  /** Promedio y máximo de 3×3 (NaN si hay algo sin dato). */
  const box = (i: number, j: number): [number, number] => {
    let s = 0, mx = -Infinity;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const c = at(i + di, j + dj);
        if (!c) return [NaN, NaN];
        const t = satTemp(c);
        s += t;
        if (t > mx) mx = t;
      }
    return [s / 9, mx];
  };
  let best: ColdUV | null = null;
  for (let j = cj - rj; j <= cj + rj; j++)
    for (let i = ci - ri; i <= ci + ri; i++) {
      const lon = g.w + (i + 0.5) * g.step, lat = g.n - (j + 0.5) * g.step;
      const dx = (lon - top.lon) * KM_DEG * cos, dy = (lat - top.lat) * KM_DEG;
      const km = Math.hypot(dx, dy);
      if (km > UV_SEARCH_KM) continue;
      let da = Math.atan2(dy, dx) - to;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) > half) continue;
      const [mean, mx] = box(i, j);
      if (!(mx <= UV_MAX_K) || mean - top.btK < UV_MIN_DIFF_K) continue;
      if (best && mean - top.btK <= best.diffK) continue;
      // Controles espaciales: el más cálido de su entorno…
      let peak = true;
      for (let dj = -2; dj <= 2 && peak; dj++)
        for (let di = -2; di <= 2; di++) {
          if (!di && !dj) continue;
          const [m2] = box(i + di, j + dj);
          if (m2 > mean) {
            peak = false;
            break;
          }
        }
      if (!peak) continue;
      // …y rodeado de yunque más frío (no es el borde del yunque).
      const lcos = Math.cos((lat * Math.PI) / 180);
      let sum = 0, inside = true;
      for (let d = 0; d < ANVIL_DIRS && inside; d++) {
        const a = (d * 2 * Math.PI) / ANVIL_DIRS;
        const ai = Math.floor((lon + (ANVIL_KM * Math.cos(a)) / (KM_DEG * lcos) - g.w) / g.step);
        const aj = Math.floor((g.n - (lat + (ANVIL_KM * Math.sin(a)) / KM_DEG)) / g.step);
        const c = at(ai, aj);
        const t = c ? satTemp(c) : Infinity;
        if (t > UV_MAX_K) inside = false;
        else sum += t;
      }
      if (!inside || sum / ANVIL_DIRS >= mean) continue;
      best = { lon: round3(lon), lat: round3(lat), cwaK: round1(mean), diffK: round1(mean - top.btK), km: round1(km) };
    }
  return best;
}

/** Un tope con lo que se sabe de sus rayos (null: no hay rayos de ese momento). */
export interface OtMark extends OvershootingTop {
  /** Rayos a menos de 10 km en los 10 min alrededor de la imagen. */
  flashes: number | null;
  /** U/V fría junto al tope (null: no se encontró o no hay viento del modelo). */
  uv: ColdUV | null;
}

export interface OtResponse {
  generatedAt: string;
  /** Imagen usada (id) y hora a la que se barrió el país (shared/paralaje.ts), ISO. */
  frame: string | null;
  time: string | null;
  /** Corrida del GFS de la que sale la tropopausa. */
  gfs: { run: string; valid: string } | null;
  /** Desde qué hora hay rayos para comparar (null: no hay). */
  flashesFrom: string | null;
  tops: OtMark[];
  reason: string | null;
}
