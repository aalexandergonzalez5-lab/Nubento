/**
 * Cuánto llueve, estimado con el satélite: el cálculo propio de Nubento. Junta la temperatura del tope de la nube y de lo que la
 * rodea, si se está enfriando y los rayos de los últimos 20 minutos. Una nube helada sin rayos y pareja suele ser yunque y no
 * llueve abajo; una con un núcleo más frío que lo que la rodea y muchos rayos, sí.
 *
 * Es una red chica entrenada con la lluvia de los radares de EE. UU. (MRMS, NOAA) y las imágenes del mismo satélite; los
 * números están en pesos.ts y cómo se hizo y cuánto acierta, en docs/lluvia-satelite.md. Ideas publicadas en que se apoya:
 *  - el tope comparado con lo que lo rodea, para separar núcleo de yunque: Scofield y Kuligowski 2003 (Hydro-Estimator);
 *  - entrenar con el satélite, los rayos y MRMS: Hilburn y otros 2021; Yang y otros (NOAA).
 *
 * El satélite mira de costado: una nube alta se ve corrida hacia el lado contrario. Acá se corrige con la altura del tope, así la
 * lluvia queda en el lugar donde cae.
 */
import { rrCode, RR_GRID as G } from '../../../shared/lluvia.ts';
import { satTemp } from '../../../shared/satelite.ts';
import { CAPAS, DESVIO, MEDIA, TABLA } from './pesos.ts';

const N = G.W * G.H, W = G.W, H = G.H, RAD = Math.PI / 180, KM = 111.32;
/** Rayos que se miran hacia atrás. */
export const VENTANA_MIN = 20;
/** Cielo despejado o nubes bajas: ahí la red no llegó a ver lluvia que valga. */
const CALIDO_K = 288;
const LON0 = -75.2;
/**
 * Con la misma nube y los mismos rayos, acá llueve menos que en EE. UU.: sin esto daba 2,7 a 3 veces lo que midieron ~106 pluviómetros
 * del INA en cada uno de tres días con tormentas (13, 19 y 22/12/2026). Se resta a la salida de la red, así baja la zona con lluvia y la intensidad.
 */
const ACA = 0.8;

/** Corrimiento en grados por cada km de altura del tope: hacia dónde se ve la nube respecto de donde está. */
export function paralaje(lon: number, lat: number): [number, number] {
  const la = lat * RAD, lo = (lon - LON0) * RAD, R = 6371, sat = 42_164;
  const up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], v = [sat - up[0] * R, -up[1] * R, -up[2] * R];
  const n = Math.hypot(...v), cz = (v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) / n;
  const este = (-v[0] * Math.sin(lo) + v[1] * Math.cos(lo)) / n, norte = (-v[0] * Math.sin(la) * Math.cos(lo) - v[1] * Math.sin(la) * Math.sin(lo) + v[2] * Math.cos(la)) / n;
  return [-este / cz / (KM * Math.cos(la)), -norte / cz / KM];
}

/** Altura aproximada de un tope (km) por su temperatura: 6,5 °C por km desde el suelo. */
export const alturaDe = (k: number): number => Math.min(16, Math.max(0, (285 - k) / 6.5));

/** Promedio en un cuadrado de `2r+1` celdas. */
function caja(a: Float32Array, r: number): Float32Array {
  const x = new Float32Array(N), y = new Float32Array(N), n = 2 * r + 1;
  for (let j = 0; j < H; j++) {
    const o = j * W;
    let s = a[o] * (r + 1);
    for (let i = 1; i <= r; i++) s += a[o + i];
    for (let i = 0; i < W; i++) {
      x[o + i] = s / n;
      s += a[o + Math.min(W - 1, i + r + 1)] - a[o + Math.max(0, i - r)];
    }
  }
  const s = new Float64Array(W);
  for (let i = 0; i < W; i++) s[i] = x[i] * (r + 1);
  for (let j = 1; j <= r; j++) for (let i = 0; i < W; i++) s[i] += x[j * W + i];
  for (let j = 0; j < H; j++) {
    const mas = Math.min(H - 1, j + r + 1) * W, men = Math.max(0, j - r) * W, o = j * W;
    for (let i = 0; i < W; i++) {
      y[o + i] = s[i] / n;
      s[i] += x[mas + i] - x[men + i];
    }
  }
  return y;
}

/** Mínimo en un cuadrado de `2r+1` celdas (van Herk: tres comparaciones por celda, sea cual sea el tamaño). */
function minimo(a: Float32Array, r: number): Float32Array {
  const n = 2 * r + 1, pasada = (src: Float32Array, largo: number, lineas: number, paso: number, salto: number) => {
    const out = new Float32Array(N), L = largo + 2 * r, tot = Math.ceil(L / n) * n, v = new Float32Array(tot).fill(Infinity), p = new Float32Array(tot), q = new Float32Array(tot);
    for (let l = 0; l < lineas; l++) {
      for (let i = 0; i < largo; i++) v[i + r] = src[l * salto + i * paso];
      for (let i = 0; i < tot; i++) p[i] = i % n ? Math.min(p[i - 1], v[i]) : v[i];
      for (let i = tot - 1; i >= 0; i--) q[i] = i % n === n - 1 ? v[i] : Math.min(q[i + 1], v[i]);
      for (let i = 0; i < largo; i++) out[l * salto + i * paso] = Math.min(q[i], p[i + n - 1]);
    }
    return out;
  };
  return pasada(pasada(a, W, H, 1, W), H, W, W, 1);
}

/** Rayos por minuto alrededor de cada celda, con un peso que baja con la distancia (`km`). */
function densidad(rayos: Float32Array, desde: number, hasta: number, km: number): Float32Array {
  const g = new Float32Array(N), sy = km / 2.78, sx = km / 2.3, ry = Math.ceil(3 * sy), rx = Math.ceil(3 * sx);
  const ky = Float32Array.from({ length: ry + 1 }, (_, i) => Math.exp((-i * i) / (2 * sy * sy))), kx = Float32Array.from({ length: rx + 1 }, (_, i) => Math.exp((-i * i) / (2 * sx * sx)));
  // Un km² de celda es un poco más chico hacia el sur; el factor deja la cuenta igual a la del entrenamiento.
  const f = (km * km) / (sx * sy) / (hasta - desde);
  const cuenta = new Map<number, number>();
  for (let i = 0; i < rayos.length; i += 3) {
    if (!(rayos[i + 2] >= desde && rayos[i + 2] < hasta)) continue;
    const x = Math.floor((rayos[i] - G.w) / G.step), y = Math.floor((G.n - rayos[i + 1]) / G.step);
    if (x >= 0 && y >= 0 && x < W && y < H) cuenta.set(y * W + x, (cuenta.get(y * W + x) ?? 0) + 1);
  }
  // Primero a lo ancho en las filas con rayos, después a lo alto.
  const filas = new Map<number, Float32Array>();
  for (const [k, n] of cuenta) {
    const y = Math.floor(k / W), x = k - y * W, fila = filas.get(y) ?? filas.set(y, new Float32Array(W)).get(y)!;
    for (let i = Math.max(0, x - rx); i <= Math.min(W - 1, x + rx); i++) fila[i] += n * kx[Math.abs(i - x)] * f;
  }
  for (const [y, fila] of filas) for (let j = Math.max(0, y - ry); j <= Math.min(H - 1, y + ry); j++) {
    const p = ky[Math.abs(j - y)], o = j * W;
    for (let i = 0; i < W; i++) if (fila[i]) g[o + i] += fila[i] * p;
  }
  return g;
}

let corr: { dx: Float32Array; dy: Float32Array } | null = null;
/** De qué celda de la imagen sale cada celda del suelo. */
function origen(t: Float32Array): Int32Array {
  if (!corr) {
    corr = { dx: new Float32Array(N), dy: new Float32Array(N) };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const [a, b] = paralaje(G.w + (i + 0.5) * G.step, G.n - (j + 0.5) * G.step);
      corr.dx[j * W + i] = a / G.step;
      corr.dy[j * W + i] = -b / G.step;
    }
  }
  const s = caja(t, 1), out = new Int32Array(N);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    let h = 0, q = k;
    for (let n = 0; n < 4; n++) {
      q = Math.min(H - 1, Math.max(0, Math.round(j + corr.dy[k] * h))) * W + Math.min(W - 1, Math.max(0, Math.round(i + corr.dx[k] * h)));
      h = alturaDe(s[q]);
    }
    out[k] = q;
  }
  return out;
}

const aMm = (p: number): number => {
  const T = TABLA;
  if (p < T[0][0]) return 0;
  let i = 1;
  while (i < T.length - 1 && T[i][0] < p) i++;
  return Math.min(T[T.length - 1][1], T[i - 1][1] + ((p - T[i - 1][0]) / (T[i][0] - T[i - 1][0])) * (T[i][1] - T[i - 1][1]));
};

/**
 * Los rasgos de cada celda del suelo, en el orden de pesos.ts. `ir` y `antes`: esta imagen y la de 10 min antes (canal 13; sin la de
 * antes no se sabe si se enfría). `rayos`: los de los 20 minutos hasta el barrido, de a tres números (longitud, latitud, minutos de antes).
 * La función escribe en `x` y dice si ahí puede llover (null: sin dato).
 */
export function preparar(ir: Uint8Array, antes: Uint8Array | null, rayos: Float32Array): (k: number, x: Float64Array) => boolean | null {
  const tabla = Float32Array.from({ length: 256 }, (_, c) => (c ? satTemp(c) : 290));
  const t = new Float32Array(N), t2 = new Float32Array(N);
  for (let k = 0; k < N; k++) t2[k] = (t[k] = tabla[ir[k]]) ** 2 - 60_000;
  const m3 = caja(t, 3), v3 = caja(t2, 3), m2 = caja(t, 2);
  let a2: Float32Array | null = null;
  if (antes) {
    const ta = new Float32Array(N);
    for (let k = 0; k < N; k++) ta[k] = antes[k] && ir[k] ? tabla[antes[k]] : t[k];
    a2 = caja(ta, 2);
  }
  const nube = [t, minimo(t, 6), caja(t, 6), caja(t, 18), minimo(t, 18)];
  const luz = [densidad(rayos, 0, 10, 6), densidad(rayos, 0, 10, 15), densidad(rayos, 0, 10, 40), densidad(rayos, 10, 20, 15)];
  const de = origen(t);
  return (k, x) => {
    const q = de[k];
    if (!ir[k] || !ir[q]) return null;
    if (t[q] > CALIDO_K && luz[0][k] < 0.01) return false;
    for (let n = 0; n < 5; n++) x[n] = nube[n][q];
    x[5] = Math.sqrt(Math.max(0, v3[q] + 60_000 - m3[q] * m3[q]));
    x[6] = a2 ? m2[q] - a2[q] : 0;
    for (let n = 0; n < 4; n++) x[7 + n] = luz[n][k];
    return true;
  };
}

/** La red: de los rasgos de una celda a mm/h. */
export function crearRed(): (x: Float64Array) => number {
  const capas = CAPAS.map(([a, b, w, s]) => ({ a, b, w: Float64Array.from(w), s: Float64Array.from(s), y: new Float64Array(b) })), F = MEDIA.length, z = new Float64Array(F);
  return (x) => {
    for (let n = 0; n < F; n++) z[n] = Math.min(6, Math.max(-6, ((n < 7 ? x[n] : Math.log1p(x[n] * 5)) - MEDIA[n]) / DESVIO[n]));
    let e = z;
    for (let c = 0; c < capas.length; c++) {
      const { a, b, w, s, y } = capas[c];
      for (let j = 0; j < b; j++) y[j] = s[j];
      for (let i = 0; i < a; i++) {
        const v = e[i];
        if (v) for (let j = 0, o = i * b; j < b; j++) y[j] += v * w[o + j];
      }
      if (c < capas.length - 1) for (let j = 0; j < b; j++) if (y[j] < 0) y[j] = 0;
      e = y;
    }
    return aMm(e[0] - ACA);
  };
}

/** Lluvia de toda la región (códigos de rrCode en RR_GRID). Los datos, como en `preparar`. */
export function lluviaDe(ir: Uint8Array, antes: Uint8Array | null, rayos: Float32Array): Uint8Array {
  const en = preparar(ir, antes, rayos), red = crearRed(), out = new Uint8Array(N), x = new Float64Array(MEDIA.length);
  for (let k = 0; k < N; k++) {
    const hay = en(k, x);
    if (hay !== null) out[k] = hay ? rrCode(red(x)) : 1;
  }
  return out;
}
