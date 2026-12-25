/**
 * El dibujo de cada rayo. Por dónde pasó es dato (los lugares donde el GLM vio luz, cuadros de ~8 km); la forma quebrada, las ramas y la
 * altura son dibujo. El GLM no distingue los que tocan el suelo de los que van por la nube, así que ninguno se dibuja cayendo.
 */
export interface Tramo { a: [number, number, number]; b: [number, number, number]; /** Grosor (1: el canal). */ g: number; /** Cuándo se prende, de 0 a 1. */ k: number }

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
/** `p`: km (este, norte) por donde pasó; `h`: altura de la carga (km); `tope`: hasta dónde llega la nube. */
export function canal(p: [number, number][], h: number, tope: number, semilla: number): Tramo[] {
  const r = azar(semilla), out: Tramo[] = [], alto = p.map(() => Math.min(tope - 0.6, h + (r() - 0.35) * 2.6));
  const quebrar = (a: [number, number, number], b: [number, number, number], g: number, k0: number, k1: number, n: number, ramas: number) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (!n || l < 0.35) return void out.push({ a, b, g, k: k0 });
    const c = (x: number) => (r() - 0.5) * x * l * 0.34, m: [number, number, number] = [(a[0] + b[0]) / 2 + c(1), (a[1] + b[1]) / 2 + c(1), (a[2] + b[2]) / 2 + c(0.6)], km = (k0 + k1) / 2;
    quebrar(a, m, g, k0, km, n - 1, ramas);
    quebrar(m, b, g, km, k1, n - 1, ramas);
    if (ramas && l > 1.2 && r() < 0.42) { const s = 0.35 + r() * 0.4, d = (x: number, w: number) => m[x] + ((b[x] - a[x]) * 0.6 + (r() - 0.5) * l * w) * s; quebrar(m, [d(0, 1.6), d(1, 1.6), Math.min(tope - 0.3, Math.max(1.5, d(2, 0.9)))], g * 0.5, km, Math.min(1, km + 0.3), n - 1, ramas - 1); }
  };
  if (p.length === 1) {
    // Un solo lugar: el rayo entró en un cuadro del sensor. Va de una carga a la otra, casi derecho para arriba.
    const [x, y] = p[0], a = r() * 6.283, l = 1.5 + r() * 2;
    quebrar([x, y, Math.max(2, h - 1.6)], [x + Math.cos(a) * l, y + Math.sin(a) * l, Math.min(tope - 0.4, h + 2.6)], 1, 0, 1, 5, 2);
    return out;
  }
  const ts = arbol(p), cuando = p.map(() => 0);
  for (const [i, j] of ts) cuando[j] = cuando[i] + Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
  const fin = Math.max(...cuando) || 1;
  for (const [i, j] of ts) quebrar([...p[i], alto[i]], [...p[j], alto[j]], 1, cuando[i] / fin, cuando[j] / fin, 5, 1);
  return out;
}
