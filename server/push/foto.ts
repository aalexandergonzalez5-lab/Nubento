/**
 * La foto que va adentro de la notificación: lo que ve el satélite (temperatura del tope, GOES-19) alrededor de la
 * persona, su punto en azul y una flecha con hacia dónde va la tormenta. Sin textos: los pone la notificación.
 * Android y Chrome la muestran al desplegar el aviso; en iPhone no se ven imágenes y queda el texto.
 */
import { readFileSync } from 'node:fs';
import { irEnhanced, SAT_GRID, SAT_REGION, satTemp } from '../../shared/satelite.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { encodePngRgb } from '../png.ts';

const W = 720, H = 360;
const FONDO = [22, 35, 58];
const RAD = Math.PI / 180;

/** Límites de departamentos, como líneas finas para ubicarse (solo Argentina). Se leen la primera vez. */
let limites: { b: number[]; g: [number, number][][][] }[] | null = null;
const deptos = () => (limites ??= (JSON.parse(readFileSync(new URL('../data/departamentos.json', import.meta.url), 'utf8')) as { departamentos: { b: number[]; g: [number, number][][][] }[] }).departamentos);

export const enZona = (lon: number, lat: number) => lon > SAT_REGION.w && lon < SAT_REGION.e && lat > SAT_REGION.s && lat < SAT_REGION.n;

export function fotoAviso(ir: Uint8Array, lon: number, lat: number, s: Pick<SatStorm, 'lon' | 'lat' | 'motion'> | null): Buffer {
  const cos = Math.cos(lat * RAD);
  const dx = s ? (s.lon - lon) * 111.32 * cos : 0, dy = s ? (s.lat - lat) * 111.32 : 0;
  // Que entren la persona y la tormenta, con aire alrededor.
  const km = Math.min(700, Math.max(240, Math.abs(dx) * 1.7 + 80, (Math.abs(dy) * 1.7 + 80) * 2));
  const k = W / km, cx = lon + dx / 2 / (111.32 * cos), cy = lat + dy / 2 / 111.32;
  const X = (o: number) => W / 2 + (o - cx) * 111.32 * cos * k, Y = (a: number) => H / 2 - (a - cy) * 111.32 * k;
  const px = new Float32Array(W * H * 3);

  const G = SAT_GRID;
  const c = (i: number, j: number) => (i < 0 || j < 0 || i >= G.W || j >= G.H ? NaN : satTemp(ir[j * G.W + i]));
  for (let y = 0; y < H; y++) {
    const gy = (G.n - (cy + (H / 2 - y - 0.5) / k / 111.32)) / G.step - 0.5, j = Math.floor(gy), fy = gy - j;
    for (let x = 0; x < W; x++) {
      const gx = (cx + (x + 0.5 - W / 2) / k / (111.32 * cos) - G.w) / G.step - 0.5, i = Math.floor(gx), fx = gx - i;
      const t = (c(i, j) * (1 - fx) + c(i + 1, j) * fx) * (1 - fy) + (c(i, j + 1) * (1 - fx) + c(i + 1, j + 1) * fx) * fy;
      const q = Number.isFinite(t) ? irEnhanced(t - 273.15) : [0, 0, 0, 0], a = q[3] / 255, o = (y * W + x) * 3;
      for (let n = 0; n < 3; n++) px[o + n] = FONDO[n] * (1 - a) + q[n] * a;
    }
  }

  /** Pinta donde `d` (distancia al dibujo, en píxeles) es menor que 0, con borde suave. */
  const pintar = (x0: number, y0: number, x1: number, y1: number, d: (x: number, y: number) => number, col: number[], alfa = 1) => {
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.ceil(y1)); y++)
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(W - 1, Math.ceil(x1)); x++) {
        const a = Math.max(0, Math.min(1, 0.5 - d(x + 0.5, y + 0.5))) * alfa, o = (y * W + x) * 3;
        if (a) for (let n = 0; n < 3; n++) px[o + n] += (col[n] - px[o + n]) * a;
      }
  };
  const linea = (ax: number, ay: number, bx: number, by: number, ancho: number, col: number[], alfa = 1) => {
    const ux = bx - ax, uy = by - ay, l2 = ux * ux + uy * uy || 1, r = ancho / 2;
    pintar(Math.min(ax, bx) - r - 1, Math.min(ay, by) - r - 1, Math.max(ax, bx) + r + 1, Math.max(ay, by) + r + 1, (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / l2));
      return Math.hypot(x - ax - ux * t, y - ay - uy * t) - r;
    }, col, alfa);
  };
  const disco = (x: number, y: number, r: number, col: number[], alfa = 1) => pintar(x - r - 1, y - r - 1, x + r + 1, y + r + 1, (a, b) => Math.hypot(a - x, b - y) - r, col, alfa);

  const mlon = W / 2 / k / (111.32 * cos), mlat = H / 2 / k / 111.32;
  for (const d of deptos()) {
    if (d.b[0] > cx + mlon || d.b[2] < cx - mlon || d.b[1] > cy + mlat || d.b[3] < cy - mlat) continue;
    for (const pol of d.g) for (const anillo of pol) for (let i = 1; i < anillo.length; i++) linea(X(anillo[i - 1][0]), Y(anillo[i - 1][1]), X(anillo[i][0]), Y(anillo[i][1]), 1, [255, 255, 255], 0.22);
  }

  if (s) {
    const x = X(s.lon), y = Y(s.lat);
    if (s.motion && s.motion.kmh >= 10) {
      // Una hora de camino al paso de ahora (o lo que se vea bien).
      const l = Math.max(60, Math.min(260, s.motion.kmh * k)), a = s.motion.heading * RAD, ex = x + Math.sin(a) * l, ey = y - Math.cos(a) * l;
      const ala = (g: number): [number, number] => [ex - Math.sin(a + g) * 24, ey + Math.cos(a + g) * 24];
      for (const [w, col] of [[13, [11, 18, 32]], [7, [255, 255, 255]]] as const) {
        linea(x, y, ex, ey, w, [...col]);
        for (const g of [0.6, -0.6]) linea(ex, ey, ...ala(g), w, [...col]);
      }
    }
    disco(x, y, 13, [11, 18, 32]);
    disco(x, y, 10.5, [255, 255, 255]);
    disco(x, y, 7, [220, 38, 38]);
  }
  const x = X(lon), y = Y(lat);
  disco(x, y, 27, [59, 130, 246], 0.35);
  disco(x, y, 15, [255, 255, 255]);
  disco(x, y, 11, [29, 78, 216]);
  // De a 4 tonos: pesa la mitad y a la vista es igual.
  return encodePngRgb(W, H, Uint8Array.from(px, (v) => Math.min(255, Math.round(v / 4) * 4)));
}
