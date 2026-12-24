/**
 * Megarrayos en la animación: cada uno nace a su hora donde empezó y avanza por su recorrido, en el orden en que el satélite vio cada
 * pedazo de luz; después se queda un momento y se apaga. Duran unos segundos y en un video de horas no se verían: van en cámara lenta.
 * Lo mismo dibuja el mapa (en un lienzo encima) y el video.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { HUECO_KM, kmEntre, type LongFlashMark } from '../../shared/rayos.ts';

/** El largo; con «~» si la medida tiene dudas. */
export const kmTxt = (f: LongFlashMark) => `${f.junto || f.salto ? '~' : ''}${Math.round(f.km)} km`;

const QUIETO = 0.35, APAGA = 0.6, TONOS = 6;
/** Segundos en pantalla que tarda en recorrerse: más largo el que más duró. */
export const crece = (s: number) => Math.min(1.8, Math.max(0.9, s * 0.25));

interface Mega {
  t: number;
  km: number;
  cartel: string;
  crece: number;
  /** En el mundo (0 a 1), para no proyectar punto por punto en cada cuadro. */
  xs: Float64Array;
  ys: Float64Array;
  /** Uniones: del punto que se iluminó antes al de después, y entre qué momentos (0 a 1). */
  uniones: { i: number; j: number; a: number; b: number; tono: number; canal: boolean; hueco: boolean }[];
  ini: number;
  cx: number;
  cy: number;
  /** Segundo de pantalla en que nació (null: no está). */
  nace: number | null;
}

const mx = (lon: number) => (lon + 180) / 360;
const my = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
/** De blanco (empieza) a celeste y azul (termina), como al tocarlos. */
const color = (p: number) => {
  const [a, b, f] = p < 0.5 ? [[255, 255, 255], [103, 232, 249], p * 2] : [[103, 232, 249], [59, 130, 246], p * 2 - 1];
  return `rgb(${(a as number[]).map((v, i) => Math.round(v + ((b as number[])[i] - v) * (f as number))).join()})`;
};
const COLORES = Array.from({ length: TONOS }, (_, i) => color(i / (TONOS - 1)));

/** Las uniones que llevan de `ini` a los puntos más cercanos a `fines`. */
function camino(pts: [number, number, number][], edges: [number, number][], ini: number, fines: [number, number][]): Set<number> {
  const vec: { a: number; k: number }[][] = pts.map(() => []), viene = new Map<number, { de: number; k: number }>([[ini, { de: -1, k: -1 }]]), out = new Set<number>();
  for (const [p, q] of edges) vec[p].push({ a: q, k: p * 1000 + q }), vec[q].push({ a: p, k: p * 1000 + q });
  for (const cola = [ini]; cola.length; ) {
    const n = cola.shift()!;
    for (const v of vec[n]) if (!viene.has(v.a)) viene.set(v.a, { de: n, k: v.k }), cola.push(v.a);
  }
  for (const [x, y] of fines) {
    let n = pts.reduce((m, p, i) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(pts[m][0] - x, pts[m][1] - y) ? i : m), 0);
    for (let v = viene.get(n); v && v.de >= 0; v = viene.get(n)) out.add(v.k), (n = v.de);
  }
  return out;
}

/** El canal de un rayo: de donde empezó a cada extremo. Las uniones (i · 1000 + j) que no están son ramas. */
export function canalDe(f: LongFlashMark): Set<number> {
  const pts = f.pts ?? [];
  return camino(pts, f.edges ?? [], pts.reduce((m, p, i) => (p[2] < pts[m][2] ? i : m), 0), [f.a, f.b]);
}

export function preparar(f: LongFlashMark): Mega | null {
  const pts = f.pts ?? [];
  if (!pts.length || !f.edges?.length) return null;
  const dur = Math.max(0.001, ...pts.map((p) => p[2]));
  // El canal: de donde empezó a cada extremo. Lo demás son ramas y va más fino, así se sigue el recorrido.
  const ini = pts.reduce((m, p, i) => (p[2] < pts[m][2] ? i : m), 0), canal = canalDe(f);
  const uniones = f.edges.map(([p, q]) => {
    const [i, j] = pts[p][2] <= pts[q][2] ? [p, q] : [q, p], b = pts[j][2] / dur;
    // Dos pedazos que se vieron a la vez igual se unen de a poco: nada aparece de golpe.
    const largo = Math.max(0.05, b - pts[i][2] / dur), fin = Math.max(b, largo);
    return { i, j, a: fin - largo, b: fin, tono: Math.round(b * (TONOS - 1)), canal: canal.has(p * 1000 + q), hueco: kmEntre(pts[p], pts[q]) > HUECO_KM };
  });
  return { t: Date.parse(f.t), km: f.km, cartel: kmTxt(f), crece: crece(f.s), xs: Float64Array.from(pts, (p) => mx(p[0])), ys: Float64Array.from(pts, (p) => my(p[1])), uniones, ini, cx: mx(f.lon), cy: my(f.lat), nace: null };
}

/** Por dónde va una unión cuando el rayo va por `p` (0: no empezó; 1: entera). */
export const avance = (u: { a: number; b: number }, p: number) => (p >= u.b ? 1 : p <= u.a ? 0 : (p - u.a) / (u.b - u.a));

export class PintorMegas {
  private megas: Mega[];
  private antes = Infinity;
  constructor(flashes: LongFlashMark[], megaKm: number) {
    this.megas = flashes.filter((f) => f.km >= megaKm).map(preparar).filter((m) => m !== null).sort((a, b) => a.km - b.km);
  }

  /** La hora de la animación y el segundo de pantalla: nacen los que cayeron desde la vez anterior. ¿Hay algo para dibujar? */
  avanzar(t: number, s: number): boolean {
    let hay = false;
    const vuelve = t < this.antes;
    for (const m of this.megas) {
      if (vuelve) m.nace = null;
      else if (m.t > this.antes && m.t <= t) m.nace = s;
      if (m.nace !== null && s - m.nace > m.crece + QUIETO + APAGA) m.nace = null;
      hay ||= m.nace !== null;
    }
    this.antes = t;
    return hay;
  }

  /** Los que se ven en el segundo `s`. `r`: dónde está ese mapa en el lienzo; `k`: píxeles del lienzo por píxel del mapa. */
  pintar(g: CanvasRenderingContext2D, map: MlMap, s: number, r: { x: number; y: number; w: number; h: number }, k: number) {
    const vivos = this.megas.filter((m) => m.nace !== null);
    if (!vivos.length) return;
    // El mapa no gira ni se inclina: alcanza con una escala y un corrimiento.
    const c = map.getCenter(), q = map.project(c), z = map.getZoom(), e = 512 * 2 ** z * k, ox = r.x + q.x * k - mx(c.lng) * e, oy = r.y + q.y * k - my(c.lat) * e;
    const w0 = k * Math.min(1.5, Math.max(0.85, 0.85 + (z - 4) * 0.13)), carteles: { x: number; y: number; t: string; a: number }[] = [];
    g.save();
    g.beginPath();
    g.rect(r.x, r.y, r.w, r.h);
    g.clip();
    g.lineCap = g.lineJoin = 'round';
    for (const m of vivos) {
      const seg = s - m.nace!, p = Math.min(1, seg / m.crece), brillo = 1 - Math.min(1, Math.max(0, (seg - m.crece) / QUIETO)), a = 1 - Math.min(1, Math.max(0, (seg - m.crece - QUIETO) / APAGA));
      const w = w0 * (m.km >= 200 ? 1.25 : 1), todo = new Path2D(), ramas = new Path2D(), huecos = new Path2D(), tonos: (Path2D | undefined)[] = [], puntas: [number, number][] = [];
      for (const u of m.uniones) {
        const f = avance(u, p);
        if (!f) continue;
        const x0 = m.xs[u.i] * e + ox, y0 = m.ys[u.i] * e + oy, x1 = x0 + (m.xs[u.j] - m.xs[u.i]) * e * f, y1 = y0 + (m.ys[u.j] - m.ys[u.i]) * e * f;
        for (const c of u.hueco ? [huecos] : u.canal ? [todo, (tonos[u.tono] ??= new Path2D())] : [ramas]) c.moveTo(x0, y0), c.lineTo(x1, y1);
        if (f < 1 && u.canal) puntas.push([x1, y1]);
      }
      const trazo = (c: Path2D, color: string, ancho: number, alfa: number) => { g.strokeStyle = color; g.lineWidth = ancho * w; g.globalAlpha = alfa * a; g.stroke(c); };
      trazo(ramas, '#1e1b4b', 1.9, 0.3);
      trazo(ramas, '#bfe9ff', 0.9, 0.35 + 0.35 * brillo);
      if (brillo > 0) trazo(todo, '#93c5fd', 11, 0.28 * brillo), trazo(todo, '#93c5fd', 7, 0.35 * brillo);
      trazo(todo, '#1e1b4b', 5, 0.75);
      tonos.forEach((c, i) => c && trazo(c, COLORES[i], 3, 1));
      g.setLineDash([3 * w, 5 * w]);
      trazo(huecos, '#e0f2fe', 1.6, 0.85);
      g.setLineDash([]);
      const punto = (x: number, y: number, radio: number, alfa: number, col = '#fff') => { g.globalAlpha = alfa * a; g.fillStyle = col; g.beginPath(); g.arc(x, y, radio * w, 0, 7); g.fill(); };
      // Donde empezó: un destello que se abre.
      const x = m.xs[m.ini] * e + ox, y = m.ys[m.ini] * e + oy, d = Math.min(1, seg / 0.45);
      if (d < 1) punto(x, y, 5 + 16 * d, 0.6 * (1 - d));
      punto(x, y, 4.6, 0.9, '#1e1b4b');
      punto(x, y, 3.3, 1);
      for (const [px, py] of puntas) punto(px, py, 7, 0.35, '#93c5fd'), punto(px, py, 3, 1);
      if (p > 0.7) carteles.push({ x: m.cx * e + ox, y: m.cy * e + oy, t: m.cartel, a: a * Math.min(1, (p - 0.7) / 0.3) });
    }
    // Los largos, sin pisarse: primero el más grande.
    const px = 12.5 * w0, puestos: { x: number; y: number }[] = [];
    g.font = `700 ${px.toFixed(1)}px 'Archivo Variable', system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const c of carteles.reverse()) {
      if (puestos.some((o) => Math.abs(o.x - c.x) < px * 4.2 && Math.abs(o.y - c.y) < px * 1.4)) continue;
      puestos.push(c);
      g.globalAlpha = c.a;
      g.lineWidth = px * 0.3;
      g.strokeStyle = '#3b0764';
      g.strokeText(c.t, c.x, c.y);
      g.fillStyle = '#fff';
      g.fillText(c.t, c.x, c.y);
    }
    g.restore();
  }
}
