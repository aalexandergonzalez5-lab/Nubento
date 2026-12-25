/**
 * Nubes en 3D: el satélite mide la temperatura del tope y, con el perfil del modelo a esa hora, cuanto más frío, más alto. El
 * TECHO de la nube es una medición (con esa cuenta); lo de abajo no se ve desde arriba y se dibuja: columnas donde se
 * juntan los rayos y capa fina en el resto (docs/tormentas-3d.md). Tipos compartidos entre servidor y web, y cuentas.
 */
import { alturaTope } from './peligros.ts';
import { satTemp } from './satelite.ts';

/** Radio de la maqueta (km): alrededor de una tormenta, o de un lugar para mirar desde ahí. */
export const RADIOS = [200, 300] as const;
export const RELIEVE_MIN = 90;

export interface RelieveCuadro {
  /** Hora de la imagen (ms). */
  t: number;
  /** Códigos de temperatura (satCode), de norte a sur, en base64. */
  ir: string;
  /** Núcleos: lon, lat, radio (km), rayos por minuto. */
  n: [number, number, number, number][];
}
export interface RelieveResponse {
  lon: number;
  lat: number;
  km: number;
  /** Centro de la primera celda (noroeste), paso en grados y tamaño del recorte. */
  w: number;
  nn: number;
  step: number;
  W: number;
  H: number;
  /** Tropopausa (m y K) e isoterma de −20 °C (m), del modelo en el centro. */
  perfil: { hTrop: number; tTrop: number; h20: number };
  /** Grados que se corre la nube por cada km de alto. El servidor ya las manda en su lugar (shared/paralaje.ts): 0. */
  par: [number, number];
  /** Del más viejo al más nuevo. */
  cuadros: RelieveCuadro[];
  /** Altura (altCode) y espesor (tauCode) que midió el satélite, en celdas de 0,05°, en la imagen más nueva. null: no llegó. */
  nubes: { t: number; w: number; nn: number; step: number; W: number; H: number; alto: string; tau: string } | null;
  /** Rayos: centésimas de grado desde el centro (este, norte) y segundos desde `desde`. */
  desde: number;
  rayos: number[];
  /** Lluvia estimada en las mismas celdas: código (rrCode) y cuánto tiene de nieve, en base64. Solo para el cielo. */
  lluvia?: { mm: string; nieve: string } | null;
}

export const KM = 111.32;
const RAD = Math.PI / 180;
/** Grados → km al este y al norte del centro. */
export const aKm = (r: { lon: number; lat: number }, lon: number, lat: number): [number, number] => [(lon - r.lon) * KM * Math.cos(r.lat * RAD), (lat - r.lat) * KM];

const suave = (a: number, b: number, x: number) => { const f = Math.max(0, Math.min(1, (x - a) / (b - a))); return f * f * (3 - 2 * f); };
/** Más cálido que esto puede ser suelo o nube baja: no se levanta. */
const SUELO_K = 271;

/** Altura del tope (km) a `k` kelvin. Entre 0 y −20 °C, 6,5 °C por km para abajo. */
export function alto(k: number, p: RelieveResponse['perfil']): number {
  if (k > 253.15) return Math.max(0.5, p.h20 / 1000 - (k - 253.15) / 6.5);
  return alturaTope(k, p.hTrop, p.tTrop, p.h20) ?? p.h20 / 1000 + (253.15 - k) / 6.5;
}

/** Pone cada nube en su lugar verdadero: el satélite mira de costado y las altas se ven corridas (~1 km por km de alto). */
export function enderezar(d: Float32Array, r: RelieveResponse): Float32Array {
  const { W, H } = r, o = new Float32Array(d.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      o[i] = o[i + 1] = 1; o[i + 2] = 0.2;
      // De arriba para abajo: la primera altura que, corrida, cae sobre una nube de esa altura.
      for (let h = 18; h > 0; h -= 0.5) {
        const a = Math.round(x + (r.par[0] * h) / r.step), b = Math.round(y - (r.par[1] * h) / r.step);
        if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const k = (b * W + a) * 4, z = d[k];
        if (d[k + 3] < 0.05 || z > h + 0.8 || z < h - 0.3) continue;
        // Con la altura justa se promedian las cuatro celdas vecinas: sin eso quedan rayitas.
        const u = Math.max(0, Math.min(W - 1.001, x + (r.par[0] * z) / r.step)), v = Math.max(0, Math.min(H - 1.001, y - (r.par[1] * z) / r.step)), p = Math.floor(u), q = Math.floor(v);
        let w = 0;
        o.fill(0, i, i + 4);
        for (const [e, f, g] of [[0, 0, (1 - u + p) * (1 - v + q)], [1, 0, (u - p) * (1 - v + q)], [0, 1, (1 - u + p) * (v - q)], [1, 1, (u - p) * (v - q)]]) {
          const n = ((q + f) * W + p + e) * 4, t = g * (d[n + 3] + 1e-4);
          for (let c = 0; c < 3; c++) o[i + c] += t * d[n + c];
          o[i + 3] += g * d[n + 3];
          w += t;
        }
        for (let c = 0; c < 3; c++) o[i + c] /= w;
        break;
      }
    }
  // Alisar los escalones del corrimiento; en el borde, el alto lo ponen las celdas con nube.
  const s = o.slice();
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      let w = 0, c = 0, h = 0, b = 0, t = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = ((y + j) * W + x + i) * 4, q = (i ? 1 : 2) * (j ? 1 : 2), v = q * (s[k + 3] + 1e-4); c += q * s[k + 3]; h += v * s[k]; b += v * s[k + 1]; t += v * s[k + 2]; w += v; }
      const k = (y * W + x) * 4;
      o[k] = h / w; o[k + 1] = b / w; o[k + 2] = t / w; o[k + 3] = c / 16;
    }
  return o;
}

const BASE = 1.3;
/** De una imagen, por celda: techo (km), piso (km), temperatura (°C ÷ 100) y cuánto hay de nube (0 a 1). `max`: techos sin suavizar. */
export function relieve(cod: Uint8Array, r: RelieveResponse, nucleos: RelieveCuadro['n']): { datos: Float32Array; max: Float32Array } {
  const { W, H } = r, h = new Float32Array(W * H), c = new Float32Array(W * H), k = new Float32Array(W * H), datos = new Float32Array(W * H * 4);
  for (let i = 0; i < h.length; i++) {
    const t = cod[i] ? satTemp(cod[i]) : 300;
    k[i] = t;
    h[i] = alto(t, r.perfil);
    c[i] = 1 - suave(245, SUELO_K, t);
  }
  const s = (a: Float32Array, x: number, y: number) => {
    let v = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v += a[Math.max(0, Math.min(H - 1, y + dy)) * W + Math.max(0, Math.min(W - 1, x + dx))] * (dx ? 1 : 2) * (dy ? 1 : 2);
    return v / 16;
  };
  const xs = nucleos.map(([lon, lat, rr]) => [...aKm(r, lon, lat), Math.max(10, rr)]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, hh = s(h, x, y), cc = s(c, x, y), [px, py] = aKm(r, r.w + x * r.step - r.par[0] * hh, r.nn - y * r.step - r.par[1] * hh);
      // Cerca de los rayos la nube llega casi hasta el suelo; lejos es una capa, más gruesa cuanto más alta.
      let col = 0;
      for (const [nx, ny, nr] of xs) col = Math.max(col, 1 - suave(0.3 * nr, nr, Math.hypot(px - nx, py - ny)));
      const capa = Math.max(Math.min(BASE, hh * 0.6), hh - 0.6 - 2.2 * suave(4, 12, hh)), piso = capa + (Math.min(capa, BASE) - capa) * col, medio = piso + (hh - piso) * 0.7;
      // Hacia el borde se afina hasta cerrarse.
      const f = suave(0.04, 0.7, cc);
      datos[i * 4] = medio + (hh - medio) * f;
      datos[i * 4 + 1] = medio + (piso - medio) * f;
      datos[i * 4 + 2] = (s(k, x, y) - 273.15) / 100;
      datos[i * 4 + 3] = cc;
    }
  return { datos, max: h.map((v, i) => (c[i] > 0.5 ? v : 0)) };
}

/** El tope más alto a `radio` km o menos de un punto (km desde el centro). 0: ahí no hay nube. */
export function masAlto(max: Float32Array, r: RelieveResponse, x: number, y: number, radio = 22): number {
  // La imagen está sin enderezar: se busca donde se vería un tope de 12 km.
  const kx = KM * Math.cos(r.lat * RAD), ci = (x / kx + r.lon + r.par[0] * 12 - r.w) / r.step, cj = (r.nn - (y / KM + r.lat + r.par[1] * 12)) / r.step, ri = radio / kx / r.step, rj = radio / KM / r.step;
  let best = 0;
  for (let j = Math.max(0, Math.ceil(cj - rj)); j <= Math.min(r.H - 1, cj + rj); j++)
    for (let i = Math.max(0, Math.ceil(ci - ri)); i <= Math.min(r.W - 1, ci + ri); i++) if (((i - ci) / ri) ** 2 + ((j - cj) / rj) ** 2 <= 1) best = Math.max(best, max[j * r.W + i]);
  return best;
}

/** La luz se dobla un poco al bajar: para mirar lejos, la Tierra parece este tanto más grande (7/6). */
export const TIERRA_KM = (6371 * 7) / 6;
/** A cuántos grados del horizonte se ve algo a `h` km de alto y `d` km de distancia, con la curva de la Tierra. */
export const altoVisto = (h: number, d: number) => Math.atan2(h - (d * d) / (2 * TIERRA_KM), Math.max(0.1, d)) / RAD;
/** Un puño con el brazo estirado tapa unos 10°. */
export function punos(g: number): string {
  if (g < 2) return 'casi pegada al horizonte';
  if (g < 4) return 'a un dedo o dos del horizonte';
  if (g < 7.5) return 'a medio puño del horizonte';
  if (g < 13) return 'a un puño del horizonte';
  if (g < 60) return `a ${Math.round(g / 10)} puños del horizonte`;
  return 'casi sobre tu cabeza';
}
