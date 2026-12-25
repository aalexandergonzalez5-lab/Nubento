/**
 * Las nubes de toda la zona en 3D (docs/tormentas-3d.md): de una imagen infrarroja completa a techo, piso, temperatura y cuánto
 * hay de nube en cada celda, listo para la placa de video. Mismas cuentas que relieve.ts, pero con el perfil de cada lugar.
 */
import { NUBE, tauDe, tipoNube, type NubeId } from './nubes.ts';
import { alto } from './relieve.ts';
import { SAT_GRID, SAT_REGION, SAT_STEP, satTemp } from './satelite.ts';

export interface Mapa3D {
  /** Del más viejo al más nuevo. Núcleos: lon, lat, radio (km), rayos por minuto. */
  cuadros: { id: string; t: number; n: [number, number, number, number][] }[];
  /** Tropopausa (m, K) e isoterma de −20 °C (m) cada PERFIL grados, de noroeste a sudeste, de a tres. */
  perfil: number[];
  /** Hora de la altura y el espesor medidos. null: no llegaron. */
  nubes: number | null;
  /** Rayos: centésimas de grado (lon, lat) y segundos desde `desde`. */
  desde: number;
  rayos: number[];
}
/** Lluvia estimada para el 3D: a la mitad del detalle; un plano con el código (rrCode) y otro con cuánto tiene de nieve o hielo. */
export const LL_W = SAT_GRID.W >> 1, LL_H = SAT_GRID.H >> 1;
/** Por tipo (TIPOS): lluvia, nieve, aguanieve, graupel, hielo, engelante. */
export const BLANCO = [0, 255, 130, 200, 160, 0];
/** Un rayo del GLM: hora (ms), lon, lat y los lugares por donde se lo vio pasar, en orden (de a dos). */
export interface RayoForma { t: number; lon: number; lat: number; p: number[] }
/** Rayos de los minutos anteriores a una imagen. En `rayos`, cada uno: [décimas de segundo desde `desde`, y centésimas de grado: lon, lat, lon, lat…]. */
export interface Rayos3D { desde: number; hasta: number; rayos: number[][] }
export const PERFIL = 2;
export const PERFIL_W = Math.ceil((SAT_REGION.e - SAT_REGION.w) / PERFIL) + 1, PERFIL_H = Math.round((SAT_REGION.n - SAT_REGION.s) / PERFIL) + 1;
/** Celda de la altura medida (grados). */
export const NUB = 0.05;
export const NUB_W = Math.round((SAT_REGION.e - SAT_REGION.w) / NUB), NUB_H = Math.round((SAT_REGION.n - SAT_REGION.s) / NUB);
/** En la textura, 255 es esta altura (km). */
export const TECHO = 20;

const KM = 111.32, RAD = Math.PI / 180, BASE = 1.3, TAPA = 3.6;
const suave = (a: number, b: number, x: number) => { const f = Math.max(0, Math.min(1, (x - a) / (b - a))); return f * f * (3 - 2 * f); };

/** Altura del tope por lugar y código de temperatura: una tabla por punto del perfil. */
function alturas(perfil: number[]): Float32Array[] {
  return Array.from({ length: PERFIL_W * PERFIL_H }, (_, k) => {
    const [hTrop, tTrop, h20] = perfil.slice(k * 3, k * 3 + 3);
    return Float32Array.from({ length: 256 }, (_, c) => (c ? alto(satTemp(c), { hTrop, tTrop, h20 }) : 0.5));
  });
}
/** Distancia a los núcleos, en radios del más cercano (9: lejos). */
function aNucleos(ns: Mapa3D['cuadros'][number]['n'], W: number, H: number, paso: number): Float32Array {
  const o = new Float32Array(W * H).fill(9);
  for (const [lon, lat, r0] of ns) {
    const r = Math.max(12, r0), kx = KM * Math.cos(lat * RAD), cx = (lon - SAT_REGION.w) / paso - 0.5, cy = (SAT_REGION.n - lat) / paso - 0.5, R = r * 4, rx = R / kx / paso, ry = R / KM / paso;
    for (let y = Math.max(0, Math.ceil(cy - ry)); y <= Math.min(H - 1, cy + ry); y++)
      for (let x = Math.max(0, Math.ceil(cx - rx)); x <= Math.min(W - 1, cx + rx); x++) { const d = Math.hypot((x - cx) * paso * kx, (y - cy) * paso * KM) / r, k = y * W + x; if (d < o[k]) o[k] = d; }
  }
  return o;
}

/** Cuánto se agranda, solo para dibujar, lo que un tope alto sobresale o se hunde respecto de los ~45 km de alrededor. */
const RELIEVE = 1.5, RELIEVE_MAX = 3;
/** Las torres que asoman del yunque miden 1 o 2 km y a esta escala no se notarían. Los números de los carteles salen de lo medido. */
function resaltar(te: Float32Array, pi: Float32Array, cu: Float32Array, W: number, H: number, R: number) {
  // Promedio de un cuadrado, sumando lo que entra y restando lo que sale: tarda lo mismo con cualquier radio.
  const pasar = (a: Float32Array, n: number, m: number, dn: number, dm: number) => {
    const o = new Float32Array(a.length);
    for (let j = 0; j < m; j++) {
      let s = 0;
      for (let i = 0; i < R && i < n; i++) s += a[j * dm + i * dn];
      for (let i = 0; i < n; i++) { if (i + R < n) s += a[j * dm + (i + R) * dn]; if (i > R) s -= a[j * dm + (i - R - 1) * dn]; o[j * dm + i * dn] = s; }
    }
    return o;
  };
  const caja = (a: Float32Array) => pasar(pasar(a, W, H, 1, W), H, W, W, 1), peso = caja(cu), suma = caja(te.map((v, k) => v * cu[k]));
  for (let k = 0; k < te.length; k++) {
    if (te[k] < 6 || cu[k] < 0.05) continue;
    const d = (te[k] - suma[k] / Math.max(1e-3, peso[k])) * RELIEVE * suave(6, 9, te[k]) * suave(0.3, 0.9, cu[k]);
    te[k] = Math.max(pi[k] + 0.2, Math.min(TECHO - 0.8, te[k] + Math.max(-RELIEVE_MAX, Math.min(RELIEVE_MAX, d))));
  }
}

/** Una nube para nombrar. */
export interface Nombrada { tipo: NubeId; lon: number; lat: number; techo: number; piso: number; tau: number }
export interface Levantado {
  W: number;
  H: number;
  /** Por celda: techo, piso (de 0 a TECHO km), código de temperatura y cuánto hay de nube. */
  datos: Uint8Array;
  /** Tope de cada núcleo (km), sin suavizar. */
  topes: number[];
  nombres: Nombrada[];
}

/** `paso`: 1 con todo el detalle, 2 a la mitad. `med`: altura y espesor medidos (altCode, tauCode). */
export function levantar(cod: Uint8Array, paso: number, perfil: number[], ns: Mapa3D['cuadros'][number]['n'], med: { alto: Uint8Array; tau: Uint8Array } | null): Levantado {
  const st = SAT_STEP * paso, W = Math.round((SAT_REGION.e - SAT_REGION.w) / st), H = Math.round((SAT_REGION.n - SAT_REGION.s) / st), n = W * H;
  const tablas = alturas(perfil), cerca = aNucleos(ns, W, H, st), te = new Float32Array(n), pi = new Float32Array(n), cu = new Float32Array(n), crudo = new Float32Array(n);
  const frio = Float32Array.from({ length: 256 }, (_, c) => (c ? 1 - suave(245, 271, satTemp(c)) : 0)), taus = Float32Array.from({ length: 256 }, (_, c) => tauDe(c));
  for (let y = 0; y < H; y++) {
    const py = ((y + 0.5) * st) / PERFIL, pj = Math.min(PERFIL_H - 2, Math.floor(py)), fy = py - pj, my = ((y + 0.5) * st) / NUB - 0.5, mb = Math.floor(my), gy = my - mb;
    for (let x = 0; x < W; x++) {
      const i = y * W + x, px = ((x + 0.5) * st) / PERFIL, a = Math.floor(px), fx = px - a, q = pj * PERFIL_W + a, c = cod[i];
      const h0 = (tablas[q][c] * (1 - fx) + tablas[q + 1][c] * fx) * (1 - fy) + (tablas[q + PERFIL_W][c] * (1 - fx) + tablas[q + PERFIL_W + 1][c] * fx) * fy;
      let h = h0, f = frio[c], capa: number;
      if (med) {
        const mx = ((x + 0.5) * st) / NUB - 0.5, ma = Math.floor(mx), gx = mx - ma;
        let t = 0, w = 0;
        h = 0;
        for (let k = 0; k < 4; k++) {
          const u = Math.max(0, Math.min(NUB_W - 1, ma + (k & 1))), v = Math.max(0, Math.min(NUB_H - 1, mb + (k >> 1))), o = v * NUB_W + u, s = (k & 1 ? gx : 1 - gx) * (k > 1 ? gy : 1 - gy);
          if (!med.alto[o]) continue;
          h += (med.alto[o] / 10) * s; t += taus[med.tau[o]] * s; w += s;
        }
        if (w < 0.05) continue;
        h /= w; t /= w;
        // Con nube gruesa el infrarrojo da más detalle que la altura medida (cuadros de 10 km).
        if (h > 6 && t > TAPA) h = Math.max(h, h0);
        capa = Math.max(0.3, h - NUBE[tipoNube(h, t, cerca[i] > 8 ? Infinity : cerca[i])].grosor);
        f = w * (0.12 + 0.88 * suave(0, 5, t));
      } else {
        if (f < 0.004) continue;
        capa = Math.max(Math.min(BASE, h * 0.6), h - 0.6 - 2.2 * suave(4, 12, h));
      }
      // Cerca de los rayos la nube llega casi hasta el suelo. Hacia el borde se afina hasta cerrarse.
      const col = 1 - (med ? suave(0.4, 1.1, cerca[i]) : suave(0.3, 1, cerca[i])), piso = capa + (Math.min(BASE, h * 0.5, capa) - capa) * col, medio = piso + (h - piso) * 0.7, g = suave(0.04, 0.65, f);
      crudo[i] = f > 0.5 ? h : 0;
      te[i] = medio + (h - medio) * g; pi[i] = medio + (piso - medio) * g; cu[i] = f;
    }
  }
  resaltar(te, pi, cu, W, H, Math.round(45 / KM / st));
  const datos = new Uint8Array(n * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let w = 0, c = 0, h = 0, b = 0;
      for (let j = -1; j <= 1; j++) {
        const v = y + j < 0 ? 0 : y + j >= H ? H - 1 : y + j;
        for (let i = -1; i <= 1; i++) {
          const k = v * W + (x + i < 0 ? 0 : x + i >= W ? W - 1 : x + i), q = (i ? 1 : 2) * (j ? 1 : 2), z = q * cu[k];
          c += z; if (z) { h += z * te[k]; b += z * pi[k]; w += z; }
        }
      }
      const k = y * W + x, o = k * 4;
      datos[o + 2] = cod[k];
      if (!w) { datos[o] = datos[o + 1] = 13; continue; }
      datos[o] = Math.min(255, ((h / w) * 255) / TECHO + 0.5); datos[o + 1] = Math.min(255, ((b / w) * 255) / TECHO + 0.5); datos[o + 3] = (c / 16) * 255 + 0.5;
    }
  const topes = ns.map(([lon, lat, r]) => {
    const kx = KM * Math.cos(lat * RAD), cx = (lon - SAT_REGION.w) / st - 0.5, cy = (SAT_REGION.n - lat) / st - 0.5, R = Math.max(12, r), rx = R / kx / st, ry = R / KM / st;
    let m = 0;
    for (let y = Math.max(0, Math.ceil(cy - ry)); y <= Math.min(H - 1, cy + ry); y++) for (let x = Math.max(0, Math.ceil(cx - rx)); x <= Math.min(W - 1, cx + rx); x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) m = Math.max(m, crudo[y * W + x]);
    return m || 8;
  });
  return { W, H, datos, topes, nombres: med ? nombrar(med, ns) : [] };
}

/** Lado del cuadro donde se nombra una sola nube (celdas de NUB): 1,2°. */
const CUADRO = 24;
/** El tipo de nube que más hay en cada cuadro, puesto donde está más junto. Las tormentas van aparte, por sus núcleos. */
export function nombrar(med: { alto: Uint8Array; tau: Uint8Array }, ns: Mapa3D['cuadros'][number]['n']): Nombrada[] {
  const cerca = aNucleos(ns, NUB_W, NUB_H, NUB), out: Nombrada[] = [], tipo = (o: number) => (med.alto[o] ? tipoNube(med.alto[o] / 10, tauDe(med.tau[o]), cerca[o] > 8 ? Infinity : cerca[o]) : null);
  for (let J = 0; J + CUADRO <= NUB_H; J += CUADRO)
    for (let I = 0; I + CUADRO <= NUB_W; I += CUADRO) {
      const por = new Map<NubeId, number[]>();
      for (let j = J; j < J + CUADRO; j++) for (let i = I; i < I + CUADRO; i++) { const o = j * NUB_W + i, t = tipo(o); if (t && t !== 'cb') (por.get(t) ?? por.set(t, []).get(t)!).push(o); }
      const [id, os] = [...por].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
      if (!id || !os || os.length < 50) continue;
      const mx = os.reduce((s, o) => s + (o % NUB_W), 0) / os.length, my = os.reduce((s, o) => s + Math.floor(o / NUB_W), 0) / os.length, d = (o: number) => (o % NUB_W - mx) ** 2 + (Math.floor(o / NUB_W) - my) ** 2, o = os.reduce((m, q) => (d(q) < d(m) ? q : m)), h = med.alto[o] / 10;
      out.push({ tipo: id, lon: SAT_REGION.w + ((o % NUB_W) + 0.5) * NUB, lat: SAT_REGION.n - (Math.floor(o / NUB_W) + 0.5) * NUB, techo: h, piso: Math.max(0.2, h - NUBE[id].grosor), tau: tauDe(med.tau[o]) });
    }
  return out;
}
