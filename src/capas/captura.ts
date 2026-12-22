/**
 * Guardar y compartir el mapa: imagen (PNG) y animación (video) con lo que se ve, la hora, la escala de colores y la
 * fuente, y un link que abre Nubento en el mismo lugar y con lo mismo. La marca «nubento.online» va chiquita arriba a
 * la izquierda, en texto, para no tapar nada.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { colorAt, type Palette } from './paletas.ts';

export interface CaptureInfo {
  title: string;
  /** Hora del cuadro (ms) o null. */
  time: number | null;
  /** Qué clase de dato es (abajo a la izquierda). */
  linea: string;
  unit: string;
  pal: Palette | null;
  /** Extremos de la escala. */
  range: [number, number];
  ticks: number[];
}

export interface CapturePanel {
  map: MlMap;
  info: CaptureInfo;
}

export interface CaptureSource {
  count(): number;
  index(): number;
  /** Espera a que los paneles estén listos y frena la actualización automática (no puede cambiar la lista de cuadros a mitad del video). */
  begin(): Promise<void>;
  end(): void;
  /** ¿Hay dato de esa hora en todos los paneles? */
  complete(i: number): boolean;
  /** Muestra el cuadro i (en todos los paneles) y espera a que esté cargado. */
  go(i: number): Promise<void>;
  /** El mapa principal primero; después los paneles de la pantalla dividida. */
  panels(): CapturePanel[];
  product(): string;
}

/** Lo que dibujó el mapa, copiado justo después de dibujar (sin preserveDrawingBuffer, que gasta memoria). */
function grab(map: MlMap): HTMLCanvasElement {
  // Dibuja ya mismo y copia en el mismo paso: después el navegador puede vaciar el lienzo (saldría en blanco).
  map.redraw();
  const src = map.getCanvas();
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')!.drawImage(src, 0, 0);
  return c;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
function fmtTimes(t: number | null): string {
  if (t === null) return '';
  const d = new Date(t);
  const local = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return `${local} · ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}Z`;
}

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
  const st = i.pal!.stops, k0 = i.pal!.scale || 1;
  const lo = i.range[0] * k0, hi = i.range[1] * k0;
  g.fillStyle = '#000';
  g.fillRect(x - 1, y - 1, w + 2, h + 2);
  // Logarítmica, como la del mapa.
  const pos = (v: number) => Math.log(v / lo) / Math.log(hi / lo);
  const n = Math.round(w);
  for (let k = 0; k < n; k++) {
    const c = colorAt(st, lo * Math.pow(hi / lo, k / Math.max(1, n - 1)));
    g.fillStyle = c && c[3] ? `rgb(${c[0]},${c[1]},${c[2]})` : '#1f2937';
    g.fillRect(x + k, y, 1.5, h);
  }
  g.fillStyle = '#e5e7eb';
  g.font = `${Math.round(9.5 * s)}px system-ui, sans-serif`;
  g.textBaseline = 'top';
  const ticks = i.ticks.map((t) => t * k0).filter((t) => t >= lo && t <= hi);
  for (const t of ticks) {
    const tx = x + pos(t) * w;
    g.fillRect(tx, y + h, 1, 3 * s);
    const txt = String(Math.round((t / k0) * 10) / 10);
    const tw = g.measureText(txt).width;
    g.fillText(txt, Math.min(x + w - tw, Math.max(x, tx - tw / 2)), y + h + 3.5 * s);
  }
}

/** Arma la imagen: cada panel en su lugar, con su barra de datos abajo; «nubento.online» chiquito arriba a la izquierda. */
function compose(out: HTMLCanvasElement, shots: { p: CapturePanel; c: HTMLCanvasElement }[]) {
  const rects = shots.map(({ p }) => p.map.getContainer().getBoundingClientRect());
  const ux = Math.min(...rects.map((r) => r.left));
  const uy = Math.min(...rects.map((r) => r.top));
  const k = shots[0]!.c.width / Math.max(1, rects[0]!.width);
  out.width = Math.round((Math.max(...rects.map((r) => r.right)) - ux) * k);
  out.height = Math.round((Math.max(...rects.map((r) => r.bottom)) - uy) * k);
  const g = out.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, out.width, out.height);
  shots.forEach(({ p, c }, j) => {
    const r = rects[j]!;
    const x0 = Math.round((r.left - ux) * k);
    const y0 = Math.round((r.top - uy) * k);
    const w = Math.round(r.width * k);
    const h = Math.round(r.height * k);
    g.drawImage(c, x0, y0, w, h);
    // Separación entre paneles.
    if (shots.length > 1) {
      g.strokeStyle = '#000';
      g.lineWidth = 2 * k;
      g.strokeRect(x0, y0, w, h);
    }
    const i = p.info;
    const s = Math.max(1, Math.min(2.6, w / 560)) * Math.min(1.2, k);
    const bh = (i.pal ? 80 : 46) * s;
    const by = y0 + h - bh;
    // Barra de escala (km), arriba de la franja.
    const sc = scaleKm(p.map, Math.min(140, r.width / 4));
    const sx = x0 + 10 * s;
    const sy = by - 12 * s;
    g.lineWidth = 4 * s;
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.beginPath();
    g.moveTo(sx, sy - 4 * s); g.lineTo(sx, sy); g.lineTo(sx + sc.px * k, sy); g.lineTo(sx + sc.px * k, sy - 4 * s);
    g.stroke();
    g.lineWidth = 1.6 * s;
    g.strokeStyle = '#111827';
    g.stroke();
    g.font = `600 ${Math.round(10 * s)}px system-ui, sans-serif`;
    g.textBaseline = 'bottom';
    g.lineWidth = 3 * s;
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.strokeText(`${sc.km} km`, sx + sc.px * k + 5 * s, sy + 2 * s);
    g.fillStyle = '#111827';
    g.fillText(`${sc.km} km`, sx + sc.px * k + 5 * s, sy + 2 * s);
    // Franja de datos (como los visores profesionales): producto, hora local y UTC, escala y fuente.
    g.fillStyle = 'rgba(8,11,18,.86)';
    g.fillRect(x0, by, w, bh);
    g.fillStyle = '#38bdf8';
    g.fillRect(x0, by, w, 2 * s);
    const px = x0 + 9 * s;
    const pw = w - 18 * s;
    g.textBaseline = 'top';
    // Una línea por dato: producto (con unidad), hora (local y UTC), escala de colores; sin amontonar.
    const title = `${i.title}${i.pal ? ` [${i.pal.units || i.unit}]` : ''}`;
    g.font = `700 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
    g.fillStyle = '#fff';
    g.fillText(title, px, by + 6 * s, pw);
    g.font = `600 ${Math.round(10.5 * s)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    g.fillStyle = '#facc15';
    g.fillText(i.time === null && shots.length > 1 ? 'sin dato a esta hora' : fmtTimes(i.time), px, by + 23 * s, pw);
    if (i.pal && i.pal.stops.length > 1) colorBar(g, i, px, by + 42 * s, pw, 8 * s, s);
    g.font = `${Math.round(9.5 * s)}px system-ui, sans-serif`;
    g.fillStyle = '#94a3b8';
    g.textBaseline = 'bottom';
    g.fillText(i.linea, px, by + bh - 4 * s, pw * 0.65);
    g.textAlign = 'right';
    g.fillText('Datos: NOAA', px + pw, by + bh - 4 * s);
    g.textAlign = 'left';
  });
  // Marca: chiquita, arriba a la izquierda, en texto.
  const s = Math.max(1, Math.min(2.4, out.width / 900));
  g.font = `600 ${Math.round(12 * s)}px system-ui, sans-serif`;
  g.textBaseline = 'top';
  g.lineJoin = 'round';
  g.lineWidth = 3 * s;
  g.strokeStyle = 'rgba(255,255,255,.85)';
  g.strokeText('nubento.online', 8 * s, 7 * s);
  g.fillStyle = 'rgba(15,23,42,.85)';
  g.fillText('nubento.online', 8 * s, 7 * s);
}

/** Todos los paneles en el mismo instante. */
function shoot(src: CaptureSource, out: HTMLCanvasElement) {
  compose(out, src.panels().map((p) => ({ p, c: grab(p.map) })));
}

/** Cuadros del video: los últimos 15 que tienen dato en todos los paneles (si no alcanza, los últimos 15 que haya). */
export function videoFrames(n: number, complete: (i: number) => boolean, max = 15): number[] {
  const all = Array.from({ length: n }, (_, i) => i);
  const full = all.filter(complete);
  return (full.length >= 2 ? full : all).slice(-max);
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** Comparte el archivo (celular) o lo descarga. */
async function deliver(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ files: [file], title: 'Nubento' });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

/** Encaja la imagen en 9:16 (vertical, para celu y stories) o 16:9 (horizontal), con fondo oscuro, sin recortar nada. */
function fitOrientation(src: HTMLCanvasElement, orient: 'v' | 'h'): HTMLCanvasElement {
  const W = src.width, H = src.height;
  const tw = orient === 'v' ? Math.max(W, Math.round((H * 9) / 16)) : Math.max(W, Math.round((H * 16) / 9));
  const th = orient === 'v' ? Math.max(H, Math.round((W * 16) / 9)) : H;
  const out = document.createElement('canvas');
  out.width = tw;
  out.height = th;
  const g = out.getContext('2d')!;
  g.fillStyle = '#05080f';
  g.fillRect(0, 0, tw, th);
  const k = Math.min(tw / W, th / H);
  g.drawImage(src, (tw - W * k) / 2, (th - H * k) / 2, W * k, H * k);
  return out;
}

export async function saveImage(src: CaptureSource, orient: 'v' | 'h' | null = null) {
  const shot = document.createElement('canvas');
  shoot(src, shot);
  const out = orient ? fitOrientation(shot, orient) : shot;
  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'));
  if (blob) await deliver(blob, `nubento-${src.product()}-${stamp()}${orient ? `-${orient === 'v' ? 'vertical' : 'horizontal'}` : ''}.png`);
}

const FRAME_HOLD_MS = 450;
const LAST_HOLD_MS = 1500;
/** Cuadros por segundo del video: fijos (los celulares y WhatsApp no se llevan bien con los variables). */
const VIDEO_FPS = 15;

/** ¿Puede este navegador armar un MP4 común (H.264)? Los celulares de los últimos años, sí. */
export const canMakeVideo = () => typeof VideoEncoder !== 'undefined';

/** Tamaño par que el codificador H.264 del equipo acepta (de mayor a menor), o null. */
async function videoSize(w: number, h: number): Promise<[number, number] | null> {
  const { canEncodeVideo } = await import('mediabunny');
  for (const max of [1920, 1280, 854]) {
    const k = Math.min(1, max / Math.max(w, h));
    const W = Math.floor((w * k) / 2) * 2, H = Math.floor((h * k) / 2) * 2;
    if (await canEncodeVideo('avc', { width: W, height: H }).catch(() => false)) return [W, H];
  }
  return null;
}

/**
 * Graba la animación (hasta los últimos 15 cuadros) como video. `progress` recibe 0..1.
 * Con WebCodecs: MP4 H.264 estándar (yuv420p, cuadros por segundo fijos, índice al principio): se reproduce en la
 * galería del celu, WhatsApp, Instagram, etc. Si el navegador no tiene WebCodecs, se graba la pantalla (compu).
 */
export async function saveAnimation(src: CaptureSource, progress: (f: number) => void) {
  const n = src.count();
  if (n < 2) return saveImage(src);
  const back = src.index();
  const out = document.createElement('canvas');
  await src.begin();
  try {
    const idx = videoFrames(n, (i) => src.complete(i));
    await src.go(idx[0]!);
    shoot(src, out);
    const size = canMakeVideo() ? await videoSize(out.width, out.height) : null;
    if (size) await encodeMp4(src, out, idx, size, progress);
    // En el celu la grabación de pantalla sale en un formato que muchos no abren: mejor avisar que dar un archivo roto.
    else if (matchMedia('(pointer: coarse)').matches) throw new Error('Este navegador no puede armar el video. Probá con Chrome o Safari actualizados.');
    else await recordScreen(src, out, idx, progress);
  } finally {
    await src.go(back);
    src.end();
  }
}

async function encodeMp4(src: CaptureSource, out: HTMLCanvasElement, idx: number[], [W, H]: [number, number], progress: (f: number) => void) {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH } = await import('mediabunny');
  const vc = document.createElement('canvas');
  vc.width = W;
  vc.height = H;
  const g = vc.getContext('2d')!;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(vc, { codec: 'avc', bitrate: QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: VIDEO_FPS });
  await output.start();
  let t = 0;
  for (const [j, i] of idx.entries()) {
    if (j > 0) {
      await src.go(i);
      shoot(src, out);
    }
    g.drawImage(out, 0, 0, W, H);
    const reps = Math.round(((j === idx.length - 1 ? LAST_HOLD_MS : FRAME_HOLD_MS) / 1000) * VIDEO_FPS);
    for (let k = 0; k < reps; k++) {
      await video.add(t, 1 / VIDEO_FPS);
      t += 1 / VIDEO_FPS;
    }
    progress((j + 1) / idx.length);
  }
  await output.finalize();
  const buf = (output.target as InstanceType<typeof BufferTarget>).buffer;
  if (!buf) throw new Error('No se pudo armar el video.');
  await deliver(new Blob([buf], { type: 'video/mp4' }), `nubento-${src.product()}-${stamp()}.mp4`);
}

/** Respaldo para navegadores sin WebCodecs: graba el lienzo en tiempo real. */
async function recordScreen(src: CaptureSource, out: HTMLCanvasElement, idx: number[], progress: (f: number) => void) {
  const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error('Este navegador no puede grabar video. Probá con Chrome.');
  const stream = out.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (const [j, i] of idx.entries()) {
    if (j > 0) {
      await src.go(i);
      shoot(src, out);
    }
    progress((j + 1) / idx.length);
    await sleep(j === idx.length - 1 ? LAST_HOLD_MS : FRAME_HOLD_MS);
  }
  rec.stop();
  await done;
  stream.getTracks().forEach((tr) => tr.stop());
  const type = mime.split(';')[0]!;
  await deliver(new Blob(parts, { type }), `nubento-${src.product()}-${stamp()}.${type === 'video/mp4' ? 'mp4' : 'webm'}`);
}

/** Link que abre Nubento en este lugar, zoom y producto. */
export function shareLink(map: MlMap, product: string): string {
  const c = map.getCenter();
  return `${location.origin}/#r=${c.lat.toFixed(3)},${c.lng.toFixed(3)},${map.getZoom().toFixed(1)},${product}`;
}

export function parseLink(hash: string): { lat: number; lng: number; zoom: number; product: string } | null {
  const m = /^#r=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?),([\w-]+)$/.exec(hash);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  const zoom = Number(m[3]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || zoom > 16) return null;
  return { lat, lng, zoom, product: m[4]! };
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
