/**
 * Recoloreo de teselas en el navegador. Las teselas llegan pintadas con la paleta "lectora" del producto
 * (un color distinto por escalón): se lee el escalón de cada píxel y se pinta con la paleta elegida.
 *
 * "Hi-Res" (interpolación): duplica la resolución interpolando los VALORES entre celdas vecinas (no los
 * colores), y recién después pinta. No agrega información: el dato de WebMet es una grilla de ~1,2 km.
 * Donde la celda más cercana no tiene eco no se pinta nada, así no se inventan bordes de lluvia.
 */

/** Escalón de cada color de la paleta lectora (RGB como entero 0xRRGGBB). */
export interface Decoder {
  index: Map<number, number>;
  colors: number[];
}

export function makeDecoder(hexColors: string[]): Decoder {
  const colors = hexColors.map((h) => parseInt(h.replace('#', '').slice(0, 6), 16));
  const index = new Map<number, number>();
  colors.forEach((c, i) => {
    if (!index.has(c)) index.set(c, i);
  });
  return { index, colors };
}

/** Escalón de un color; si no está exacto (no debería pasar), el más parecido, y se recuerda. */
function lookup(d: Decoder, rgb: number): number {
  const hit = d.index.get(rgb);
  if (hit !== undefined) return hit;
  let best = 0;
  let bestD = Infinity;
  const r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
  d.colors.forEach((c, i) => {
    const dd = (r - (c >> 16)) ** 2 + (g - ((c >> 8) & 255)) ** 2 + (b - (c & 255)) ** 2;
    if (dd < bestD) {
      bestD = dd;
      best = i;
    }
  });
  d.index.set(rgb, best);
  return best;
}

/** Píxeles RGBA de la tesela → escalón por píxel (−1 = sin dato). */
export function decodePixels(px: Uint8ClampedArray, d: Decoder): Int16Array {
  const out = new Int16Array(px.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = px[i + 3] < 128 ? -1 : lookup(d, (px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
  }
  return out;
}

/** Pinta los escalones con la tabla `lut` (RGBA por escalón). `factor` 2 = interpolación Hi-Res. */
/**
 * `split` > 0: la tabla tiene dos escalas pegadas (granizo: gris de fondo debajo de `split`, señal desde `split`);
 * al suavizar solo se mezclan vecinos de la misma escala que el píxel.
 */
export function paint(idx: Int16Array, w: number, h: number, lut: Uint8ClampedArray, factor: 1 | 2, split = 0): { data: Uint8ClampedArray; w: number; h: number } {
  const n = lut.length / 4;
  if (factor === 1) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < idx.length; j++) {
      const k = idx[j];
      if (k < 0) continue;
      const o = k * 4;
      data[j * 4] = lut[o];
      data[j * 4 + 1] = lut[o + 1];
      data[j * 4 + 2] = lut[o + 2];
      data[j * 4 + 3] = lut[o + 3];
    }
    return { data, w, h };
  }
  const W = w * 2;
  const H = h * 2;
  const data = new Uint8ClampedArray(W * H * 4);
  const at = (x: number, y: number) => idx[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let oy = 0; oy < H; oy++) {
    const sy = (oy + 0.5) / 2 - 0.5;
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    const ny = oy >> 1;
    for (let ox = 0; ox < W; ox++) {
      // Sin eco en la celda que contiene al píxel: no se pinta (no se extiende la lluvia).
      if (idx[ny * w + (ox >> 1)] < 0) continue;
      const sx = (ox + 0.5) / 2 - 0.5;
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      let sum = 0;
      let wsum = 0;
      const hi = split > 0 && idx[ny * w + (ox >> 1)] >= split;
      const add = (k: number, wt: number) => {
        if (k >= 0 && wt > 0 && (split === 0 || k >= split === hi)) {
          sum += k * wt;
          wsum += wt;
        }
      };
      add(at(x0, y0), (1 - fx) * (1 - fy));
      add(at(x0 + 1, y0), fx * (1 - fy));
      add(at(x0, y0 + 1), (1 - fx) * fy);
      add(at(x0 + 1, y0 + 1), fx * fy);
      const k = Math.min(n - 1, Math.max(0, Math.round(sum / wsum)));
      const o = k * 4;
      const p = (oy * W + ox) * 4;
      data[p] = lut[o];
      data[p + 1] = lut[o + 1];
      data[p + 2] = lut[o + 2];
      data[p + 3] = lut[o + 3];
    }
  }
  return { data, w: W, h: H };
}

/** Tesela (x, y) y posición dentro de ella (0..1) de un punto, en la grilla Web Mercator del zoom z. */
export function tileOf(lng: number, lat: number, z: number): { x: number; y: number; fx: number; fy: number } {
  const n = 2 ** z;
  const r = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const gx = ((lng + 180) / 360) * n;
  const gy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  return { x, y, fx: gx - x, fy: gy - y };
}

/** Caja [oeste, sur, este, norte] de una tesela. */
export function tileBbox(z: number, x: number, y: number): [number, number, number, number] {
  const n = 2 ** z;
  const lon = (i: number) => (i / n) * 360 - 180;
  const lat = (j: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

/** Escalones de un radar en una tesela, con la ubicación del radar. */
export interface Part {
  idx: Int16Array;
  lat: number;
  lon: number;
}

/**
 * Mosaico de varios radares en una tesela (todas del mismo tamaño w×h):
 * - 'max': en cada píxel, el valor más alto (los escalones crecen con el valor). Lo usual para reflectividad.
 * - 'nearest': el dato del radar más cercano que tenga eco ahí. Obligatorio para velocidad (es relativa a cada
 *   radar: mezclar dos no tiene sentido) y razonable para ZDR (se degrada con la distancia).
 */
export function mergeParts(parts: Part[], w: number, h: number, z: number, x: number, y: number, mode: 'max' | 'nearest'): Int16Array {
  if (parts.length === 1) return parts[0].idx;
  const out = new Int16Array(w * h).fill(-1);
  if (mode === 'max') {
    for (const p of parts) for (let i = 0; i < out.length; i++) if (p.idx[i] > out[i]) out[i] = p.idx[i];
    return out;
  }
  const n = 2 ** z;
  const lons = new Float64Array(w);
  for (let c = 0; c < w; c++) lons[c] = ((x + (c + 0.5) / w) / n) * 360 - 180;
  const best = new Float64Array(w);
  for (let r = 0; r < h; r++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (r + 0.5) / h)) / n))) * 180) / Math.PI;
    const k = Math.cos((lat * Math.PI) / 180);
    best.fill(Infinity);
    for (const p of parts) {
      const dy = lat - p.lat;
      const row = r * w;
      for (let c = 0; c < w; c++) {
        const v = p.idx[row + c];
        if (v < 0) continue;
        const dx = (lons[c] - p.lon) * k;
        const d = dx * dx + dy * dy;
        if (d < best[c]) {
          best[c] = d;
          out[row + c] = v;
        }
      }
    }
  }
  return out;
}

/**
 * Arma una tesela de zoom bajo a partir de sus hijas de más detalle (2^k × 2^k, fila por fila; null = sin dato),
 * quedándose con un valor por bloque en vez de promediar: así un núcleo de granizo no se diluye al alejarse.
 *  - 'max': el escalón más alto (reflectividad: los escalones crecen con el valor).
 *  - 'absmax': el más lejos del escalón `center` (velocidad: el viento más fuerte, sea acercándose o alejándose).
 * Las hijas deben ser de `s` × `s`. Devuelve una tesela de `s` × `s`.
 */
export function poolChildren(children: (Int16Array | null)[], k: number, s: number, mode: 'max' | 'absmax', center = 0): Int16Array {
  const n = 1 << k;
  const f = n; // píxeles de la hija por píxel de salida (por lado)
  const part = s / n; // lado de cada hija en la salida
  const out = new Int16Array(s * s).fill(-1);
  for (let cy = 0; cy < n; cy++)
    for (let cx = 0; cx < n; cx++) {
      const c = children[cy * n + cx];
      if (!c) continue;
      for (let oy = 0; oy < part; oy++)
        for (let ox = 0; ox < part; ox++) {
          let best = -1;
          let bestD = -1;
          for (let dy = 0; dy < f; dy++) {
            const row = (oy * f + dy) * s + ox * f;
            for (let dx = 0; dx < f; dx++) {
              const v = c[row + dx];
              if (v < 0) continue;
              if (mode === 'max') {
                if (v > best) best = v;
              } else {
                const d = Math.abs(v - center);
                if (d > bestD) { bestD = d; best = v; }
              }
            }
          }
          out[(cy * part + oy) * s + cx * part + ox] = best;
        }
    }
  return out;
}
