/**
 * Imágenes de referencia del radar y de cada capa: la MISMA tormenta de ejemplo (una supercelda inventada sobre el
 * AMBA, con el mapa de Nubento de fondo) vista por cada producto. No son datos reales y donde se muestran se aclara.
 *
 * Los valores vienen calculados de antes (scripts/escena-radar.py → escena/*.webp, un campo por canal) y acá solo se
 * pintan, así salen con la paleta que cada uno tiene elegida. Se bajan recién cuando se abre el menú.
 */
import { capeColor, CAPE_MIN } from '../../shared/inestabilidad.ts';
import { irColor, irEnhanced, wvColor } from '../../shared/satelite.ts';
import { hdr, rainRate } from './derivados.ts';
import { LARGO_COLORS } from './largos-layer.ts';
import { colorAt, NUBENTO_PALETTES, type Palette } from './paletas.ts';
import { AGE_CLASSES, DENS_CLASSES } from './rayos.ts';
import { TOP_CLASSES } from './topes-layer.ts';

export type Capa = 'foto' | 'color' | 'vapor' | 'lluviaSat' | 'capeSat' | 'rayos' | 'rayosDensidad' | 'megarrayos' | 'tormentasSat' | 'nowcast' | 'topes' | 'alertas' | 'coverage' | 'split1' | 'split2' | 'split4';
type Tema = 'claro' | 'oscuro';

const W = 798, H = 498;
/** Lo que se ve de la escena (sin los nombres cortados del borde) y el recorte de las miniaturas, sobre el gancho. */
const FULL = [0, 22, 712, 445] as const;
const MINI = [36, 48, 400, 250] as const;
const KM = 0.1756;
const RADAR = [360, 357] as const;

// ---------- archivos ----------
const ARCHIVOS = {
  a: new URL('./escena/campos-a.webp', import.meta.url).href,
  b: new URL('./escena/campos-b.webp', import.meta.url).href,
  c: new URL('./escena/campos-c.webp', import.meta.url).href,
  d: new URL('./escena/campos-d.webp', import.meta.url).href,
};
const FONDOS: Record<Tema, [string, string]> = {
  claro: [new URL('./escena/mapa-claro.webp', import.meta.url).href, new URL('./escena/nombres-claro.webp', import.meta.url).href],
  oscuro: [new URL('./escena/mapa-oscuro.webp', import.meta.url).href, new URL('./escena/nombres-oscuro.webp', import.meta.url).href],
};
/** Campo → archivo, canal y rango (los mismos que en scripts/escena-radar.py). */
const CAMPOS = {
  z: ['a', 0, 0, 75], zmax: ['a', 1, 0, 75], zdr: ['a', 2, -2, 6],
  v: ['b', 0, -32, 32], srv: ['b', 1, -32, 32], acc: ['b', 2, 0, 120],
  az: ['c', 0, 0, 15], div: ['c', 1, 0, 15], vapor: ['c', 2, -90, 10],
  ir: ['d', 0, -90, 30], foto: ['d', 1, 0, 1], nube: ['d', 2, 0, 1],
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

const gris = (z: number): Color => {
  const t = Math.min(1, Math.max(0, (z - 10) / 50));
  return [185 - 115 * t, 185 - 115 * t, 193 - 115 * t, 90 + 120 * t];
};
const PAL_Z = NUBENTO_PALETTES.find((p) => p.family === 'z') ?? null;
const PAL_RR = NUBENTO_PALETTES.find((p) => p.family === 'rr') ?? null;
const con = (pal: Palette | null, f: (v: number) => number = (v) => v) => (v: number): Color => (pal ? colorAt(pal.stops, f(v) * pal.scale) : null);

async function producto(g: CanvasRenderingContext2D, id: string, pal: Palette | null, alfa = 0.88) {
  switch (id) {
    case 'dbzh': return pintar(g, 'z', con(pal), alfa);
    case 'vrad': return pintar(g, 'v', con(pal), alfa);
    case 'srv': return pintar(g, 'srv', con(pal), alfa);
    case 'zdr': return pintar(g, 'zdr', con(pal), alfa);
    case 'lluvia': return pintar(g, 'z', con(pal, (z) => rainRate(z)), alfa);
    case 'acumulado': return pintar(g, 'acc', con(pal), alfa);
    case 'rotacion':
    case 'divergencia':
      // Se ven sobre la tormenta en gris, como en el mapa.
      await pintar(g, 'z', gris, 0.8);
      return pintar(g, id === 'rotacion' ? 'az' : 'div', (v) => (v < 3 ? null : con(pal)(v)), 0.95);
    case 'granizo': {
      await pintar(g, 'z', gris, 0.8);
      const s = await campo('z');
      const im = new ImageData(W, H);
      for (let i = 0; i < s.length; i += 4) {
        if (!s[i]) continue;
        const z = ((s[i] - 1) / 254) * 75;
        if (z < 45) continue;
        const h = hdr(z, -2 + ((s[i + 2] - 1) / 254) * 8);
        const c = h > 0 && pal ? colorAt(pal.stops, h * pal.scale) : null;
        if (c) im.data.set(c, i);
      }
      return poner(g, im, 0.95);
    }
    default: return pintar(g, 'zmax', con(pal), alfa);
  }
}

async function foto(g: CanvasRenderingContext2D, alfa = 1) {
  const s = await campo('foto');
  const im = new ImageData(W, H);
  for (let i = 0; i < s.length; i += 4) {
    const b = s[i + 1];
    im.data[i] = b;
    im.data[i + 1] = Math.min(255, b + 2);
    im.data[i + 2] = Math.min(255, b + 6);
    im.data[i + 3] = s[i + 2] * 0.94;
  }
  poner(g, im, alfa);
}

/** Azar fijo: siempre los mismos rayos. */
function azar(n: number) {
  let s = n;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
/** Posición de los rayos: sobre todo en el núcleo, algunos en el yunque. */
function rayos(n: number): [number, number, number][] {
  const r = azar(77);
  return Array.from({ length: n }, () => {
    const lejos = r() < 0.32;
    const a = r() * 2 * Math.PI, d = Math.sqrt(-2 * Math.log(r() + 1e-6));
    return [(lejos ? 330 : 185) + Math.cos(a) * d * (lejos ? 105 : 52), (lejos ? 225 : 205) + Math.sin(a) * d * (lejos ? 62 : 38), r() ** 1.5 * 15];
  });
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
function texto(g: CanvasRenderingContext2D, t: string, x: number, y: number, px = 24, color = '#fff', borde = '#0b1220') {
  g.font = `700 ${px}px 'Archivo Variable', system-ui, sans-serif`;
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = px / 4;
  g.strokeStyle = borde;
  g.strokeText(t, x, y);
  g.fillStyle = color;
  g.fillText(t, x, y);
}

/** Dibujos que van por encima de los nombres del mapa (símbolos y líneas), y los campos que van por debajo. */
async function capa(g: CanvasRenderingContext2D, id: Capa, palZ: Palette | null): Promise<(() => void) | void> {
  switch (id) {
    case 'foto': return foto(g);
    case 'color': return pintar(g, 'ir', irEnhanced, 0.92);
    case 'vapor': return pintar(g, 'vapor', wvColor, 0.92);
    case 'lluviaSat': {
      // El satélite ve cuadros de ~2-4 km: la misma lluvia, más gruesa y corrida hacia los topes fríos.
      const t = lienzo(W, H);
      await pintar(t, 'zmax', con(PAL_RR, (z) => rainRate(z * 0.93)));
      const b = lienzo(Math.round(W / 14), Math.round(H / 14));
      b.imageSmoothingQuality = 'high';
      b.drawImage(t.canvas, 0, 0, b.canvas.width, b.canvas.height);
      await foto(g, 0.45);
      g.globalAlpha = 0.85;
      g.drawImage(b.canvas, 0, 0, W, H);
      g.globalAlpha = 1;
      return;
    }
    case 'capeSat': {
      // Energía del aire: más al norte y al oeste. Donde hay nubes el satélite no la puede medir.
      const s = await campo('nube');
      const im = new ImageData(W, H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (s[i + 2] > 25) continue;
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
        for (const [x, y, m] of rayos(120).sort((a, b) => b[2] - a[2])) bolt(g, x, y, AGE_CLASSES.find((c) => m < c.max)!.color, m < 2 ? 1.75 : 1.35);
      };
    case 'rayosDensidad': {
      await foto(g, 0.5);
      const n = new Map<string, number>();
      const cx = 0.1 * 91.53 / KM, cy = 0.1 * 111.2 / KM;
      for (const [x, y] of rayos(620)) n.set(`${Math.floor(x / cx)},${Math.floor(y / cy)}`, (n.get(`${Math.floor(x / cx)},${Math.floor(y / cy)}`) ?? 0) + 1);
      g.globalAlpha = 0.82;
      for (const [k, v] of n) {
        const [i, j] = k.split(',').map(Number);
        g.fillStyle = DENS_CLASSES.reduce((a, c) => (v * 2.2 >= c.min ? c.color : a), DENS_CLASSES[0].color as string);
        g.fillRect(i * cx, j * cy, cx - 1, cy - 1);
      }
      g.globalAlpha = 1;
      return;
    }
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
        curva(g, [[58, 130], [150, 62], [300, 48], [455, 70], [560, 150], [560, 300], [430, 385], [260, 370], [110, 300], [48, 215]], true);
        g.fillStyle = 'rgba(239,68,68,.16)';
        g.fill();
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(11,18,32,.75)';
        g.stroke();
        g.lineWidth = 4.5;
        g.strokeStyle = '#ef4444';
        g.stroke();
        for (const [x, y] of rayos(24)) bolt(g, x, y, '#fde047', 1.1);
        g.beginPath();
        g.arc(172, 190, 24, 0, 7);
        g.fillStyle = '#ef4444';
        g.fill();
        g.lineWidth = 4;
        g.strokeStyle = '#fff';
        g.stroke();
        bolt(g, 172, 190, '#fff', 1.5);
      };
    case 'nowcast':
      await pintar(g, 'zmax', con(palZ), 0.8);
      return () => {
        g.beginPath();
        g.moveTo(185, 175);
        g.lineTo(560, 215);
        g.arc(548, 320, 104, -1.45, 1.75);
        g.lineTo(178, 228);
        g.closePath();
        g.fillStyle = 'rgba(8,20,48,.38)';
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(255,255,255,.75)';
        g.stroke();
        g.lineCap = 'round';
        for (const [w, c] of [[11, '#0b1220'], [6, '#fff']] as const) {
          g.lineWidth = w;
          g.strokeStyle = c;
          g.setLineDash([2, 17]);
          curva(g, [[185, 200], [590, 325]]);
          g.stroke();
          g.setLineDash([]);
          curva(g, [[40, 155], [185, 200]]);
          g.stroke();
          for (const k of [0.25, 0.5, 0.75, 1]) {
            const x = 185 + 405 * k, y = 200 + 125 * k, n = 15 + 14 * k;
            curva(g, [[x + n * 0.3, y - n], [x - n * 0.3, y + n]]);
            g.stroke();
          }
        }
        g.beginPath();
        g.arc(185, 200, 13, 0, 7);
        g.fillStyle = '#22d3ee';
        g.fill();
        g.lineWidth = 4;
        g.strokeStyle = '#0b1220';
        g.stroke();
        texto(g, '1 h', 616, 372);
      };
    case 'topes':
      await pintar(g, 'zmax', con(palZ), 0.55);
      return () => {
        for (const [x, y, km, r] of [[165, 200, 16, 30], [262, 268, 13, 25], [60, 112, 8, 21], [400, 175, 10, 22], [330, 335, 7, 19]] as const) {
          g.beginPath();
          g.arc(x, y, r, 0, 7);
          g.fillStyle = TOP_CLASSES.reduce((a, c) => (km >= c.min ? c.color : a), TOP_CLASSES[0].color);
          g.fill();
          g.lineWidth = 4;
          g.strokeStyle = '#0b1220';
          g.stroke();
          texto(g, String(km), x, y + 9, 25);
        }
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
    case 'coverage': {
      await pintar(g, 'zmax', con(palZ), 0.45);
      return () => {
        g.setLineDash([14, 10]);
        for (const r of [120, 235, 345]) {
          g.beginPath();
          g.arc(...RADAR, r, 0, 7);
          g.lineWidth = 7;
          g.strokeStyle = 'rgba(11,18,32,.55)';
          g.stroke();
          g.lineWidth = 3.5;
          g.strokeStyle = '#fff';
          g.stroke();
        }
        g.setLineDash([]);
        g.beginPath();
        g.arc(...RADAR, 15, 0, 7);
        g.fillStyle = '#1657c4';
        g.fill();
        g.lineWidth = 5;
        g.strokeStyle = '#fff';
        g.stroke();
      };
    }
  }
}

const listas = new Map<string, string>();
const enCurso = new Map<string, Promise<string>>();

export interface Escena {
  /** Producto del radar (id) o capa. */
  id: string;
  mini?: boolean;
  /** Paleta del producto; en las capas, la de reflectividad (la tormenta de fondo). */
  pal: Palette | null;
  /** Paletas de otros productos, para las pantallas divididas. */
  palDe?: (id: string) => Palette | null;
}

const tema = (): Tema => (document.documentElement.dataset.theme === 'oscuro' ? 'oscuro' : 'claro');
const CAPAS = new Set<string>(['foto', 'color', 'vapor', 'lluviaSat', 'capeSat', 'rayos', 'rayosDensidad', 'megarrayos', 'tormentasSat', 'nowcast', 'topes', 'alertas', 'coverage']);
/** Lo del satélite se dibuja siempre sobre el mapa oscuro: las nubes son blancas y en el claro no se distinguen. */
const NOCHE = new Set(['foto', 'color', 'vapor', 'lluviaSat', 'capeSat', 'rayos', 'rayosDensidad', 'megarrayos', 'tormentasSat']);
const claveDe = (e: Escena, t: Tema) => `${e.id}|${t}|${e.mini ? 'm' : 'g'}|${e.pal ? `${e.pal.id}:${e.pal.stops.map((s) => `${s.v}${s.c.join()}`).join(';')}` : ''}`;

async function armar(id: string, pal: Palette | null, t: Tema, nombres: boolean): Promise<CanvasRenderingContext2D> {
  const [abajo, arriba] = await Promise.all([bajar(FONDOS[t][0]), nombres ? bajar(FONDOS[t][1]) : null]);
  const g = lienzo(W, H);
  g.drawImage(abajo, 0, 0, W, H);
  const encima = CAPAS.has(id) ? await capa(g, id as Capa, pal ?? PAL_Z) : await producto(g, id, pal);
  if (arriba) g.drawImage(arriba, 0, 0, W, H);
  encima?.();
  return g;
}

async function hacer(e: Escena, t: Tema): Promise<string> {
  const [sx, sy, sw, sh] = e.mini ? MINI : FULL;
  const w = e.mini ? 208 : 712, h = Math.round((w * sh) / sw);
  const out = lienzo(w, h);
  out.imageSmoothingQuality = 'high';
  if (e.id.startsWith('split')) {
    // Pantalla dividida: la misma tormenta con productos distintos.
    const n = Number(e.id.slice(5));
    const ids = n === 1 ? ['colmax'] : n === 2 ? ['colmax', 'vrad'] : ['colmax', 'vrad', 'zdr', 'granizo'];
    const col = n > 1 ? 2 : 1, fil = n > 2 ? 2 : 1;
    const cw = w / col, ch = h / fil;
    for (const [i, id] of ids.entries()) {
      const g = await armar(id, e.palDe?.(id) ?? null, t, false);
      const k = Math.min(400 / cw, 250 / ch);
      out.drawImage(g.canvas, 200 - (cw * k) / 2, 175 - (ch * k) / 2, cw * k, ch * k, (i % col) * cw, Math.floor(i / col) * ch, cw, ch);
    }
    out.fillStyle = t === 'oscuro' ? '#0b1738' : '#fff';
    if (col > 1) out.fillRect(w / 2 - 3, 0, 6, h);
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
  const t = NOCHE.has(e.id) ? 'oscuro' : tema();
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

/** Pone las imágenes que falten dentro de `host`. `pal`: la paleta elegida para cada producto. */
export function pintarEscenas(host: HTMLElement, pal: (id: string) => Palette | null) {
  for (const im of host.querySelectorAll<HTMLImageElement>('img[data-esc]')) {
    const id = im.dataset.esc!;
    const u = url({ id, mini: 'mini' in im.dataset, pal: pal(CAPAS.has(id) ? 'colmax' : id), palDe: pal });
    if (typeof u === 'string') im.src = u;
    else void u.then((x) => (im.src = x)).catch(() => {});
  }
}

