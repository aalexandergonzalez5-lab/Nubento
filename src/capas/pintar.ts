/**
 * Pinta una tesela de lluvia: el servidor la manda como PNG gris donde cada gris es un código (shared/lluvia.ts) y acá
 * se le pone el color de la paleta elegida. Funciones puras: corren en los workers y se prueban sin navegador.
 */
import { rrValue } from '../../shared/lluvia.ts';
import { colorAt, liftDarkColors, type Palette } from './paletas.ts';

/** Color (RGBA) de cada uno de los 256 códigos. 0 (sin dato) y 1 (no llueve) quedan transparentes. */
export function lutDe(p: Palette, lo: number, oscuro: boolean): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let c = 2; c < 256; c++) {
    const v = rrValue(c);
    const k = v >= lo ? colorAt(p.stops, v * p.scale) : null;
    if (k) lut.set(k, c * 4);
  }
  return oscuro ? liftDarkColors(lut) : lut;
}

/**
 * Pasa los códigos a colores. `suave`: el doble de puntos, interpolando el código entre celdas vecinas con lluvia (es
 * logarítmico, así que se mezcla bien lo débil con lo fuerte); la lluvia no se extiende a celdas donde no llueve.
 */
export function pintar(cod: Uint8Array | Uint8ClampedArray, w: number, h: number, lut: Uint8ClampedArray, suave: boolean): { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number } {
  const f = suave ? 2 : 1, W = w * f, H = h * f;
  const data = new Uint8ClampedArray(W * H * 4);
  const px = new Uint32Array(data.buffer), tab = new Uint32Array(lut.buffer, lut.byteOffset, 256);
  if (!suave) {
    for (let j = 0; j < cod.length; j++) px[j] = tab[cod[j]];
    return { data, w, h };
  }
  for (let oy = 0; oy < H; oy++) {
    // Fila de la celda y la vecina más cercana al punto (arriba o abajo), con pesos 3/4 y 1/4.
    const cy = oy >> 1, ny = Math.min(h - 1, Math.max(0, cy + (oy & 1 ? 1 : -1)));
    for (let ox = 0; ox < W; ox++) {
      const cx = ox >> 1, k = cod[cy * w + cx];
      if (k < 2) continue;
      const nx = Math.min(w - 1, Math.max(0, cx + (ox & 1 ? 1 : -1)));
      const a = cod[cy * w + nx], b = cod[ny * w + cx], c = cod[ny * w + nx];
      let s = k * 9, n = 9;
      if (a > 1) { s += a * 3; n += 3; }
      if (b > 1) { s += b * 3; n += 3; }
      if (c > 1) { s += c; n += 1; }
      px[oy * W + ox] = tab[Math.round(s / n)];
    }
  }
  return { data, w: W, h: H };
}
