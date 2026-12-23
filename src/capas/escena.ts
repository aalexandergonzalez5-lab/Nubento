/**
 * Imágenes de referencia de cada capa: la MISMA tormenta vista por cada una. Es una celda real del GOES-19 (22/12/2026,
 * 14:50, Mato Grosso do Sul): nubes, temperatura, vapor, lluvia estimada y rayos. Encima, los símbolos de cada capa
 * (granizo, flechas…) son dibujos de ejemplo. Los valores están recortados de antes (escena/*.webp, un campo por canal;
 * scripts/escena-satelite.ts) y acá solo se pintan, con la paleta que cada uno eligió. Se bajan al abrir el menú.
 */
import { FRENTE_COLOR } from '../../shared/sinoptica.ts';
import { CAMPOS as NIVELES, colorCampo, type CampoId } from '../../shared/campos.ts';
import { capeColor, CAPE_MIN } from '../../shared/inestabilidad.ts';
import { irColor, irEnhanced } from '../../shared/satelite.ts';
import { LARGO_COLORS } from './largos-layer.ts';
import { colorDe, type Palette } from './paletas.ts';
import { AGE_CLASSES, DENS_CLASSES } from './rayos.ts';
import { RAYOS } from './escena/rayos.ts';

export type Capa = 'cViento' | 'cCape' | 'cCizalla' | 'cTemp850' | 'cAlt500' | 'cRocio' | 'cAgua' | 'cGiro' | 'sinoptica' | 'sinIsobaras' | 'sinChorro' | 'lluvia' | 'acum1' | 'acum3' | 'acum24' | 'foto' | 'color' | 'combo' | 'vapor' | 'capeSat' | 'rayos' | 'rayosDensidad' | 'megarrayos' | 'tormentasSat' | 'nowcast' | 'alertas' | 'granizo' | 'rafagas' | 'intensa' | 'supercelda' | 'tornado' | 'altura';
type Tema = 'claro' | 'oscuro';

const W = 798, H = 498;
/** Lo que se ve de la escena (sin los nombres cortados del borde) y el recorte de las miniaturas, sobre la tormenta. */
const FULL = [0, 22, 712, 445] as const;
const MINI = [68, 62, 360, 225] as const;
/** Píxeles por grado (longitud y latitud) a 19° S. */
const GRADO = 165;
/** Centro de la tormenta y borde de su nube fría, como los sigue el servidor. */
const NUCLEO = [265, 224] as const;
const BORDE = [[152, 124], [160, 154], [189, 229], [226, 268], [255, 272], [271, 272], [300, 259], [358, 229], [370, 216], [358, 189], [304, 141], [251, 106], [230, 98], [201, 98], [172, 111]];

// ---------- archivos ----------
const ARCHIVOS = {
  a: new URL('./escena/campos-a.webp', import.meta.url).href,
  b: new URL('./escena/campos-b.webp', import.meta.url).href,
};
const FONDOS: Record<Tema, [string, string]> = {
  claro: [new URL('./escena/mapa-claro.webp', import.meta.url).href, new URL('./escena/nombres-claro.webp', import.meta.url).href],
  oscuro: [new URL('./escena/mapa-oscuro.webp', import.meta.url).href, new URL('./escena/nombres-oscuro.webp', import.meta.url).href],
};
/** Campo → archivo, canal y rango. */
const CAMPOS = {
  lluvia: ['a', 0, -1, 2], acum: ['a', 1, -1, 2], vapor: ['a', 2, -90, 10],
  ir: ['b', 0, -90, 30], foto: ['b', 1, 0, 1],
} as const;
type Campo = keyof typeof CAMPOS;

const archivos = new Map<string, Promise<HTMLImageElement>>();
function bajar(url: string): Promise<HTMLImageElement> {
  let p = archivos.get(url);
  if (!p) {
    p = new Promise((ok, mal) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => mal(new Error('No se pudo cargar la imagen de ejemplo'));
      im.src = url;
    });
    p.catch(() => archivos.delete(url));
    archivos.set(url, p);
  }
  return p;
}
const datos = new Map<string, Uint8ClampedArray>();
async function campo(c: Campo): Promise<Uint8ClampedArray> {
  const f = CAMPOS[c][0];
  let d = datos.get(f);
  if (!d) {
    const g = lienzo(W, H);
    g.drawImage(await bajar(ARCHIVOS[f]), 0, 0);
    d = g.getImageData(0, 0, W, H).data;
    datos.set(f, d);
  }
  return d;
}

function lienzo(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: false })!;
}

// ---------- pintado ----------
type Color = readonly number[] | null;

/** Pinta un campo entero con una función valor → color (se evalúa una vez por cada uno de los 255 valores). */
async function pintar(g: CanvasRenderingContext2D, c: Campo, color: (v: number) => Color, alfa = 1) {
  const [, canal, lo, hi] = CAMPOS[c];
  const src = await campo(c);
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 1; i < 256; i++) {
    const k = color(lo + ((i - 1) / 254) * (hi - lo));
    if (k) lut.set([k[0], k[1], k[2], k[3] ?? 255], i * 4);
  }
  const im = new ImageData(W, H);
  for (let i = 0; i < src.length; i += 4) {
    const k = src[i + canal] * 4;
    im.data[i] = lut[k];
    im.data[i + 1] = lut[k + 1];
    im.data[i + 2] = lut[k + 2];
    im.data[i + 3] = lut[k + 3];
  }
  poner(g, im, alfa);
}
function poner(g: CanvasRenderingContext2D, im: ImageData, alfa: number) {
  const t = lienzo(W, H);
  t.putImageData(im, 0, 0);
  g.globalAlpha = alfa;
  g.drawImage(t.canvas, 0, 0);
  g.globalAlpha = 1;
}

const con = (pal: Palette | null, f: (v: number) => number = (v) => v) => (v: number): Color => (pal ? colorDe(pal, f(v)) : null);
/** La lluvia está guardada como logaritmo de los mm. */
const mm = (k: number) => (v: number) => k * 10 ** v;

/** Lluvia por satélite: cuadros de ~2-4 km, más gruesa que la real. Sobre las nubes apagadas. */
async function lluvia(g: CanvasRenderingContext2D, c: 'lluvia' | 'acum', color: (v: number) => Color) {
  const t = lienzo(W, H), b = lienzo(Math.round(W / 7), Math.round(H / 7));
  await pintar(t, c, color);
  b.imageSmoothingQuality = 'high';
  b.drawImage(t.canvas, 0, 0, b.canvas.width, b.canvas.height);
  await foto(g, 0.5);
  g.globalAlpha = 0.88;
  g.drawImage(b.canvas, 0, 0, W, H);
  g.globalAlpha = 1;
}

/** Opacidad de la nube según su brillo: la misma que en el mapa. */
const nube = (b: number) => Math.max(0, Math.min(1, (b / 255 - 0.36) / 0.42));

async function foto(g: CanvasRenderingContext2D, alfa = 1) {
  const s = await campo('foto');
  const im = new ImageData(W, H);
  for (let i = 0; i < s.length; i += 4) {
    // Más contraste en lo blanco: se ve la textura del tope.
    const b = 255 * Math.max(0, Math.min(1, (s[i + 1] / 255 - 0.3) / 0.6)) ** 1.6;
    im.data[i] = b;
    im.data[i + 1] = Math.min(255, b + 2);
    im.data[i + 2] = Math.min(255, b + 6);
    im.data[i + 3] = nube(s[i + 1]) * 240;
  }
  poner(g, im, alfa);
}

/** Azar fijo: siempre el mismo dibujo. */
function azar(n: number) {
  let s = n;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
/** Nubes con el color de los topes fríos encima, para los símbolos de «Severo». */
async function sandwich(g: CanvasRenderingContext2D) {
  await foto(g);
  await pintar(g, 'ir', (c) => (c > -38 ? null : [...irEnhanced(c).slice(0, 3), 255 * Math.min(1, (-38 - c) / 8)]), 0.78);
}
/** La foto con los colores de la temperatura, como en el mapa (pintarFoto). */
async function combo(g: CanvasRenderingContext2D, pal: Palette | null) {
  await foto(g);
  const s = await campo('ir'), im = new ImageData(W, H), color = con(pal);
  for (let i = 0; i < s.length; i += 4) {
    const t = -90 + ((s[i] - 1) / 254) * 120, a = Math.max(0, Math.min(1, (-28 - t) / 12)), c = a ? color(t) : null;
    if (!c) continue;
    const luz = 0.5 + 0.62 * Math.max(0, Math.min(1, (s[i + 1] / 255 - 0.3) / 0.62)) ** 1.35;
    im.data.set([c[0] * luz, c[1] * luz, c[2] * luz, a * 255], i);
  }
  poner(g, im, 1);
}
/** Líneas blancas con sombra suave: se leen sobre cualquier color y no quedan como calcomanía. */
function trazo(g: CanvasRenderingContext2D, ancho: number, dibujo: () => void) {
  g.save();
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = ancho;
  g.strokeStyle = g.fillStyle = '#fff';
  g.shadowColor = 'rgba(4,10,28,.85)';
  g.shadowBlur = 16;
  g.shadowOffsetY = 3;
  dibujo();
  g.restore();
}
function bolt(g: CanvasRenderingContext2D, x: number, y: number, color: string, k: number) {
  g.save();
  g.translate(x - 8 * k, y - 11 * k);
  g.scale(k, k);
  g.fillStyle = color;
  g.strokeStyle = '#111827';
  g.lineWidth = 2;
  g.lineJoin = 'round';
  const p = new Path2D('M10 1L2 12.5h5.5L5 21l9-12.5H8.5z');
  g.stroke(p);
  g.fill(p);
  g.restore();
}
function curva(g: CanvasRenderingContext2D, ps: number[][], cerrada = false) {
  g.beginPath();
  if (cerrada) {
    const m = (i: number) => [(ps[i][0] + ps[(i + 1) % ps.length][0]) / 2, (ps[i][1] + ps[(i + 1) % ps.length][1]) / 2];
    g.moveTo(m(0)[0], m(0)[1]);
    for (let i = 1; i <= ps.length; i++) g.quadraticCurveTo(ps[i % ps.length][0], ps[i % ps.length][1], m(i % ps.length)[0], m(i % ps.length)[1]);
    g.closePath();
  } else ps.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
}
/** Dibujos que van por encima de los nombres del mapa (símbolos y líneas), y los campos que van por debajo. */
async function capa(g: CanvasRenderingContext2D, id: Capa, pal: Palette | null): Promise<(() => void) | void> {
  switch (id) {
    case 'lluvia': return lluvia(g, 'lluvia', con(pal, mm(1)));
    case 'acum1': return lluvia(g, 'acum', con(pal, mm(0.4)));
    case 'acum3': return lluvia(g, 'acum', con(pal, mm(1)));
    case 'acum24': return lluvia(g, 'acum', con(pal, mm(2.2)));
    case 'foto': return foto(g);
    case 'color': return pintar(g, 'ir', con(pal), 0.95);
    case 'combo': return combo(g, pal);
    case 'vapor': return pintar(g, 'vapor', con(pal), 0.95);
    case 'capeSat': {
      // Energía del aire: más al norte y al oeste. Donde hay nubes el satélite no la puede medir.
      const s = await campo('ir');
      const im = new ImageData(W, H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (s[i] < 160) continue;
          const j = 3300 - y * 4.6 - x * 0.9 + 420 * Math.sin(x / 95 + y / 60) + 260 * Math.sin(y / 37 - x / 70);
          if (j < CAPE_MIN) continue;
          im.data.set(capeColor(j), i);
          im.data[i + 3] = 215;
        }
      poner(g, im, 0.9);
      return foto(g, 0.55);
    }
    case 'rayos':
      await foto(g, 0.75);
      return () => {
        for (const [x, y, m] of RAYOS.filter((_, i) => i % 3 === 0).sort((a, b) => b[2] - a[2])) bolt(g, x, y, (AGE_CLASSES.find((c) => m * 0.75 < c.max) ?? AGE_CLASSES[AGE_CLASSES.length - 1]).color, m < 4 ? 1.5 : 1.2);
      };
    case 'rayosDensidad': {
      await foto(g, 0.5);
      const n = new Map<string, number>();
      const cx = 0.1 * GRADO, cy = cx;
      for (const [x, y] of RAYOS) n.set(`${Math.floor(x / cx)},${Math.floor(y / cy)}`, (n.get(`${Math.floor(x / cx)},${Math.floor(y / cy)}`) ?? 0) + 1);
      g.globalAlpha = 0.82;
      for (const [k, v] of n) {
        const [i, j] = k.split(',').map(Number);
        g.fillStyle = DENS_CLASSES.reduce((a, c) => (v * 2.2 >= c.min ? c.color : a), DENS_CLASSES[0].color as string);
        g.fillRect(i * cx, j * cy, cx - 1, cy - 1);
      }
      g.globalAlpha = 1;
      return;
    }
    case 'cViento': case 'cCape': case 'cCizalla': case 'cTemp850': case 'cAlt500': case 'cRocio': case 'cAgua': case 'cGiro': {
      // Un campo inventado con los colores de verdad: es un dibujo de ejemplo.
      const c = ({ cViento: 'v850', cCape: 'cape', cCizalla: 'cizalla', cTemp850: 'temp850', cAlt500: 'alt500', cRocio: 'rocio', cAgua: 'agua', cGiro: 'giro' } as Record<string, CampoId>)[id], e = NIVELES[c].escala;
      const lo = e[0][0], hi = e[e.length - 1][0], im = new ImageData(W, H);
      const onda = (x: number, y: number) => y + 70 * Math.sin(x / 120), giro = (x: number, y: number) => Math.exp(-(((x - 230) / 120) ** 2) - ((y - 170) / 70) ** 2) + 0.55 * Math.exp(-(((x - 420) / 90) ** 2) - ((y - 290) / 60) ** 2);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const o = onda(x, y), f = c === 'giro' ? giro(x, y) : c === 'temp850' || c === 'alt500' ? 1.05 - (o - 40) / 330 : Math.exp(-(((o - 185) / 105) ** 2)) * (0.72 + 0.28 * Math.sin(x / 75));
        im.data.set(colorCampo(e, lo + (hi - lo) * Math.max(0, Math.min(1, f))), (y * W + x) * 4);
      }
      poner(g, im, 1);
      return () => {
        g.lineCap = g.lineJoin = 'round';
        if (c === 'alt500' || c === 'giro') for (let k = 0; k < 6; k++) {
          curva(g, Array.from({ length: 30 }, (_, i) => [i * 28, 40 + k * 62 - 70 * Math.sin((i * 28) / 120)]));
          g.lineWidth = 5;
          g.strokeStyle = 'rgba(248,250,252,.9)';
          g.stroke();
        }
        if (c === 'v850' || c === 'cizalla') for (let y = 100; y < 300; y += 62) for (let x = 100; x < 440; x += 76) {
          g.save();
          g.translate(x, y);
          g.rotate(Math.atan(-(70 / 120) * Math.cos(x / 120)));
          for (const [ancho, color] of [[15, 'rgba(15,23,42,.85)'], [7, c === 'v850' ? '#facc15' : '#f1f5f9']] as const) {
            g.beginPath();
            g.moveTo(-22, 0); g.lineTo(20, 0); g.moveTo(8, -12); g.lineTo(21, 0); g.lineTo(8, 12);
            g.lineWidth = ancho;
            g.strokeStyle = color;
            g.stroke();
          }
          g.restore();
        }
      };
    }
    case 'sinoptica':
    case 'sinIsobaras':
    case 'sinChorro':
      await foto(g, 0.6);
      return () => {
        // Un frente y sus símbolos, isobaras o el chorro: dibujos de ejemplo.
        const linea = (y0: number, amp: number) => Array.from({ length: 13 }, (_, i) => [i * 66 - 10, y0 - amp * Math.sin(i / 4.2) + i * 6]);
        g.lineCap = g.lineJoin = 'round';
        if (id === 'sinChorro') {
          const banda = linea(262, 62);
          for (const [ancho, c] of [[230, 'rgba(124,58,237,.34)'], [165, 'rgba(192,38,211,.42)'], [105, 'rgba(244,63,94,.5)'], [48, 'rgba(251,146,60,.62)']] as const) {
            curva(g, banda);
            g.lineWidth = ancho;
            g.strokeStyle = c;
            g.stroke();
          }
          for (const k of [-84, -42, 0, 42, 84]) for (const [mas, c] of [[8, 'rgba(15,23,42,.45)'], [0, '#f8fafc']] as const) {
            curva(g, banda.map(([x, y]) => [x, y + k]));
            g.lineWidth = 11 - Math.abs(k) / 12 + mas;
            g.strokeStyle = c;
            g.stroke();
          }
          return;
        }
        if (id === 'sinIsobaras') {
          for (let k = -2; k < 6; k++) {
            curva(g, linea(110 + k * 62, 80));
            g.lineWidth = 5;
            g.strokeStyle = '#f1f5f9';
            g.stroke();
          }
          return;
        }
        const f = linea(290, 80);
        for (const [ancho, c] of [[15, 'rgba(15,23,42,.8)'], [8, FRENTE_COLOR.frio]] as const) {
          curva(g, f);
          g.lineWidth = ancho;
          g.strokeStyle = c;
          g.stroke();
        }
        g.fillStyle = FRENTE_COLOR.frio;
        for (let i = 1; i < f.length - 1; i++) {
          const a = Math.atan2(f[i + 1][1] - f[i - 1][1], f[i + 1][0] - f[i - 1][0]);
          g.save();
          g.translate(f[i][0], f[i][1]);
          g.rotate(a);
          g.beginPath();
          g.moveTo(-20, 0);
          g.lineTo(0, -32);
          g.lineTo(20, 0);
          g.fill();
          g.restore();
        }
      };
    case 'megarrayos':
      await foto(g, 0.6);
      return () => {
        const r = azar(5);
        const ps: number[][] = [];
        for (let i = 0; i <= 26; i++) ps.push([95 + i * 21.5 + (r() - 0.5) * 16, 150 + 60 * Math.sin(i / 6) + i * 4.4 + (r() - 0.5) * 26]);
        const ramas = [6, 11, 15, 20].map((i, q) => {
          const b = [ps[i]];
          for (let k = 1; k < 6; k++) b.push([ps[i][0] + k * 15 + (r() - 0.5) * 12, ps[i][1] + (q % 2 ? 1 : -1) * k * 13 + (r() - 0.5) * 14]);
          return b;
        });
        const gr = g.createLinearGradient(95, 0, 655, 0);
        LARGO_COLORS.forEach((c, i) => gr.addColorStop(i / 2, c));
        g.lineCap = g.lineJoin = 'round';
        for (const [ancho, color, al] of [[17, '#0b1d4d', 0.55], [9, '#60a5fa', 0.6], [4.5, '', 1]] as const) {
          g.globalAlpha = al;
          g.lineWidth = ancho;
          g.strokeStyle = color || gr;
          for (const b of [ps, ...ramas]) {
            if (b !== ps) g.lineWidth = ancho * 0.55;
            curva(g, b);
            g.stroke();
          }
        }
        g.globalAlpha = 1;
      };
    case 'tormentasSat':
      await pintar(g, 'ir', irColor, 0.9);
      return () => {
        curva(g, BORDE, true);
        g.fillStyle = 'rgba(239,68,68,.16)';
        g.fill();
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(11,18,32,.75)';
        g.stroke();
        g.lineWidth = 4.5;
        g.strokeStyle = '#ef4444';
        g.stroke();
        for (const [x, y] of RAYOS.filter((r, i) => i % 9 === 0 && Math.hypot(r[0] - NUCLEO[0], r[1] - NUCLEO[1]) > 34)) bolt(g, x, y, '#fde047', 1.1);
        g.beginPath();
        g.arc(NUCLEO[0], NUCLEO[1], 24, 0, 7);
        g.fillStyle = '#ef4444';
        g.fill();
        g.lineWidth = 4;
        g.strokeStyle = '#fff';
        g.stroke();
        bolt(g, NUCLEO[0], NUCLEO[1], '#fff', 1.5);
      };
    case 'granizo':
      await sandwich(g);
      return () => {
        // Piedras de hielo: con luz arriba a la izquierda.
        for (const [x, y, r] of [[165, 132, 25], [262, 112, 19], [318, 168, 27], [148, 218, 17], [292, 238, 20], [226, 184, 44]]) {
          const k = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
          k.addColorStop(0, '#ffffff');
          k.addColorStop(0.45, '#e3f3ff');
          k.addColorStop(0.85, '#9cc9ee');
          k.addColorStop(1, '#6ba3d6');
          g.save();
          g.shadowColor = 'rgba(4,10,28,.8)';
          g.shadowBlur = 14;
          g.shadowOffsetY = 5;
          g.fillStyle = k;
          g.beginPath();
          g.arc(x, y, r, 0, 7);
          g.fill();
          g.restore();
        }
      };
    case 'rafagas':
      await sandwich(g);
      return () =>
        trazo(g, 15, () => {
          // El símbolo de viento de siempre: tres líneas, dos con rulo.
          const p = new Path2D('M108 142H262a34 34 0 1 0-34-34 M96 182H330a37 37 0 1 1-37 37 M128 222H226a29 29 0 1 1-29 29');
          g.stroke(p);
        });
    case 'intensa':
      await sandwich(g);
      return () =>
        trazo(g, 14, () => {
          // Lluvia cruzada arriba y el agua que se junta abajo.
          for (const [x, y] of [[150, 96], [206, 96], [262, 96], [318, 96], [170, 156], [226, 156], [282, 156]]) {
            curva(g, [[x, y], [x - 16, y + 40]]);
            g.stroke();
          }
          g.stroke(new Path2D('M104 242q24-22 48 0t48 0 48 0 48 0 48 0'));
        });
    case 'supercelda':
      await sandwich(g);
      return () =>
        trazo(g, 15, () => {
          // Dos flechas en sentido horario: así giran en el hemisferio sur.
          const [cx, cy, R] = [246, 176, 80];
          for (const a0 of [-2.75, 0.39]) {
            const a1 = a0 + 2.25;
            g.beginPath();
            g.arc(cx, cy, R, a0, a1);
            g.stroke();
            const x = cx + R * Math.cos(a1), y = cy + R * Math.sin(a1), t = a1 + Math.PI / 2 + 0.2;
            const en = (d: number, l: number) => [x + l * Math.cos(t + d), y + l * Math.sin(t + d)];
            curva(g, [en(Math.PI - 0.72, 34), [x, y], en(Math.PI + 0.72, 34)]);
            g.stroke();
          }
          g.beginPath();
          g.arc(cx, cy, 13, 0, 7);
          g.fill();
        });
    case 'tornado':
      await sandwich(g);
      return () =>
        trazo(g, 15, () => {
          // Un embudo: franjas cada vez más cortas que se van para un lado.
          for (const [x0, x1, y] of [[128, 344, 112], [150, 318, 146], [178, 296, 180], [204, 278, 214], [214, 252, 246]]) {
            curva(g, [[x0, y], [x1, y]]);
            g.stroke();
          }
        });
    case 'altura':
      await sandwich(g);
      return () =>
        trazo(g, 13, () => {
          curva(g, [[122, 96], [122, 254]]);
          g.stroke();
          curva(g, [[96, 122], [122, 96], [148, 122]]);
          g.stroke();
          curva(g, [[96, 254], [148, 254]]);
          g.stroke();
          g.font = "750 74px 'Archivo Variable', system-ui, sans-serif";
          g.textAlign = 'left';
          g.fillText('16 km', 178, 202);
        });
    case 'nowcast':
      await foto(g);
      return () => {
        // Hacia el oeste, como iba de verdad.
        const [x0, y0] = [272, 172], x1 = 92, y1 = 204;
        g.beginPath();
        g.moveTo(x0 - 6, y0 - 26);
        g.lineTo(x1 + 8, y1 - 62);
        g.arc(x1, y1, 62, -1.45, 1.35, true);
        g.lineTo(x0 + 2, y0 + 26);
        g.closePath();
        g.fillStyle = 'rgba(8,24,66,.5)';
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(255,255,255,.85)';
        g.stroke();
        trazo(g, 7, () => {
          curva(g, [[404, 148], [x0, y0]]);
          g.stroke();
          for (const k of [0.33, 0.66, 1]) {
            const x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k, n = 16 + 14 * k;
            curva(g, [[x - n * 0.18, y - n], [x + n * 0.18, y + n]]);
            g.stroke();
          }
          g.setLineDash([1, 17]);
          curva(g, [[x0, y0], [x1, y1]]);
          g.stroke();
        });
        g.beginPath();
        g.arc(x0, y0, 17, 0, 7);
        g.fillStyle = '#22d3ee';
        g.fill();
        g.lineWidth = 5;
        g.strokeStyle = '#fff';
        g.stroke();
      };
    case 'alertas': {
      const zona = (ps: number[][], c: string) => {
        curva(g, ps);
        g.closePath();
        g.globalAlpha = 0.42;
        g.fillStyle = c;
        g.fill();
        g.globalAlpha = 1;
        g.lineWidth = 4;
        g.strokeStyle = c;
        g.stroke();
      };
      zona([[-9, -9], [380, -9], [428, 150], [470, 235], [560, 330], [610, 507], [-9, 507]], '#eab308');
      zona([[40, 60], [330, 40], [405, 160], [432, 250], [330, 330], [215, 350], [70, 290]], '#f97316');
      return;
    }
  }
}

const listas = new Map<string, string>();
const enCurso = new Map<string, Promise<string>>();

export interface Escena {
  /** Capa, o «split2» y «split4». */
  id: string;
  mini?: boolean;
  /** Paleta (solo la lluvia y los acumulados). */
  pal: Palette | null;
  /** Paleta de cada capa, para las pantallas divididas. */
  palDe?: (id: string) => Palette | null;
}

const tema = (): Tema => (document.documentElement.dataset.theme === 'oscuro' ? 'oscuro' : 'claro');
/** Lo del satélite se dibuja siempre sobre el mapa oscuro: las nubes son blancas y en el claro no se distinguen. */
const NOCHE = (id: string) => id !== 'alertas';
const claveDe = (e: Escena, t: Tema) => `${e.id}|${t}|${e.mini ? 'm' : 'g'}|${e.pal ? `${e.pal.id}:${e.pal.stops.map((s) => `${s.v}${s.c.join()}`).join(';')}` : ''}`;

async function armar(id: string, pal: Palette | null, t: Tema, nombres: boolean): Promise<CanvasRenderingContext2D> {
  const g = lienzo(W, H);
  // El mapa con nombres es solo para las alertas; la tormenta es de otro lugar y va sobre fondo liso.
  const mapa = id === 'alertas';
  const [abajo, arriba] = mapa ? await Promise.all([bajar(FONDOS[t][0]), nombres ? bajar(FONDOS[t][1]) : null]) : [null, null];
  if (abajo) g.drawImage(abajo, 0, 0, W, H);
  else {
    g.fillStyle = '#16233a';
    g.fillRect(0, 0, W, H);
  }
  const encima = await capa(g, id as Capa, pal);
  if (arriba) g.drawImage(arriba, 0, 0, W, H);
  encima?.();
  return g;
}

async function hacer(e: Escena, t: Tema): Promise<string> {
  const [sx, sy, sw, sh] = e.mini && e.id !== 'alertas' ? MINI : FULL;
  const w = e.mini ? 208 : 712, h = Math.round((w * sh) / sw);
  const out = lienzo(w, h);
  out.imageSmoothingQuality = 'high';
  if (e.id.startsWith('split')) {
    // Pantalla dividida: la misma tormenta de distintas formas.
    const n = Number(e.id.slice(5));
    const ids = n === 2 ? ['color', 'combo'] : ['color', 'combo', 'lluvia', 'vapor'];
    const col = 2, fil = n > 2 ? 2 : 1;
    const cw = w / col, ch = h / fil;
    for (const [i, id] of ids.entries()) {
      const g = await armar(id, e.palDe?.(id) ?? null, t, false);
      const k = Math.min(400 / cw, 250 / ch);
      out.drawImage(g.canvas, 240 - (cw * k) / 2, 180 - (ch * k) / 2, cw * k, ch * k, (i % col) * cw, Math.floor(i / col) * ch, cw, ch);
    }
    out.fillStyle = t === 'oscuro' ? '#0b1738' : '#fff';
    out.fillRect(w / 2 - 3, 0, 6, h);
    if (fil > 1) out.fillRect(0, h / 2 - 3, w, 6);
  } else {
    const g = await armar(e.id, e.pal, t, !e.mini);
    out.drawImage(g.canvas, sx, sy, sw, sh, 0, 0, w, h);
  }
  return out.canvas.toDataURL('image/jpeg', 0.88);
}

let cola: Promise<unknown> = Promise.resolve();
/** Un respiro entre imagen e imagen: el menú tiene que responder mientras se pintan. */
const respiro = () => new Promise<void>((ok) => setTimeout(ok));

function url(e: Escena): string | Promise<string> {
  const t = NOCHE(e.id) ? 'oscuro' : tema();
  const k = claveDe(e, t);
  const ya = listas.get(k);
  if (ya) return ya;
  let p = enCurso.get(k);
  if (!p) {
    p = cola.then(respiro).then(() => hacer(e, t)).then((u) => {
      listas.set(k, u);
      return u;
    });
    cola = p.catch(() => {});
    void p.finally(() => enCurso.delete(k)).catch(() => {});
    enCurso.set(k, p);
  }
  return p;
}

/** `<img>` de una escena: se completa con `pintarEscenas` una vez puesto en la página. */
export const escenaImg = (id: string, mini = false) =>
  `<img data-esc="${id}"${mini ? ' data-mini' : ''} alt="" width="${mini ? 78 : 356}" height="${mini ? 49 : 223}" draggable="false">`;

/** Pone las imágenes que falten dentro de `host`. `pal`: la paleta elegida para cada capa (null si no usa). */
export function pintarEscenas(host: HTMLElement, pal: (id: string) => Palette | null) {
  for (const im of host.querySelectorAll<HTMLImageElement>('img[data-esc]')) {
    const id = im.dataset.esc!;
    const u = url({ id, mini: 'mini' in im.dataset, pal: pal(id), palDe: pal });
    if (typeof u === 'string') im.src = u;
    else void u.then((x) => (im.src = x)).catch(() => {});
  }
}

