/**
 * El dibujo de cada rayo. Por dónde pasó es dato (los lugares donde el GLM vio luz, cuadros de ~8 km); la forma quebrada, las ramas y la
 * altura son dibujo. El GLM no distingue los que tocan el suelo de los que van por la nube, así que ninguno se dibuja cayendo.
 * Un rayo común es un trazo simple; un megarrayo recorre su camino de verdad, en el orden en que se fue prendiendo.
 */
import { HUECO_KM, kmEntre, type LongFlashMark } from '../../shared/rayos.ts';
import { canalDe } from '../capas/megas-anim.ts';

type P3 = [number, number, number];
export interface Tramo { a: P3; b: P3; /** Grosor (1: el canal). */ g: number; /** Cuándo se prende, de 0 a 1. */ k: number; /** 0: rayo común; de 1 a 2: megarrayo, de donde empezó a donde terminó. */ tono: number }

const KM = 111.32, RAD = Math.PI / 180;
/** Números al azar que para el mismo rayo dan siempre lo mismo. */
export const azar = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
/** Une los lugares de más cercano en más cercano: un rayo es un árbol, no una línea que va y viene. Devuelve de a dos (desde, hasta). */
export function arbol(p: [number, number][]): [number, number][] {
  const out: [number, number][] = [], en = [0], faltan = new Set(p.keys());
  faltan.delete(0);
  while (faltan.size) {
    let m = Infinity, a = 0, b = 0;
    for (const j of faltan) for (const i of en) { const d = Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]); if (d < m) (m = d), (a = i), (b = j); }
    out.push([a, b]);
    en.push(b);
    faltan.delete(b);
  }
  return out;
}
/** Parte un tramo recto en pedazos torcidos, con `ramas` niveles de ramitas. */
function quebrar(out: Tramo[], r: () => number, tope: number, a: P3, b: P3, x: { g: number; k0: number; k1: number; n: number; ramas: number; tono: number }) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  if (!x.n || l < 0.35) return void out.push({ a, b, g: x.g, k: x.k0, tono: x.tono });
  const c = (e: number) => (r() - 0.5) * e * l * 0.34, km = (x.k0 + x.k1) / 2, m: P3 = [(a[0] + b[0]) / 2 + c(1), (a[1] + b[1]) / 2 + c(1), Math.max(1.2, Math.min(tope - 0.2, (a[2] + b[2]) / 2 + c(0.6)))];
  quebrar(out, r, tope, a, m, { ...x, k1: km, n: x.n - 1 });
  quebrar(out, r, tope, m, b, { ...x, k0: km, n: x.n - 1 });
  if (x.ramas && l > 1.2 && r() < 0.42) {
    const s = 0.35 + r() * 0.4, d = (e: 0 | 1 | 2, w: number) => m[e] + ((b[e] - a[e]) * 0.6 + (r() - 0.5) * l * w) * s;
    quebrar(out, r, tope, m, [d(0, 1.6), d(1, 1.6), Math.min(tope - 0.3, Math.max(1.5, d(2, 0.9)))], { ...x, g: x.g * 0.5, k0: km, k1: Math.min(1, km + 0.3), n: x.n - 1, ramas: x.ramas - 1 });
  }
}
/** Un rayo común. `p`: km (este, norte) por donde pasó; `h`: altura de la carga (km); `tope`: hasta dónde llega la nube. */
export function canal(p: [number, number][], h: number, tope: number, semilla: number): Tramo[] {
  const r = azar(semilla), out: Tramo[] = [], base = { g: 0.75, n: 4, ramas: 0, tono: 0 };
  if (p.length === 1) {
    // Un solo lugar: el rayo entró en un cuadro del sensor. Va de una carga a la otra, casi derecho para arriba.
    const [x, y] = p[0], a = r() * 6.283, l = 1.5 + r() * 2;
    quebrar(out, r, tope, [x, y, Math.max(2, h - 1.8)], [x + Math.cos(a) * l, y + Math.sin(a) * l, Math.min(tope - 0.4, h + 2.6)], { ...base, k0: 0, k1: 1 });
    return out;
  }
  const alto = p.map(() => Math.min(tope - 0.6, h + (r() - 0.35) * 2.2)), ts = arbol(p), cuando = p.map(() => 0);
  for (const [i, j] of ts) cuando[j] = cuando[i] + Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
  const fin = Math.max(...cuando) || 1;
  for (const [i, j] of ts) quebrar(out, r, tope, [...p[i], alto[i]], [...p[j], alto[j]], { ...base, k0: cuando[i] / fin, k1: cuando[j] / fin });
  return out;
}

/** Un megarrayo, en km desde su centro. `lugar`: altura de la carga y tope de la nube en cada punto. */
export function mega(f: LongFlashMark, lugar: (lon: number, lat: number) => { h: number; tope: number }): Tramo[] {
  const pts = f.pts ?? [], out: Tramo[] = [], r = azar(Math.round(Date.parse(f.t) / 100) % 1e6), dur = Math.max(0.001, ...pts.map((p) => p[2])), tronco = canalDe(f), kx = KM * Math.cos(f.lat * RAD);
  const q = pts.map(([lon, lat]): { p: P3; tope: number } => { const { h, tope } = lugar(lon, lat); return { p: [(lon - f.lon) * kx, (lat - f.lat) * KM, Math.max(2, Math.min(tope - 0.6, Math.max(h, tope * 0.6) + (r() - 0.4) * 1.6))], tope }; });
  for (const [x, y] of f.edges ?? []) {
    const [i, j] = pts[x][2] <= pts[y][2] ? [x, y] : [y, x], k0 = pts[i][2] / dur, k1 = Math.max(k0 + 0.04, pts[j][2] / dur), es = tronco.has(x * 1000 + y);
    // Donde el satélite no vio luz va un hilo fino y derecho: ahí el camino se supone.
    const hueco = kmEntre(pts[i], pts[j]) > HUECO_KM;
    quebrar(out, r, Math.max(q[i].tope, q[j].tope), q[i].p, q[j].p, { g: hueco ? 0.35 : es ? 2.3 : 0.8, k0, k1: Math.min(1, k1), n: hueco ? 1 : 4, ramas: es && !hueco ? 1 : 0, tono: 1 + (k0 + k1) / 2 });
  }
  return out;
}
