/**
 * Vistas previas de cada producto del radar: una tormenta de ejemplo (inventada, siempre la misma) pintada con
 * la paleta que el usuario tiene elegida, para ver cómo se ve un producto antes de tocarlo. No son datos reales:
 * donde se muestran se aclara "ejemplo". Se dibujan una vez por producto y paleta (son ~3 mil píxeles).
 */
import type { RadarProduct } from '../../shared/radar.ts';
import { colorAt, familyOf, type Palette } from './paletas.ts';
import { hdr, rainRate } from './derivados.ts';

const cache = new Map<string, string>();

// ---------- tormenta de ejemplo: una supercelda con su gancho, como se ve en un radar ----------

/** Ruido de valor determinístico (siempre igual): da la textura granulada de un barrido real. */
function hash(i: number, j: number): number {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * sx;
  const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * sx;
  return a + (b - a) * sy;
}
/** Ruido en varias escalas (0 a 1): grumos grandes y granito fino. */
function fbm(x: number, y: number): number {
  return 0.5 * noise(x * 6, y * 6) + 0.3 * noise(x * 14 + 7, y * 14 + 3) + 0.2 * noise(x * 34 + 1, y * 34 + 9);
}

const g2 = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
/** El cuadro es más ancho que alto: las distancias se miden con x estirado para que lo redondo se vea redondo. */
const AX = 1.64;
/** Centro del giro (mesociclón), en la punta del gancho; y el núcleo de granizo. */
const MESO = [0.34, 0.35] as const;
const CORE = [0.47, 0.42] as const;

/** Banda alargada: distancia a lo largo y a lo ancho de un eje que sale de (cx, cy) con ángulo `deg` (pantalla). */
function band(x: number, y: number, cx: number, cy: number, deg: number, len: number, wid: number): number {
  const a = (deg * Math.PI) / 180;
  const dx = (x - cx) * AX, dy = y - cy;
  const along = dx * Math.cos(a) + dy * Math.sin(a);
  const across = -dx * Math.sin(a) + dy * Math.cos(a);
  if (along < -wid) return 0;
  return Math.exp(-((across / wid) ** 2)) * Math.exp(-((Math.max(0, along) / len) ** 2)) * Math.exp(-((Math.min(0, along) / wid) ** 2));
}

/**
 * Reflectividad (dBZ) de la supercelda de ejemplo, que va hacia el este:
 *  - núcleo fuerte (granizo) y el flanco delantero estirado hacia el sureste;
 *  - el gancho, que se enrosca alrededor del giro al noroeste (en el hemisferio sur va de ese lado), con la muesca
 *    de entrada casi sin eco entre el gancho y el núcleo;
 *  - el yunque/lluvia estratiforme hacia adelante, con bordes deshilachados, y un par de celdas sueltas.
 * Todo con textura de barrido (grumos y granito). x a lo ancho, y hacia abajo, de 0 a 1.
 */
export function dbzAt(x: number, y: number): number {
  const n = fbm(x, y);
  const n2 = fbm(x * 0.5 + 4, y * 0.5 + 1);
  let v = 0;
  v = Math.max(v, 70 * g2(x, y, CORE[0], CORE[1], 0.075, 0.11), 60 * g2(x, y, CORE[0] + 0.05, CORE[1] + 0.04, 0.09, 0.09)); // núcleo
  v = Math.max(v, 55 * band(x, y, CORE[0], CORE[1], 22, 0.36, 0.11) * (0.8 + 0.4 * n)); // flanco delantero
  v = Math.max(v, 36 * band(x, y, CORE[0] + 0.05, CORE[1] - 0.02, 8, 0.75, 0.24) * (0.55 + 0.8 * n2)); // yunque
  // Gancho: arco alrededor del giro, del lado oeste, que arranca pegado al núcleo y termina arriba.
  const hx = (x - MESO[0]) * AX, hy = y - MESO[1];
  const r = Math.hypot(hx, hy);
  const ang = (Math.atan2(hy, hx) * 180) / Math.PI; // 0 = este, 90 = sur (abajo), ±180 = oeste
  const onArc = ang > 40 || ang < -80 ? 1 : 0;
  const fade = ang < -80 ? Math.max(0, (ang + 180) / 100) * 0.6 + 0.4 : 1;
  v = Math.max(v, 56 * onArc * fade * Math.exp(-(((r - 0.085) / 0.034) ** 2)));
  // Muesca de entrada: casi sin eco al este del giro.
  v *= 1 - 0.8 * g2(x, y, MESO[0] + 0.055, MESO[1] - 0.01, 0.035, 0.05);
  // Borde de lluvia débil que rodea todo (lo que en el radar se ve celeste o gris).
  v = Math.max(v, 22 * band(x, y, CORE[0] - 0.08, CORE[1], 10, 0.8, 0.3) * (0.4 + n));
  // Celdas sueltas al suroeste (las que van a crecer) y un chaparrón al norte.
  v = Math.max(v, 47 * g2(x, y, 0.16, 0.76, 0.035, 0.06), 40 * g2(x, y, 0.27, 0.88, 0.04, 0.05), 32 * g2(x, y, 0.1, 0.16, 0.04, 0.06));
  v += (n - 0.5) * 14;
  return v < 10 ? NaN : Math.min(73, v);
}

/** ZDR (dB): gotas grandes en el arco del flanco sur, cerca de 0 en el granizo, desordenado en los ecos de insectos. */
function zdrAt(x: number, y: number, z: number): number {
  if (Number.isNaN(z)) return NaN;
  const n = fbm(x + 5, y + 2) - 0.5;
  if (z < 14) return 1 + 3.5 * hash(Math.floor(x * 96), Math.floor(y * 58));
  if (z > 56) return 0.1 + n * 0.8;
  const arc = band(x, y, CORE[0] - 0.02, CORE[1] + 0.07, 18, 0.22, 0.03);
  return Math.min(4.5, 0.2 + (z - 18) / 16) + 2.6 * arc + n * 1.3;
}

/** Velocidad radial (m/s, + se aleja) vista desde un radar abajo a la izquierda: viento del oeste más el giro. */
function velAt(x: number, y: number, z: number): number {
  // Aire claro (insectos) cerca del radar: también da velocidad.
  const near = Math.max(0, 1 - Math.hypot((x - 0.42) * AX, 1.1 - y) * 1.6);
  const clear = Number.isNaN(z) && hash(Math.floor(x * 96), Math.floor(y * 58)) < 0.5 * near;
  if (Number.isNaN(z) && !clear) return NaN;
  const rx = (x - 0.42) * AX, ry = y - 1.2; // del radar (abajo, al medio) al punto: de un lado se acerca, del otro se aleja
  const rr = Math.hypot(rx, ry);
  const ux = rx / rr, uy = ry / rr;
  // Viento de fondo del oeste-noroeste, más fuerte más lejos (más alto en el haz): de 8 a 20 m/s.
  const s = 8 + 9 * rr;
  let v = s * (0.93 * ux - 0.36 * uy) - 3;
  // Giro ciclónico del hemisferio sur (horario): par de velocidades opuestas pegadas.
  const dx = (x - MESO[0]) * AX, dy = y - MESO[1];
  const d = Math.hypot(dx, dy);
  const rc = 0.04;
  const vt = d < rc ? 24 * (d / rc) : 24 * (rc / d) ** 1.2;
  // Tangente horaria en pantalla (y hacia abajo): (−dy, dx)/d.
  if (d > 0) v += vt * ((-dy / d) * ux + (dx / d) * uy);
  return Math.max(-30, Math.min(30, v + (fbm(x + 3, y) - 0.5) * 5));
}

/** Valor del producto en (x, y) de 0 a 1 (exportado para revisar las miniaturas fuera del navegador). NaN: sin eco. */
export function previewValue(p: RadarProduct, x: number, y: number): number {
  const z = dbzAt(x, y);
  switch (familyOf(p.id)) {
    case 'v': {
      const v = velAt(x, y, z);
      if (p.id !== 'srv' || Number.isNaN(v)) return v;
      // SRV: se resta el avance de la tormenta (hacia el este-noreste, ~12 m/s) en la dirección del haz.
      const rx = (x - 0.42) * AX, ry = y - 1.2;
      const rr = Math.hypot(rx, ry);
      return Math.max(-30, Math.min(30, v - 12 * ((0.93 * rx) / rr - (0.36 * ry) / rr)));
    }
    case 'zdr':
      return zdrAt(x, y, z);
    case 'rr':
      return Number.isNaN(z) ? NaN : rainRate(p.id === 'lluvia' ? z - 2 : z);
    case 'rot': {
      if (p.id === 'divergencia') {
        // Divergencia: un reventón debajo del núcleo de precipitación y el frente de ráfagas que sale de él, más débil.
        if (Number.isNaN(z) || z < 15) return NaN;
        const d2 = ((x - CORE[0]) * AX) ** 2 / 0.0022 + (y - CORE[1] - 0.04) ** 2 / 0.0016;
        const n = fbm(x + 3, y + 11);
        // × 0,45: la escala calibrada con MRMS (ROT_RANGE).
        const v = 0.45 * (18 * Math.exp(-d2 * 0.7) + 5 * band(x, y, CORE[0], CORE[1] + 0.04, 95, 0.16, 0.025) + (n > 0.66 ? (n - 0.66) * 28 : 0));
        return v < 2.5 ? NaN : v;
      }
      // AzShear: fuerte en el giro, más débil a lo largo del gancho y un poco de ruido suelto.
      if (Number.isNaN(z) || z < 15) return NaN;
      const d2 = ((x - MESO[0]) * AX) ** 2 / 0.0016 + (y - MESO[1]) ** 2 / 0.0018;
      const n = fbm(x + 9, y + 4);
      const v = 0.45 * (21 * Math.exp(-d2 * 0.6) + 6 * band(x, y, MESO[0], MESO[1], 60, 0.1, 0.02) + (n > 0.64 ? (n - 0.64) * 30 : 0));
      return v < 2.5 ? NaN : v;
    }
    case 'acc': {
      // Acumulado: suma de la lluvia de la tormenta en sus posiciones de la última hora (venía del oeste), así la
      // franja tiene la forma de lo que pasó por encima.
      let mm = 0;
      for (let k = 0; k < 40; k++) {
        const zk = dbzAt(x + k * 0.01, y - k * 0.002);
        if (!Number.isNaN(zk)) mm += rainRate(zk) * (1.5 / 60);
      }
      return mm < 0.5 ? NaN : mm;
    }
    case 'hdr': {
      if (Number.isNaN(z) || z < 45) return NaN;
      return hdr(z, zdrAt(x, y, z));
    }
    default:
      // Z a 0,5° es un poco menos que el máximo de toda la columna.
      return Number.isNaN(z) ? NaN : p.id === 'dbzh' ? z - 4 : z;
  }
}

/**
 * Imagen (data: URL) del producto pintado con la paleta, sobre un fondo de mapa gris con un par de rutas.
 * Se dibuja al doble de resolución para que se vea nítida en pantallas de celular.
 */
export function previewUrl(p: RadarProduct, pal: Palette | null, cw = 72, ch = 44): string {
  const w = cw * 2, h = ch * 2;
  const key = `${p.id}|${pal?.id}|${pal?.stops.length}|${w}x${h}|v3`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx || !pal) return '';
  const img = ctx.createImageData(w, h);
  const fam = familyOf(p.id);
  const ctxGray = fam === 'hdr' || fam === 'rot';
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      // Celdas de ~1,5 px: el radar se ve en cuadraditos, como un barrido real.
      const x = (Math.floor(i / 1.5) * 1.5) / w, y = (Math.floor(j / 1.5) * 1.5) / h;
      const v = previewValue(p, x, y);
      let col = Number.isNaN(v) ? null : colorAt(pal.stops, v * pal.scale);
      // Granizo y rotación se ven sobre la tormenta en gris (como en el mapa, con «Tormenta en gris» prendido).
      if (!col && ctxGray) {
        const z = dbzAt(x, y);
        if (!Number.isNaN(z)) {
          const t = Math.min(1, Math.max(0, (z - 10) / 50));
          col = [Math.round(175 - 105 * t), Math.round(175 - 105 * t), Math.round(183 - 105 * t), Math.round(90 + 110 * t)];
        }
      }
      const k = (j * w + i) * 4;
      // Fondo de mapa: gris claro con dos rutas finas.
      const road = Math.abs(j / h - (0.15 + 0.5 * (i / w))) < 0.012 || Math.abs(i / w - 0.3 - 0.1 * (j / h)) < 0.006;
      const bg = road ? [196, 203, 212] : [223, 229, 236];
      const a = col ? col[3] / 255 : 0;
      img.data[k] = Math.round((col?.[0] ?? 0) * a + bg[0] * (1 - a));
      img.data[k + 1] = Math.round((col?.[1] ?? 0) * a + bg[1] * (1 - a));
      img.data[k + 2] = Math.round((col?.[2] ?? 0) * a + bg[2] * (1 - a));
      img.data[k + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}
