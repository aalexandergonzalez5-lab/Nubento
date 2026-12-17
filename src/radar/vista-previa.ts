/**
 * Vistas previas de cada producto del radar: una tormenta de ejemplo (inventada, siempre la misma) pintada con
 * la paleta que el usuario tiene elegida, para ver cómo se ve un producto antes de tocarlo. No son datos reales:
 * donde se muestran se aclara "ejemplo". Se dibujan una vez por producto y paleta (son ~3 mil píxeles).
 */
import type { RadarProduct } from '../../shared/radar.ts';
import { colorAt, familyOf, type Palette } from './paletas.ts';
import { hdr, rainRate } from './derivados.ts';

const cache = new Map<string, string>();

/** Reflectividad de la tormenta de ejemplo: un núcleo fuerte, una línea y lluvia más débil alrededor. */
function dbzAt(x: number, y: number): number {
  const g = (cx: number, cy: number, sx: number, sy: number) => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
  const v = 62 * g(0.6, 0.45, 0.09, 0.13) + 42 * g(0.42, 0.6, 0.3, 0.13) + 28 * g(0.35, 0.4, 0.38, 0.32);
  return v < 8 ? NaN : v;
}

/** Valor del producto en (x, y) de 0 a 1. NaN: sin eco. */
function valueAt(p: RadarProduct, x: number, y: number): number {
  const z = dbzAt(x, y);
  switch (familyOf(p.id)) {
    case 'v': {
      // Viento que se acerca (abajo a la izquierda, hacia el radar) y se aleja (arriba a la derecha), con un par
      // de rotación marcado en el núcleo: colores opuestos pegados.
      if (Number.isNaN(z)) return NaN;
      const dx = x - 0.6;
      const dy = y - 0.45;
      const r2 = dx * dx + dy * dy;
      const flow = 14 * Math.tanh((x - 0.45) * 2.5 - (y - 0.5) * 1.5);
      return flow + 28 * Math.tanh(dx / 0.05) * Math.exp(-r2 / 0.012);
    }
    case 'zdr':
      // Gotas grandes (ZDR alto) en la lluvia fuerte, cerca de 0 en el núcleo (granizo).
      return Number.isNaN(z) ? NaN : z > 55 ? 0.3 : 0.4 + (z / 55) * 3;
    case 'rr':
      return Number.isNaN(z) ? NaN : rainRate(p.id === 'lluvia' ? z - 2 : z);
    case 'rot': {
      // Rotación de ejemplo: una mancha chica en el núcleo y una cola débil detrás (el par de velocidades).
      if (Number.isNaN(z) || z < 15) return NaN;
      const d2 = (x - 0.6) ** 2 / 0.006 + (y - 0.47) ** 2 / 0.012;
      const tail = Math.exp(-(((y - 0.5) / 0.05) ** 2)) * Math.max(0, Math.min(1, (0.6 - x) * 4));
      return 22 * Math.exp(-d2) + 6 * tail;
    }
    case 'acc': {
      // Acumulado de ejemplo: la tormenta pasando de izquierda a derecha deja una franja, más cargada en el medio.
      if (Number.isNaN(z)) return NaN;
      const swath = Math.exp(-(((y - 0.5) / 0.22) ** 2)) * Math.min(1, x * 1.6);
      return rainRate(z) * (0.15 + 0.6 * swath);
    }
    case 'hdr': {
      if (Number.isNaN(z) || z < 45) return NaN;
      return hdr(z, z > 55 ? 0.3 : 1.2);
    }
    default:
      // Z a 0,5° es un poco menos que el máximo de toda la columna.
      return Number.isNaN(z) ? NaN : p.id === 'dbzh' ? z - 4 : z;
  }
}

/** Imagen (data: URL) del producto pintado con la paleta. Fondo neutro (gris claro) donde no hay eco. */
export function previewUrl(p: RadarProduct, pal: Palette | null, w = 72, h = 44): string {
  const key = `${p.id}|${pal?.id}|${pal?.stops.length}|${w}x${h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx || !pal) return '';
  const img = ctx.createImageData(w, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const v = valueAt(p, i / w, j / h);
      const col = Number.isNaN(v) ? null : colorAt(pal.stops, v * pal.scale);
      const k = (j * w + i) * 4;
      // Mezcla con el fondo (#dfe5ec) según la transparencia del color.
      const a = col ? col[3] / 255 : 0;
      img.data[k] = Math.round((col?.[0] ?? 0) * a + 223 * (1 - a));
      img.data[k + 1] = Math.round((col?.[1] ?? 0) * a + 229 * (1 - a));
      img.data[k + 2] = Math.round((col?.[2] ?? 0) * a + 236 * (1 - a));
      img.data[k + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}
