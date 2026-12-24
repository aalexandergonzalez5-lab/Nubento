/**
 * Desplazamiento de las nubes entre dos imágenes infrarrojas: flujo óptico de Lucas y Kanade (1981) por niveles, de lo grande a
 * lo chico (Bouguet 2000), mirando solo lo frío: el suelo que se calienta con el sol no «se mueve». shared/movimiento.ts.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import { MOV_H, MOV_U, MOV_W } from '../shared/movimiento.ts';
import { SAT_GRID } from '../shared/satelite.ts';

interface Plano { v: Float32Array; w: number; h: number }
/** Código de temperatura (satCode) desde el que cuenta como nube: ~12 °C. */
const TIBIO = 180;
/** Reducciones a la mitad antes de empezar (0,1°) y cuántos niveles más gruesos se usan. */
const NIVELES = 4, VUELTAS = 3, RADIO = 5;

const mitad = (p: Plano): Plano => {
  const w = p.w >> 1, h = p.h >> 1, v = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = 2 * j * p.w + 2 * i;
    v[j * w + i] = (p.v[k] + p.v[k + 1] + p.v[k + p.w] + p.v[k + p.w + 1]) / 4;
  }
  return { v, w, h };
};

/** Promedio en un cuadrado de 2r+1, dos pasadas (casi una campana). */
function borronear(a: Float32Array, w: number, h: number, r: number, pasadas = 2): Float32Array {
  const n = 2 * r + 1, t = new Float32Array(a.length);
  for (let k = 0; k < pasadas; k++) {
    for (let j = 0; j < h; j++) {
      const o = j * w;
      let s = a[o] * r;
      for (let i = 0; i < r; i++) s += a[o + Math.min(w - 1, i)];
      for (let i = 0; i < w; i++) {
        s += a[o + Math.min(w - 1, i + r)];
        t[o + i] = s / n;
        s -= a[o + Math.max(0, i - r)];
      }
    }
    for (let i = 0; i < w; i++) {
      let s = t[i] * r;
      for (let j = 0; j < r; j++) s += t[Math.min(h - 1, j) * w + i];
      for (let j = 0; j < h; j++) {
        s += t[Math.min(h - 1, j + r) * w + i];
        a[j * w + i] = s / n;
        s -= t[Math.max(0, j - r) * w + i];
      }
    }
  }
  return a;
}

function en(p: Plano, x: number, y: number): number {
  const cx = Math.min(p.w - 1.001, Math.max(0, x)), cy = Math.min(p.h - 1.001, Math.max(0, y)), i = cx | 0, j = cy | 0, fx = cx - i, fy = cy - j, k = j * p.w + i;
  return (p.v[k] * (1 - fx) + p.v[k + 1] * fx) * (1 - fy) + (p.v[k + p.w] * (1 - fx) + p.v[k + p.w + 1] * fx) * fy;
}

function base(g: Uint8Array): Plano {
  const v = new Float32Array(g.length);
  for (let k = 0; k < g.length; k++) v[k] = g[k] ? Math.max(0, TIBIO - g[k]) : 0;
  return mitad(mitad({ v, w: SAT_GRID.W, h: SAT_GRID.H }));
}

/** Corrimiento de `a` a `b`: MOV_W × MOV_H flechas (este, norte) en unidades de MOV_U, de norte a sur. */
export function movimiento(a: Uint8Array, b: Uint8Array): Int8Array {
  const A = [base(a)], B = [base(b)];
  for (let n = 1; n < NIVELES; n++) (A.push(mitad(A[n - 1])), B.push(mitad(B[n - 1])));
  let U: Plano | null = null, V: Plano | null = null;
  for (let n = NIVELES - 1; n >= 0; n--) {
    const p = A[n], q = B[n], { w, h } = p, N = w * h, u = new Float32Array(N), v = new Float32Array(N);
    if (U && V) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      u[j * w + i] = 2 * en(U, (i - 0.5) / 2, (j - 0.5) / 2);
      v[j * w + i] = 2 * en(V, (i - 0.5) / 2, (j - 0.5) / 2);
    }
    for (let k = 0; k < VUELTAS; k++) {
      const m = new Float32Array(N), d = new Float32Array(N);
      // Las dos imágenes llevadas a mitad de camino: así da lo mismo de cuál se parte.
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const c = j * w + i, x = en(p, i - u[c] / 2, j - v[c] / 2), y = en(q, i + u[c] / 2, j + v[c] / 2);
        m[c] = (x + y) / 2;
        d[c] = y - x;
      }
      const xx = new Float32Array(N), xy = new Float32Array(N), yy = new Float32Array(N), xt = new Float32Array(N), yt = new Float32Array(N);
      for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
        const c = j * w + i, gx = (m[c + 1] - m[c - 1]) / 2, gy = (m[c + w] - m[c - w]) / 2;
        xx[c] = gx * gx; xy[c] = gx * gy; yy[c] = gy * gy; xt[c] = gx * d[c]; yt[c] = gy * d[c];
      }
      for (const z of [xx, xy, yy, xt, yt]) borronear(z, w, h, RADIO);
      for (let c = 0; c < N; c++) {
        // El sumando frena donde no hay textura (cielo despejado, nube lisa): ahí queda lo del nivel anterior.
        const s = 4 + 0.02 * (xx[c] + yy[c]), e = xx[c] + s, f = yy[c] + s, det = e * f - xy[c] * xy[c];
        u[c] -= Math.max(-1, Math.min(1, (f * xt[c] - xy[c] * yt[c]) / det));
        v[c] -= Math.max(-1, Math.min(1, (e * yt[c] - xy[c] * xt[c]) / det));
      }
      borronear(u, w, h, 1);
      borronear(v, w, h, 1);
    }
    U = { v: u, w, h };
    V = { v: v, w, h };
  }
  const out = new Int8Array(MOV_W * MOV_H * 2), u = borronear(U!.v, U!.w, U!.h, 1), v = borronear(V!.v, V!.w, V!.h, 1), R = U!.w / MOV_W, grados = 4 * SAT_GRID.step / MOV_U;
  const PU = { ...U!, v: u }, PV = { ...V!, v }, lim = (x: number) => Math.max(-127, Math.min(127, Math.round(x)));
  for (let j = 0; j < MOV_H; j++) for (let i = 0; i < MOV_W; i++) {
    const x = (i + 0.5) * R - 0.5, y = (j + 0.5) * R - 0.5, k = 2 * (j * MOV_W + i);
    out[k] = lim(en(PU, x, y) * grados);
    out[k + 1] = lim(-en(PV, x, y) * grados);
  }
  return out;
}

/** Los ya calculados, comprimidos (~15 KB cada uno): se olvidan junto con las imágenes, a las 24 h. */
export class Movimientos {
  private hechos = new Map<string, Buffer>();
  private sat: { guardadas(): { id: string; t: number }[]; irFrame(id: string): { ir: Uint8Array } | null };
  constructor(sat: Movimientos['sat']) {
    this.sat = sat;
  }
  private abierto: { z: Buffer; m: Int8Array } | null = null;
  /** Lo mismo que `entre`, sin comprimir. */
  ver(a: number, b: number): Int8Array | null {
    const z = this.entre(a, b);
    if (z && this.abierto?.z !== z) this.abierto = { z, m: new Int8Array(gunzipSync(z)) };
    return z && this.abierto!.m;
  }
  /** Entre las imágenes de esas horas (ms). null: falta alguna. */
  entre(a: number, b: number): Buffer | null {
    const gs = this.sat.guardadas(), de = (t: number) => gs.reduce<{ id: string; t: number } | null>((m, g) => (Math.abs(g.t - t) < Math.min(6 * 60_000, m ? Math.abs(m.t - t) : Infinity) ? g : m), null);
    const x = de(a), y = de(b);
    if (!x || !y || x.id === y.id) return null;
    const k = `${x.id}-${y.id}`, ya = this.hechos.get(k);
    if (ya) return ya;
    const p = this.sat.irFrame(x.id), q = this.sat.irFrame(y.id);
    if (!p || !q) return null;
    const ids = new Set(gs.map((g) => g.id));
    for (const h of this.hechos.keys()) if (!h.split('-').every((id) => ids.has(id))) this.hechos.delete(h);
    const z = gzipSync(movimiento(p.ir, q.ir));
    this.hechos.set(k, z);
    return z;
  }
}
