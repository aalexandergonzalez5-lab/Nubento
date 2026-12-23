/**
 * Pinta las teselas que llegan con valores. La lluvia: el servidor la manda como PNG gris donde cada gris es un código (shared/lluvia.ts) y acá
 * se le pone el color de la paleta elegida. Funciones puras: corren en los workers y se prueban sin navegador.
 */
import { rrValue } from '../../shared/lluvia.ts';
import { irColor, SAT_BORDE, satTemp, visAlpha } from '../../shared/satelite.ts';
import { TIPOS } from '../../shared/tipo-precip.ts';
import { colorAt, liftDarkColors, PALETA_TIPO, type Palette } from './paletas.ts';

/**
 * suave/crudo: lluvia · temp/temp2: temperatura o vapor (temp2: el doble de puntos) · foto: nubes como en una foto (fotoc:
 * para el mapa claro) · combo: la foto con los colores de la temperatura encima.
 */
export type Modo = 'suave' | 'crudo' | 'temp' | 'temp2' | 'foto' | 'fotoc' | 'combo';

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

/** La tabla de la lluvia y, a continuación, la de cada tipo de TIPOS (nieve, graupel…), con su paleta. */
export function lutTipos(p: Palette, lo: number, oscuro: boolean): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(TIPOS.length * 1024);
  TIPOS.forEach((t, i) => lut.set(lutDe(t === 'lluvia' ? p : { ...p, scale: 1, stops: PALETA_TIPO[t] }, lo, oscuro), i * 1024));
  return lut;
}

/**
 * Pasa los códigos a colores. `tipo`: qué cae en cada punto (lugar en TIPOS). `suave`: el doble de puntos, interpolando el código entre celdas vecinas con lluvia (es
 * logarítmico, así que se mezcla bien lo débil con lo fuerte); la lluvia no se extiende a celdas donde no llueve.
 */
export function pintar(cod: Uint8Array | Uint8ClampedArray, w: number, h: number, lut: Uint8ClampedArray, suave: boolean, tipo: Uint8Array | null = null): { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number } {
  const f = suave ? 2 : 1, W = w * f, H = h * f;
  const data = new Uint8ClampedArray(W * H * 4);
  const px = new Uint32Array(data.buffer), tab = new Uint32Array(lut.buffer, lut.byteOffset, lut.length / 4);
  if (!suave) {
    for (let j = 0; j < cod.length; j++) px[j] = tab[cod[j] + (tipo ? tipo[j] * 256 : 0)];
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
      px[oy * W + ox] = tab[Math.round(s / n) + (tipo ? tipo[cy * w + cx] * 256 : 0)];
    }
  }
  return { data, w: W, h: H };
}

/** Cuántos pasos tiene la tabla por cada código de temperatura (0,7 °C): los degradés quedan sin escalones. */
const FINO = 8;

/** Tabla de colores de una paleta de temperatura, cada 1/8 de código. En el mapa claro, los grises se oscurecen. */
export function lutTemp(p: Palette, claro: boolean): Uint8ClampedArray {
  const lut = new Uint8ClampedArray((255 * FINO + 1) * 4), frio = p.stops[0].v;
  for (let q = FINO; q <= 255 * FINO; q++) {
    const c = colorAt(p.stops, Math.max(frio, (satTemp(q / FINO) - 273.15) * p.scale));
    if (!c || !c[3]) continue;
    // Una nube baja casi blanca y transparente no se vería sobre un mapa claro.
    const k = claro && c[3] < 245 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 40 ? 0.62 : 1;
    lut.set([c[0] * k, c[1] * k, c[2] * k, c[3]], q * 4);
  }
  return lut;
}

/** Tabla del infrarrojo en grises (la foto, de noche). */
export function lutNoche(claro: boolean): Uint8ClampedArray {
  const lut = new Uint8ClampedArray((255 * FINO + 1) * 4);
  for (let q = FINO; q <= 255 * FINO; q++) {
    const t = satTemp(q / FINO) - 273.15, k = Math.max(0, Math.min(1, (10 - t) / 80));
    lut.set([...tono(k, claro), irColor(t)[3] * 0.94], q * 4);
  }
  return lut;
}
/** Nubes blancas en el mapa oscuro; gris pizarra en el claro. `k`: brillo 0–1. */
const tono = (k: number, claro: boolean) => (claro ? [128 - 58 * k, 138 - 58 * k, 152 - 56 * k] : [150 + 105 * k, 156 + 99 * k, 166 + 89 * k]);

/**
 * Temperatura o vapor. La tesela trae SAT_BORDE celdas de más por lado. `doble`: el doble de puntos con interpolación
 * cúbica (Catmull-Rom), hecha con la temperatura y no con los colores: los bordes entre colores quedan nítidos.
 */
export function pintarTemp(cod: Uint8Array, W: number, lut: Uint8ClampedArray, doble: boolean): { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number } {
  const B = SAT_BORDE, S = W - 2 * B, N = doble ? S * 2 : S;
  const data = new Uint8ClampedArray(N * N * 4), px = new Uint32Array(data.buffer), tab = new Uint32Array(lut.buffer, lut.byteOffset, lut.length / 4);
  if (!doble) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px[y * S + x] = tab[cod[(y + B) * W + x + B] * FINO];
    return { data, w: S, h: S };
  }
  // Cada punto nuevo cae a 1/4 o 3/4 entre dos celdas: solo dos juegos de pesos.
  const P = [[-0.0703125, 0.8671875, 0.2265625, -0.0234375], [-0.0234375, 0.2265625, 0.8671875, -0.0703125]];
  const fila = new Float32Array(W * N);
  for (let y = 0; y < W; y++)
    for (let ox = 0; ox < N; ox++) {
      const i = y * W + B + ((ox + 1) >> 1) - 1, p = P[ox & 1 ? 0 : 1];
      const a = cod[i - 1], b = cod[i], c = cod[i + 1], d = cod[i + 2];
      // Sin dato al lado: la celda más cercana.
      fila[y * N + ox] = a && b && c && d ? a * p[0] + b * p[1] + c * p[2] + d * p[3] : ox & 1 ? b : c;
    }
  const max = 255 * FINO;
  for (let oy = 0; oy < N; oy++) {
    const j = B + ((oy + 1) >> 1) - 1, p = P[oy & 1 ? 0 : 1];
    for (let ox = 0; ox < N; ox++) {
      const k = j * N + ox, a = fila[k - N], b = fila[k], c = fila[k + N], d = fila[k + 2 * N];
      const v = a && b && c && d ? a * p[0] + b * p[1] + c * p[2] + d * p[3] : oy & 1 ? b : c;
      px[oy * N + ox] = tab[Math.max(0, Math.min(max, Math.round(v * FINO)))];
    }
  }
  return { data, w: N, h: N };
}

/** La foto (visible de día, infrarrojo de noche), sola o con los colores de la temperatura en lo más frío. */
export function pintarFoto(cod: Uint8Array, w: number, lut: Uint8ClampedArray, modo: 'foto' | 'fotoc' | 'combo'): { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number } {
  const V = w * w, d = new Uint8ClampedArray(V * 4), claro = modo === 'fotoc';
  for (let i = 0; i < V; i++) {
    const t = cod[i] * FINO * 4, b = cod[V + i] / 255, dia = cod[2 * V + i] / 255, o = i * 4;
    let r = lut[t], g = lut[t + 1], z = lut[t + 2], a = lut[t + 3];
    if (dia > 0) {
      // De día: el brillo de la nube, con más contraste en lo blanco para que se vea el relieve.
      const k = Math.max(0, Math.min(1, (b - 0.3) / 0.62)) ** 1.35;
      let [R, G, Z] = tono(k, claro), A = visAlpha(b) * 245;
      if (!claro) (R = 70 + 185 * k), (G = 76 + 179 * k), (Z = 88 + 167 * k);
      if (modo === 'combo') {
        // Los colores entran de a poco entre −28 y −40 °C, con las luces y sombras de la foto.
        const c = Math.max(0, Math.min(1, (-28 - (satTemp(cod[i]) - 273.15)) / 12)), luz = 0.5 + 0.62 * k;
        R += (Math.min(255, r * luz) - R) * c;
        G += (Math.min(255, g * luz) - G) * c;
        Z += (Math.min(255, z * luz) - Z) * c;
        A += (Math.max(A, a) - A) * c;
      }
      r += (R - r) * dia;
      g += (G - g) * dia;
      z += (Z - z) * dia;
      a += (A - a) * dia;
    }
    d[o] = r;
    d[o + 1] = g;
    d[o + 2] = z;
    d[o + 3] = a;
  }
  return { data: d, w, h: w };
}
