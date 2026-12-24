/**
 * Guardar el mapa: foto (PNG) o animación (MP4 o GIF) en la medida elegida, con la hora, la escala de colores y la fuente.
 *
 * El mapa se rearma en esa medida (sin franjas a los costados) con todo lo que se veía. En la animación, de una imagen a la
 * siguiente las nubes se desplazan según el movimiento medido entre las dos (fluir.ts), y lo demás se funde. La hora escrita es
 * siempre la de la última imagen real. Los rayos se dibujan acá, cada uno en su minuto real, y por eso avanzan parejo.
 */
import { SAT_REGION } from '../../shared/satelite.ts';
import { AGE_CLASSES, SIZE_SCALE } from './rayos.ts';
import type { PintorMegas } from './megas-anim.ts';
import { LLEVAR_MIN } from '../../shared/con-la-nube.ts';
import type { Map as MlMap } from 'maplibre-gl';
import { colorDe, enEscala, posEscala, type Palette } from './paletas.ts';

export interface CaptureInfo {
  title: string;
  /** Hora del cuadro (ms) o null. */
  time: number | null;
  /** Qué clase de dato es (abajo a la izquierda). */
  linea: string;
  /** Hay dibujos hechos por quien guarda: se aclara que no son un dato. */
  dibujos?: boolean;
  unit: string;
  pal: Palette | null;
  /** Extremos de la escala. */
  range: [number, number];
  ticks: number[];
}

/** Los rayos que hay que dibujar encima (null: apagados, o se ven como densidad y ya están en el mapa). */
export interface CaptureRayos {
  /** Minutos que se ve cada rayo. */
  ventana: number;
  tam: keyof typeof SIZE_SCALE;
  punto: boolean;
  each(desde: number, hasta: number, fn: (lon: number, lat: number, t: number) => void): void;
  /** Cómo se movía la nube ahí (grados por minuto): el rayo la acompaña. */
  vel(lon: number, lat: number, t: number): [number, number] | null;
  preparar(desde: number, hasta: number): Promise<void>;
  /** ¿Falta más de la mitad de esa ventana? */
  falta(t: number): boolean;
}

export interface CapturePanel {
  map: MlMap;
  info: CaptureInfo;
}

export interface Foco {
  lugar(t: number): [number, number];
  recuadro(g: CanvasRenderingContext2D, t: number, x: number, y: number, s: number): void;
}

export interface CaptureSource {
  count(): number;
  index(): number;
  /** Hora del cuadro i (ms). */
  time(i: number): number;
  /** Espera a que los paneles estén listos y frena la actualización automática (no puede cambiar la lista de cuadros a mitad del video). */
  begin(video: boolean): Promise<void>;
  /** Se eligió «Animación»: ir bajando los datos mientras se termina de elegir. */
  adelantar(): void;
  end(): void;
  /** ¿Hay dato de esa hora en todos los paneles? */
  complete(i: number): boolean;
  /** Muestra el cuadro i (en todos los paneles) y espera a que esté cargado. */
  /** false: la imagen de esa hora no terminó de bajar. */
  go(i: number): Promise<boolean>;
  /** Con el mapa en el cuadro `de`, espera a que esté bajado `a`. ¿Se puede ir corriendo las nubes de uno al otro? */
  previa(de: number, a: number): Promise<boolean>;
  /** Pone las nubes, y las tormentas que van encima, a mitad de camino (`f` de 0 a 1). */
  entre(de: number, a: number, f: number): Promise<void>;
  /** El mapa principal primero; después los paneles de la pantalla dividida. */
  panels(): CapturePanel[];
  product(): string;
  rayos(): CaptureRayos | null;
  /** Los megarrayos del video: cada uno se va dibujando (null: apagados). */
  megas(): PintorMegas | null;
  /** Qué más se dibuja y si a esa hora falta algo (para el pie). */
  notas(t: number): string;
  /** Se sigue una sola tormenta: dónde está a cada hora (la cámara va con ella) y su recuadro. */
  foco(): Foco | null;
  /** Hora hasta la que se dibujan los rayos en una foto (ms). */
  horaRayos(): number;
  /** Lo que se ve del mapa principal sin el menú ni el panel encima (px de su contenedor). */
  libre(): { x: number; y: number; w: number; h: number };
}

/** ¿Está entero lo que se ve en el mapa? No espera a las imágenes que se van bajando para los próximos cuadros (transparentes). */
export function entero(map: MlMap): boolean {
  if (!map.isStyleLoaded() && !map.getLayersOrder().length) return false;
  const ver = new Map<string, boolean>();
  for (const id of map.getLayersOrder()) {
    const l = map.getLayer(id);
    if (!l?.source || ver.get(l.source)) continue;
    ver.set(l.source, l.type !== 'raster' || map.getPaintProperty(id, 'raster-opacity') !== 0);
  }
  for (const [s, si] of ver) if (si && !map.isSourceLoaded(s)) return false;
  return true;
}

/** Sin fundidos mientras se graba: cada imagen queda como va a salir apenas se dibuja. Devuelve cómo dejarlo igual que antes. */
function sinFundidos(maps: MlMap[]): () => void {
  const antes = maps.map((m) => ({ m, f: m._fadeDuration, s: m.style.stylesheet, t: m.style.stylesheet.transition }));
  for (const x of antes) {
    x.m._fadeDuration = 0;
    x.s.transition = { duration: 0, delay: 0 };
  }
  return () => {
    for (const x of antes) {
      x.m._fadeDuration = x.f;
      if (x.t) x.s.transition = x.t;
      else delete x.s.transition;
    }
  };
}

const EN_ARG = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });
/** «22/12/26, 21:50 · 00:50 UTC»: la hora de acá primero, como en el resto de la web. */
export const fmtTimes = (t: number | null) => (t === null ? '' : `${EN_ARG.format(t)} · ${new Date(t).toISOString().slice(11, 16)} UTC`);

/** Largo «redondo» de la barra de escala (km) para que mida hasta `maxPx` píxeles de pantalla. */
function scaleKm(map: MlMap, maxPx: number): { km: number; px: number } {
  const lat = map.getCenter().lat;
  const mPerPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
  const maxKm = (mPerPx * maxPx) / 1000;
  const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].filter((k) => k <= maxKm).pop() ?? 1;
  return { km: nice, px: (nice * 1000) / mPerPx };
}

/** Escala de colores con números, al estilo de los visores profesionales. */
function colorBar(g: CanvasRenderingContext2D, i: CaptureInfo, x: number, y: number, w: number, h: number, s: number) {
  const p = i.pal!;
  g.fillStyle = '#000';
  g.fillRect(x - 1, y - 1, w + 2, h + 2);
  const n = Math.round(w);
  for (let k = 0; k < n; k++) {
    const c = colorDe(p, enEscala(p.family, i.range, k / Math.max(1, n - 1)));
    g.fillStyle = c && c[3] ? `rgb(${c[0]},${c[1]},${c[2]})` : '#1f2937';
    g.fillRect(x + k, y, 1.5, h);
  }
  g.fillStyle = '#e5e7eb';
  g.font = `${Math.round(9.5 * s)}px system-ui, sans-serif`;
  g.textBaseline = 'top';
  for (const t of i.ticks) {
    const f = posEscala(p.family, i.range, t);
    if (f < 0 || f > 1) continue;
    const tx = x + f * w;
    g.fillRect(tx, y + h, 1, 3 * s);
    const txt = String(Math.round(t * 10) / 10);
    const tw = g.measureText(txt).width;
    g.fillText(txt, Math.min(x + w - tw, Math.max(x, tx - tw / 2)), y + h + 3.5 * s);
  }
}

export type Formato = 'v' | 'f' | 'c' | 'h';
export const FORMATOS: Record<Formato, { nombre: string; para: string; w: number; h: number }> = {
  v: { nombre: 'Vertical', para: 'historias y celu', w: 1080, h: 1920 },
  f: { nombre: 'Retrato', para: 'publicación', w: 1080, h: 1350 },
  c: { nombre: 'Cuadrado', para: 'grupos y chats', w: 1080, h: 1080 },
  h: { nombre: 'Horizontal', para: 'compu y tele', w: 1920, h: 1080 },
};
export type Velocidad = 'lenta' | 'normal' | 'rapida';
/** Lo que dura el paso de una imagen a la siguiente (ms). */
const PASO_MS: Record<Velocidad, number> = { lenta: 1100, normal: 700, rapida: 400 };
/** Con más imágenes que estas (12 o 24 h) cada paso dura menos: el video no se hace eterno. */
const CUADROS_LARGO = 24;
export interface Pedido {
  formato: Formato;
  animacion: boolean;
  gif: boolean;
  velocidad: Velocidad;
  /** Primera y última hora del video (ms). null: hasta donde haya. */
  desde: number | null;
  hasta: number | null;
  /** Siguiendo una tormenta: empieza con toda la zona y se acerca a ella. */
  acercar: boolean;
}
export interface Archivo {
  blob: Blob;
  nombre: string;
}
/** Se cerró la ventana a mitad de camino. */
export interface Corte {
  cancelado: boolean;
}
class Cancelado extends Error {}
export const esCancelado = (e: unknown) => e instanceof Cancelado;

interface Rect { x: number; y: number; w: number; h: number }
/** Cómo se reparten los paneles: uno al lado del otro si es ancho, uno abajo del otro si es alto. */
export function reparto(n: number, w: number, h: number): Rect[] {
  const cols = n > 2 || (n === 2 && w > h) ? 2 : 1, rows = Math.ceil(n / cols), pw = w / cols, ph = h / rows;
  return Array.from({ length: n }, (_, i) => ({ x: (i % cols) * pw, y: Math.floor(i / cols) * ph, w: pw, h: ph }));
}

/** Tamaño de los textos y alto de la franja de datos de un panel. En los anchos, la escala va al lado del título. */
const escalaDe = (r: Rect) => Math.max(1, Math.min(r.w / 480, r.h / 420, 2));
const anchoDe = (r: Rect) => r.w / escalaDe(r) > 700;
const franjaDe = (r: Rect, pal: boolean) => Math.round((pal && !anchoDe(r) ? 82 : 54) * escalaDe(r));

/** Pone cada mapa en la medida del archivo, hace `fn` y deja todo como estaba. */
async function conMedida<T>(src: CaptureSource, f: Formato, fn: (rs: Rect[]) => Promise<T>): Promise<T> {
  const { w, h } = FORMATOS[f], ps = src.panels(), maps = ps.map((p) => p.map), rs = reparto(maps.length, w, h);
  // Píxeles por punto: con un solo mapa los nombres salen más grandes.
  const k = maps.length > 1 ? 1.5 : 2, main = maps[0]!, L = src.libre();
  const a = main.unproject([L.x, L.y]), b = main.unproject([L.x + L.w, L.y + L.h]);
  const cam = { center: main.getCenter(), zoom: main.getZoom() }, fundidos = sinFundidos(maps);
  const antes = maps.map((m) => ({ m, css: m.getContainer().style.cssText, pr: m.getPixelRatio(), pad: m.getPadding() }));
  try {
    maps.forEach((m, i) => {
      m.stop();
      m.getContainer().style.cssText += `;position:fixed;inset:auto;left:0;top:0;width:${rs[i]!.w / k}px;height:${rs[i]!.h / k}px;border-radius:0`;
      m.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      m.setPixelRatio(k);
      m.resize();
    });
    // Entra todo lo que se veía, arriba de la franja de datos.
    const c = main.cameraForBounds([[Math.min(a.lng, b.lng), Math.min(a.lat, b.lat)], [Math.max(a.lng, b.lng), Math.max(a.lat, b.lat)]], { padding: { top: 0, left: 0, right: 0, bottom: franjaDe(rs[0]!, true) / k } });
    if (c?.center !== undefined && c.zoom !== undefined) for (const m of maps) m.jumpTo({ center: c.center, zoom: c.zoom });
    // La tormenta va en el medio de lo que queda arriba de la franja de datos.
    if (src.foco()) maps.forEach((m, i) => m.setPadding({ top: 0, left: 0, right: 0, bottom: franjaDe(rs[i]!, true) / k }));
    return await fn(rs);
  } finally {
    fundidos();
    for (const x of antes) {
      x.m.getContainer().style.cssText = x.css;
      x.m.setPixelRatio(x.pr);
      x.m.resize();
      x.m.setPadding(x.pad);
    }
    for (const m of maps) m.jumpTo(cam);
  }
}

const lienzo = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** Los mapas de este momento, cada uno en su lugar (sin textos ni rayos). */
function mapas(ps: CapturePanel[], rs: Rect[], w: number, h: number, c = lienzo(w, h)): HTMLCanvasElement {
  const g = c.getContext('2d')!;
  ps.forEach((p, i) => {
    // Dibuja ya mismo y copia en el mismo paso: después el navegador puede vaciar el lienzo (saldría en blanco).
    p.map.redraw();
    g.drawImage(p.map.getCanvas(), rs[i]!.x, rs[i]!.y, rs[i]!.w, rs[i]!.h);
  });
  return c;
}

/** Textos de cada panel (transparente donde no hay nada): se arma una vez por imagen. */
function rotulos(ps: CapturePanel[], rs: Rect[], w: number, h: number, extra: string): HTMLCanvasElement {
  const out = lienzo(w, h), g = out.getContext('2d')!;
  ps.forEach((p, j) => {
    const r = rs[j]!, i = p.info, s = escalaDe(r), pal = i.pal && i.pal.stops.length > 1, ancho = anchoDe(r), bh = franjaDe(r, !!pal), by = r.y + r.h - bh;
    const k = r.w / Math.max(1, p.map.getContainer().clientWidth), letra = (peso: number, px: number) => (g.font = `${peso} ${Math.round(px * s)}px 'Archivo Variable', system-ui, sans-serif`);
    if (ps.length > 1) {
      g.fillStyle = '#05080f';
      if (r.x) g.fillRect(r.x - 2, r.y, 4, r.h);
      if (r.y) g.fillRect(r.x, r.y - 2, r.w, 4);
    }
    // Escala en km, arriba de la franja.
    const sc = scaleKm(p.map, Math.min(140, r.w / k / 4)), sx = r.x + 12 * s, sy = by - 12 * s;
    g.beginPath();
    g.moveTo(sx, sy - 4 * s); g.lineTo(sx, sy); g.lineTo(sx + sc.px * k, sy); g.lineTo(sx + sc.px * k, sy - 4 * s);
    g.lineWidth = 4 * s; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke();
    g.lineWidth = 1.6 * s; g.strokeStyle = '#111827'; g.stroke();
    letra(600, 10);
    g.textBaseline = 'bottom'; g.lineJoin = 'round'; g.lineWidth = 3 * s; g.strokeStyle = 'rgba(255,255,255,.9)'; g.fillStyle = '#111827';
    g.strokeText(`${sc.km} km`, sx + sc.px * k + 5 * s, sy + 2 * s);
    g.fillText(`${sc.km} km`, sx + sc.px * k + 5 * s, sy + 2 * s);
    // Franja: qué es, la hora (local y UTC), la escala de colores y de dónde sale.
    g.fillStyle = 'rgba(8,11,18,.88)';
    g.fillRect(r.x, by, r.w, bh);
    const px = r.x + 12 * s, pw = r.w - 24 * s, col = ancho && pal ? pw * 0.46 : pw;
    g.textBaseline = 'top';
    const hora = i.time === null ? (ps.length > 1 ? 'sin dato a esta hora' : '') : fmtTimes(i.time);
    letra(700, 12.5);
    g.fillStyle = '#fff';
    const tw = g.measureText(hora).width;
    g.fillText(`${i.title}${pal ? `, ${i.unit}` : ''}`, px, by + 9 * s, Math.max(60 * s, col - tw - 12 * s));
    g.fillStyle = '#facc15';
    g.textAlign = 'right';
    g.fillText(hora, px + col, by + 9 * s);
    g.textAlign = 'left';
    if (pal) colorBar(g, i, ancho ? px + pw * 0.5 : px, by + (ancho ? 13 : 33) * s, ancho ? pw * 0.5 : pw, 8 * s, s);
    letra(500, 9.5);
    g.fillStyle = '#a9b4c6';
    g.textBaseline = 'bottom';
    g.fillText(`${i.linea}${i.dibujos ? ' · Dibujos: análisis de quien lo comparte' : ''}${extra}${i.linea.includes('Datos:') ? '' : ' · Datos: NOAA'}`, px, by + bh - 7 * s, col);
  });
  const s = Math.min(w, h) / 560;
  g.font = `700 ${Math.round(13 * s)}px 'Archivo Variable', system-ui, sans-serif`;
  g.textBaseline = 'top'; g.lineJoin = 'round'; g.lineWidth = 3.5 * s;
  g.strokeStyle = 'rgba(255,255,255,.88)'; g.fillStyle = '#0f172a';
  g.strokeText('nubento.online', 14 * s, 12 * s);
  g.fillText('nubento.online', 14 * s, 12 * s);
  return out;
}

const MIN = 60_000;
/** Lleva la cámara a donde está la tormenta a esa hora. */
const mirar = (F: Foco | null, ps: CapturePanel[], t: number) => { if (F) for (const p of ps) p.map.jumpTo({ center: F.lugar(t) }); };
/** Pasa una vez por todo el camino para que el mapa de fondo ya esté bajado cuando la cámara llegue. */
async function recorrer(F: Foco, ps: CapturePanel[], ts: number[], corte: Corte) {
  const m = ps[0]!.map;
  let ult: { x: number; y: number } | null = null;
  for (const t of ts) {
    const p = m.project(F.lugar(t)), lado = Math.min(m.getContainer().clientWidth, m.getContainer().clientHeight);
    if (corte.cancelado || (ult && Math.hypot(p.x - m.project(m.getCenter()).x, p.y - m.project(m.getCenter()).y) < lado * 0.3)) continue;
    ult = p;
    mirar(F, ps, t);
    for (let k = 0; k < 40 && !ps.every((q) => q.map.areTilesLoaded()); k++) await new Promise((r) => setTimeout(r, 50));
  }
}
/** Dibujante de rayos: ubica todos una sola vez y después los pinta para cualquier hora. Si la cámara sigue una tormenta, se corren todos juntos con el mapa. */
function rayosEn(R: CaptureRayos | null, ps: CapturePanel[], rs: Rect[], desde: number, hasta: number, F: Foco | null = null) {
  if (!R) return () => {};
  const todos: { x: number; y: number; dx: number; dy: number; t: number; p: number }[] = [];
  const vivos = ps.map((p, i) => { const b = p.map.getBounds(); return { p, r: rs[i]!, k: rs[i]!.w / Math.max(1, p.map.getContainer().clientWidth), w: b.getWest(), e: b.getEast(), s: b.getSouth(), n: b.getNorth(), i, c: p.map.getCenter(), q: p.map.project(p.map.getCenter()) }; });
  const f0 = F?.lugar(desde);
  R.each(desde - R.ventana * MIN, hasta, (lon, lat, t) => {
    // Con cámara que se mueve, lo que va a entrar en cuadro mientras el rayo se ve.
    const f = F?.lugar(t), x = f ? f[0] - f0![0] : 0, y = f ? f[1] - f0![1] : 0;
    for (const v of vivos) {
      const mx = F ? (v.e - v.w) * 0.25 : 0, my = F ? (v.n - v.s) * 0.25 : 0;
      if (lon - x >= v.w - mx && lon - x <= v.e + mx && lat - y >= v.s - my && lat - y <= v.n + my) {
        const q = v.p.map.project([lon, lat]), u = R.vel(lon, lat, t), s = u ? v.p.map.project([lon + u[0], lat + u[1]]) : q;
        todos.push({ x: v.r.x + q.x * v.k, y: v.r.y + q.y * v.k, dx: (s.x - q.x) * v.k, dy: (s.y - q.y) * v.k, t, p: v.i });
      }
    }
  });
  todos.sort((a, b) => a.t - b.t);
  const z = ps[0]!.map.getZoom(), tam = SIZE_SCALE[R.tam] * (0.6 + 0.4 * Math.min(1, Math.max(0, (z - 3) / 6))) * vivos[0]!.k * 0.44;
  // Un dibujo por color, ya hecho: pintar miles es solo copiarlo.
  const sellos = AGE_CLASSES.map((c) => {
    const l = lienzo(Math.ceil(20 * tam), Math.ceil(26 * tam)), g = l.getContext('2d')!;
    g.scale(tam, tam);
    g.translate(2, 2);
    g.beginPath();
    if (R.punto) g.arc(8, 11, 4, 0, 7);
    else for (const [x, y] of [[10, 1], [2, 12.5], [7.5, 12.5], [5, 21], [14, 8.5], [8.5, 8.5]] as const) g.lineTo(x, y);
    g.closePath();
    g.lineJoin = 'round'; g.lineWidth = 2; g.strokeStyle = '#0f172a'; g.stroke();
    g.fillStyle = c.color; g.fill();
    return l;
  });
  return (g: CanvasRenderingContext2D, t: number, destello: boolean) => {
    const nuevos: typeof todos = [], mov = vivos.map((v) => { const a = F ? v.p.map.project(v.c) : v.q; return { x: (a.x - v.q.x) * v.k, y: (a.y - v.q.y) * v.k }; });
    for (const q of todos) {
      const m = (t - q.t) / MIN;
      if (m < 0) break;
      if (m >= R.ventana) continue;
      const l = sellos[AGE_CLASSES.findIndex((c) => m < c.max)]!;
      // El que está por salir se va apagando.
      g.globalAlpha = Math.min(1, (R.ventana - m) / 1.5);
      const d = mov[q.p]!, r = rs[q.p]!, n = Math.min(LLEVAR_MIN, m), x = q.x + d.x + q.dx * n, y = q.y + d.y + q.dy * n;
      if (F && (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h)) continue;
      g.drawImage(l, x - l.width / 2, y - l.height / 2);
      if (destello && m < 1.6) nuevos.push(q);
    }
    if (nuevos.length <= 250)
      for (const q of nuevos) {
        const n = (t - q.t) / MIN, f = n / 1.6;
        g.globalAlpha = 0.8 * (1 - f);
        g.lineWidth = 1.6 * tam;
        g.strokeStyle = '#fff';
        g.beginPath();
        g.arc(q.x + mov[q.p]!.x + q.dx * n, q.y + mov[q.p]!.y + q.dy * n, (5 + 13 * f) * tam, 0, 7);
        g.stroke();
      }
    g.globalAlpha = 1;
  };
}

const conRayos = (R: CaptureRayos | null, t: number) => (!R ? '' : R.falta(t) ? ' · Rayos: sin datos a esta hora' : ` · Rayos de los últimos ${R.ventana} min`);

/** Cuadros del video: los que tienen dato en todos los paneles (si no alcanza, los que haya); si pasan de `max`, salteados parejo. */
export function videoFrames(n: number, complete: (i: number) => boolean, max = 50): number[] {
  const all = Array.from({ length: n }, (_, i) => i);
  const full = all.filter(complete);
  const xs = full.length >= 2 ? full : all;
  return xs.length <= max ? xs : Array.from({ length: max }, (_, k) => xs[Math.round((k * (xs.length - 1)) / (max - 1))]!);
}

/** Primer y último cuadro entre dos horas. Si no quedan al menos dos (cambió la barra de tiempo), van todos. */
export function entreHoras(n: number, hora: (i: number) => number, desde: number | null, hasta: number | null): [number, number] {
  let a = 0, b = n - 1;
  if (desde !== null) while (a < n && hora(a) < desde) a++;
  if (hasta !== null) while (b >= 0 && hora(b) > hasta) b--;
  return b - a >= 1 ? [a, b] : [0, n - 1];
}

/** Qué cuadros van, cuántos segundos dura el paso entre dos y cuánto dura todo. */
export function planDe(src: CaptureSource, q: Pedido): { idx: number[]; paso: number; seg: number } {
  const [a, b] = entreHoras(src.count(), (i) => src.time(i), q.desde, q.hasta), M = src.megas(), F = src.foco();
  const idx = videoFrames(b - a + 1, (i) => src.complete(a + i)).map((i) => a + i);
  // Con megarrayos va más lento (hasta 4 veces), sin que un video de muchas horas se haga eterno.
  const k = PASO_MS[q.velocidad] / 1000, base = k * Math.min(1, CUADROS_LARGO / idx.length), paso = M ? Math.max(base, Math.min(4, 36 / idx.length) * k) : base;
  return { idx, paso, seg: (idx.length - 1) * paso + (M ? 3 : 2) + (F && q.acercar ? ACERCA_S + 0.5 : 0) };
}
/** Lo que tarda la cámara en acercarse a la tormenta, y desde cuántos niveles de zoom más lejos. */
const ACERCA_S = 2.4, LEJOS = 1.3;

/** Hasta qué zoom se puede alejar un mapa de `w`×`h` centrado en `c` sin que se vea dónde termina la imagen del satélite. */
export function zoomMinimo([lon, lat]: [number, number], w: number, arriba: number, abajo: number): number {
  const Y = (l: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360)) / (2 * Math.PI), R = SAT_REGION;
  const z = (px: number, d: number) => Math.log2(px / (512 * Math.max(d, 1e-6)));
  return Math.max(z(w / 2, (lon - R.w) / 360), z(w / 2, (R.e - lon) / 360), z(arriba, Y(lat) - Y(R.n)), z(abajo, Y(R.s) - Y(lat)));
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

const FALTAN = 'las imágenes no terminaron de bajar. Probá de nuevo en un minuto';
export async function crear(src: CaptureSource, q: Pedido, avance: (f: number) => void, corte: Corte): Promise<Archivo> {
  const volver = src.index(), { w, h } = FORMATOS[q.formato];
  await document.fonts.load("700 20px 'Archivo Variable'").catch(() => {});
  await src.begin(q.animacion && src.count() > 1);
  try {
    return await conMedida(src, q.formato, async (rs) => {
      const nombre = `nubento-${src.product()}-${stamp()}-${FORMATOS[q.formato].nombre.toLowerCase()}`;
      if (!q.animacion || src.count() < 2) {
        const F = src.foco();
        mirar(F, src.panels(), src.time(volver));
        if (!(await src.go(volver))) throw new Error(FALTAN);
        const ps = src.panels(), out = mapas(ps, rs, w, h), g = out.getContext('2d')!, t = src.horaRayos(), R = src.rayos();
        await R?.preparar(t - 30 * MIN, t);
        rayosEn(R, ps, rs, t, t)(g, t, false);
        g.drawImage(rotulos(ps, rs, w, h, conRayos(R, t) + src.notas(src.time(volver))), 0, 0);
        F?.recuadro(g, src.time(volver), ...esquina(w, h));
        const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'));
        if (!blob) throw new Error('el navegador no pudo armar la imagen');
        return { blob, nombre: `${nombre}.png` };
      }
      const salida = q.gif ? await gif(w, h) : await mp4(w, h, planDe(src, q).seg);
      try {
        await grabar(src, q, rs, w, h, salida, avance, corte);
        return { blob: await salida.fin(), nombre: `${nombre}.${q.gif ? 'gif' : 'mp4'}` };
      } finally {
        salida.cortar?.();
      }
    });
  } finally {
    await src.go(volver).catch(() => {});
    src.end();
  }
}

interface Salida {
  fps: number;
  /** Agrega un cuadro que dura `n` pasos. */
  cuadro(c: HTMLCanvasElement, n: number): Promise<void>;
  fin(): Promise<Blob>;
  /** Se cortó o falló: soltar lo que esté usando. */
  cortar?(): void;
}

/** Suave al salir y al llegar. */
export const suave = (f: number) => f * f * (3 - 2 * f);

/** Dónde va el recuadro de la tormenta: debajo del nombre de la web. */
const esquina = (w: number, h: number): [number, number, number] => { const s = Math.min(w, h) / 560; return [14 * s, 36 * s, s * 1.15]; };

async function grabar(src: CaptureSource, q: Pedido, rs: Rect[], w: number, h: number, sal: Salida, avance: (f: number) => void, corte: Corte) {
  const { idx, paso } = planDe(src, q), R = src.rayos(), F = src.foco(), M = src.megas();
  if (F) await recorrer(F, src.panels(), idx.map((i) => src.time(i)), corte);
  const out = lienzo(w, h), g = out.getContext('2d')!, n = Math.max(2, Math.round(paso * sal.fps));
  /** Segundos de video ya armados: a ese ritmo crecen los megarrayos, no al de las horas que pasan. */
  let seg = 0;
  const sale = async (veces: number) => { await sal.cuadro(out, veces); seg += veces / sal.fps; };
  const megas = (t: number) => { if (M?.avanzar(t, seg)) src.panels().forEach((p, i) => M.pintar(g, p.map, seg, rs[i]!, rs[i]!.w / Math.max(1, p.map.getContainer().clientWidth))); };
  let hechos = 0, faltan = 0, a: { c: HTMLCanvasElement; r: HTMLCanvasElement; t: number; i: number } | null = null, rayos: ReturnType<typeof rayosEn> = () => {};
  /** Con las nubes a mitad de camino; `cola`: cómo terminó el paso anterior, que se apaga (los frentes y avisos cambian de golpe). */
  const medio = lienzo(w, h), cola = lienzo(w, h);
  let hayCola = false, colaEn: { de: [number, number]; x: number; y: number } | null = null;
  const enPantalla = (q: [number, number]) => src.panels()[0]!.map.project(q);
  const pintarMovido = (de: { c: HTMLCanvasElement; r: HTMLCanvasElement; t: number }, hasta: number, k: number, total: number) => {
    const f = k / n, queda = 1 - (k + 1) / 5;
    g.globalAlpha = 1;
    g.drawImage(medio, 0, 0);
    if (hayCola && queda > 0) {
      // Con la cámara andando, lo anterior se corre lo mismo que el mapa: si no, los nombres se verían dobles.
      const p = colaEn && enPantalla(colaEn.de), z = rs[0]!.w / Math.max(1, src.panels()[0]!.map.getContainer().clientWidth);
      g.globalAlpha = queda;
      g.drawImage(cola, p ? (p.x - colaEn!.x) * z : 0, p ? (p.y - colaEn!.y) * z : 0);
      g.globalAlpha = 1;
    }
    rayos(g, de.t + (hasta - de.t) * f, true);
    megas(de.t + (hasta - de.t) * f);
    g.drawImage(de.r, 0, 0);
    F?.recuadro(g, de.t + (hasta - de.t) * f, ...esquina(w, h));
    marca(total);
  };
  const marca = (total: number) => {
    // Por dónde va la animación.
    g.fillStyle = 'rgba(255,255,255,.22)';
    g.fillRect(0, h - 6, w, 6);
    g.fillStyle = '#38bdf8';
    g.fillRect(0, h - 6, w * total, 6);
  };
  const pintar = (b: { c: HTMLCanvasElement; r: HTMLCanvasElement; t: number }, f: number, total: number) => {
    const de = a ?? b;
    g.globalAlpha = 1;
    g.drawImage(de.c, 0, 0);
    if (f > 0) {
      g.globalAlpha = suave(f);
      g.drawImage(b.c, 0, 0);
      g.globalAlpha = 1;
    }
    rayos(g, de.t + (b.t - de.t) * f, true);
    megas(de.t + (b.t - de.t) * f);
    g.drawImage((f < 0.5 ? de : b).r, 0, 0);
    F?.recuadro(g, de.t + (b.t - de.t) * f, ...esquina(w, h));
    marca(total);
  };
  let sigue: Promise<boolean> | null = null;
  try {
    for (const [j, i] of idx.entries()) {
      if (corte.cancelado) throw new Cancelado();
      let movido = false;
      if (a && !sigue && (await src.previa(a.i, i))) {
        const ps = src.panels(), hasta = src.time(i);
        for (let k = 1; k < n; k++) {
          if (corte.cancelado) throw new Cancelado();
          // Tan lento, las nubes se corren cuadro por medio y no se nota: el video se arma en la mitad de tiempo.
          if (!M || F || k % 2 || k === n - 1) {
            mirar(F, ps, a.t + (hasta - a.t) * (k / n));
            await src.entre(a.i, i, k / n);
            mapas(ps, rs, w, h, medio);
          }
          pintarMovido(a, hasta, k, (j - 1 + k / n) / (idx.length - 1));
          await sale(1);
        }
        cola.getContext('2d')!.drawImage(medio, 0, 0);
        movido = true;
        // Con varios paneles y la cámara andando no se puede correr cada uno por su lado: va directo.
        hayCola = !F || ps.length === 1;
        if (F) { const de = F.lugar(hasta), p = enPantalla(de); colaEn = { de, x: p.x, y: p.y }; }
      }
      if (!sigue) mirar(F, src.panels(), src.time(i));
      const lista: boolean = await (sigue ?? src.go(i));
      sigue = null;
      // Una imagen que no terminó de bajar se saltea: mejor un cuadro menos que uno vacío.
      if (!lista) {
        if (++faltan >= 3 && hechos < 2) throw new Error(FALTAN);
        avance((j + 1) / idx.length);
        continue;
      }
      hechos++;
      const ps = src.panels(), t = src.time(i);
      if (hechos === 1) await R?.preparar(t, src.time(idx.at(-1)!));
      if (hechos === 1) rayos = rayosEn(R, ps, rs, t, src.time(idx.at(-1)!), F);
      const b = { c: mapas(ps, rs, w, h), r: rotulos(ps, rs, w, h, conRayos(R, t) + src.notas(t)), t, i };
      // Sin nubes que correr se pasa con un fundido, y mientras tanto el mapa ya va poniendo la que sigue.
      if (a && !movido && !F && j + 1 < idx.length) sigue = src.go(idx[j + 1]!);
      if (hechos === 1 && F && q.acercar) {
        const cerca = ps.map((p) => p.map.getZoom()), pie = conRayos(R, t) + src.notas(t), pasos = Math.round(ACERCA_S * sal.fps);
        const lejos = ps.map((p, k) => {
          const e = p.map.getContainer(), alto = e.clientHeight, y = (alto - (p.map.getPadding().bottom ?? 0)) / 2;
          return Math.min(cerca[k]!, Math.max(cerca[k]! - LEJOS, zoomMinimo(F.lugar(t), e.clientWidth, y, alto - y) + 0.05));
        });
        const poner = async (f: number, espera: number) => {
          ps.forEach((p, k) => p.map.jumpTo({ center: F.lugar(t), zoom: lejos[k]! * (1 - f) + cerca[k]! * f }));
          // Recién al dibujar el mapa pide lo que le falta: antes de eso dice que está todo.
          for (const hasta = performance.now() + espera; ; ) {
            for (const p of ps) p.map.redraw();
            const listo = ps.every((p) => entero(p.map));
            if (listo || corte.cancelado || performance.now() > hasta) return listo;
            await new Promise((r) => setTimeout(r, 16));
          }
        };
        // Una pasada antes, para que el fondo de cada altura ya esté bajado. Si lo de lejos no llega, empieza de cerca: nunca con huecos.
        let listo = lejos.some((z, k) => cerca[k]! - z > 0.3);
        for (let k = 1; k <= 4 && listo; k++) listo = await poner(1 - k / 4, 8000);
        for (let k = 0; k <= pasos && listo; k++) {
          if (corte.cancelado) throw new Cancelado();
          await poner(suave(k / pasos), 3000);
          mapas(ps, rs, w, h, medio);
          g.globalAlpha = 1;
          g.drawImage(medio, 0, 0);
          rayosEn(R, ps, rs, t, t)(g, t, true);
          g.drawImage(rotulos(ps, rs, w, h, pie), 0, 0);
          F.recuadro(g, t, ...esquina(w, h));
          marca(0);
          await sale(k ? 1 : Math.round(sal.fps * 0.5));
        }
        ps.forEach((p, k) => p.map.jumpTo({ center: F.lugar(t), zoom: cerca[k]! }));
      }
      if (!a) {
        pintar(b, 0, 0);
        await sale(Math.round(sal.fps * 0.4));
      } else if (movido) {
        // El primer cuadro del paso que sigue ya se corre: acá va la imagen real, con lo que cambió encima apagándose.
        medio.getContext('2d')!.drawImage(b.c, 0, 0);
        pintarMovido(b, b.t, 0, j / (idx.length - 1));
        await sale(1);
      } else
        for (let k = 1; k <= n; k++) {
          if (corte.cancelado) throw new Cancelado();
          pintar(b, k / n, (j - 1 + k / n) / (idx.length - 1));
          await sale(1);
        }
      a = b;
      avance((j + 1) / idx.length);
    }
  } finally {
    // Que no quede un cuadro a medio poner si se corta.
    await (sigue as Promise<boolean> | null)?.catch(() => false);
  }
  if (hechos < 2) throw new Error(FALTAN);
  if (hayCola && a) for (let k = 1; k < 5; k++) (pintarMovido(a, (a as { t: number }).t, k, 1), await sale(1));
  // Los megarrayos que venían creciendo terminan de verse.
  if (M && a) for (let k = 0; k < sal.fps * 2.6; k++) (pintar(a, 0, 1), await sale(1));
  else await sale(Math.round(sal.fps * 1.6));
}

/** ¿Puede este navegador armar un MP4 común (H.264)? Los celulares de los últimos años, sí; si no, queda el GIF. */
export const canMakeVideo = () => typeof VideoEncoder !== 'undefined';

/** MP4 H.264 estándar (cuadros fijos, índice al principio): lo abren la galería del celu, WhatsApp, Instagram, etc. */
/** Lo que pesa como mucho un video, y el detalle por segundo que alcanza para que las nubes no «latan» (medido). */
const PESO_MAX = 14e6, BITS = [2.5e6, 6e6] as const;

async function mp4(w: number, h: number, seg: number): Promise<Salida> {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeVideo } = await import('mediabunny');
  const FPS = 30;
  // La medida más grande que acepta el codificador del equipo (siempre par).
  let W = 0, H = 0;
  for (const max of [1920, 1280, 854]) {
    const k = Math.min(1, max / Math.max(w, h)), a = Math.round((w * k) / 2) * 2, b = Math.round((h * k) / 2) * 2;
    if (await canEncodeVideo('avc', { width: a, height: b }).catch(() => false)) {
      [W, H] = [a, b];
      break;
    }
  }
  if (!W) throw new Error('este navegador no puede armar el video. Elegí GIF');
  const vc = lienzo(W, H), g = vc.getContext('2d', { alpha: false })!;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  // Empezando de cero más seguido, la imagen «late» en las nubes lisas. Uno largo reparte el peso, sin bajar del mínimo.
  const bitrate = Math.round(Math.max(BITS[0], Math.min(BITS[1], (PESO_MAX * 8) / seg)));
  const video = new CanvasSource(vc, { codec: 'avc', bitrate, keyFrameInterval: 10 });
  output.addVideoTrack(video, { frameRate: FPS });
  await output.start();
  let t = 0;
  return {
    fps: FPS,
    async cuadro(c, n) {
      g.drawImage(c, 0, 0, W, H);
      for (let k = 0; k < n; k++, t++) await video.add(t / FPS, 1 / FPS);
    },
    async fin() {
      await output.finalize();
      const buf = (output.target as InstanceType<typeof BufferTarget>).buffer;
      if (!buf) throw new Error('no se pudo armar el video');
      return new Blob([buf], { type: 'video/mp4' });
    },
  };
}

/** GIF: anda en todos lados, pero pesa más y tiene 256 colores; por eso va más chico y con menos cuadros. */
async function gif(w: number, h: number): Promise<Salida> {
  const FPS = 8, k = 720 / Math.max(w, h), W = Math.round(w * k), H = Math.round(h * k);
  const c2 = lienzo(W, H), g = c2.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  // Comprimir es lo más lento: se reparte entre varios núcleos, dejando uno para la pantalla.
  const partes: Uint8Array<ArrayBuffer>[] = [], obreros: Worker[] = [], libres: Worker[] = [];
  let id = 0, falla: Error | null = null, avisar: () => void = () => {};
  const suelta = (o: Worker, e: string) => {
    if (e) falla ??= new Error(e);
    libres.push(o);
    avisar();
  };
  for (let i = Math.min(6, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)); i > 0; i--) {
    const o = new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' });
    o.onmessage = (e: MessageEvent<{ id: number; r: Uint8Array<ArrayBuffer> | null; error: string }>) => {
      if (e.data.r) partes[e.data.id] = e.data.r;
      suelta(o, e.data.error);
    };
    o.onerror = () => suelta(o, 'el navegador no pudo armar el GIF');
    obreros.push(o);
    libres.push(o);
  }
  /** Espera a que queden libres `n`. */
  const esperar = async (n: number) => {
    while (libres.length < n && !falla) await new Promise<void>((r) => (avisar = r));
    if (falla) throw falla;
  };
  return {
    fps: FPS,
    async cuadro(c, n) {
      await esperar(1);
      g.drawImage(c, 0, 0, W, H);
      const px = g.getImageData(0, 0, W, H).data;
      libres.pop()!.postMessage({ id: id++, px, w: W, h: H, delay: (n * 1000) / FPS }, [px.buffer]);
    },
    async fin() {
      await esperar(obreros.length);
      return new Blob([...partes, new Uint8Array([0x3b])], { type: 'image/gif' });
    },
    cortar() {
      for (const o of obreros) o.terminate();
    },
  };
}

export async function copyLink(url: string): Promise<'compartido' | 'copiado' | 'error'> {
  if (matchMedia('(pointer: coarse)').matches && navigator.share) {
    try {
      await navigator.share({ url, title: 'Nubento' });
      return 'compartido';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'error';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copiado';
  } catch {
    prompt('Copiá este link:', url);
    return 'copiado';
  }
}
