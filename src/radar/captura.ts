/**
 * Guardar y compartir el radar: imagen (PNG) y animación (video) con el producto, la hora, los radares y la escala de
 * colores, y un link que abre Nubento en el mismo lugar y producto. La marca «nubento.online» va chiquita arriba a
 * la izquierda, en texto, para no tapar nada.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { colorAt, type Palette } from './paletas.ts';

export interface CaptureInfo {
  title: string;
  when: string;
  radars: string;
  unit: string;
  pal: Palette | null;
  ticks: number[];
  derived: boolean;
}

export interface CaptureSource {
  map: MlMap;
  count(): number;
  index(): number;
  /** Muestra el cuadro i y espera a que esté cargado. */
  go(i: number): Promise<void>;
  info(): CaptureInfo;
  product(): string;
}

/** Lo que dibujó el mapa, copiado justo después de dibujar (sin preserveDrawingBuffer, que gasta memoria). */
function grab(map: MlMap): Promise<HTMLCanvasElement> {
  return new Promise((res) => {
    map.once('render', () => {
      const src = map.getCanvas();
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      c.getContext('2d')!.drawImage(src, 0, 0);
      res(c);
    });
    map.triggerRepaint();
  });
}

function compose(out: HTMLCanvasElement, base: HTMLCanvasElement, i: CaptureInfo) {
  out.width = base.width;
  out.height = base.height;
  const g = out.getContext('2d')!;
  g.drawImage(base, 0, 0);
  const W = out.width;
  const s = Math.max(1, Math.min(2.4, W / 700));
  // Marca: chiquita, arriba a la izquierda.
  g.font = `600 ${Math.round(12 * s)}px system-ui, sans-serif`;
  g.textBaseline = 'top';
  // Contorno claro + letra oscura: se lee sobre mapa claro u oscuro sin poner un cartel.
  g.lineJoin = 'round';
  g.lineWidth = 3 * s;
  g.strokeStyle = 'rgba(255,255,255,.85)';
  g.strokeText('nubento.online', 8 * s, 7 * s);
  g.fillStyle = 'rgba(15,23,42,.85)';
  g.fillText('nubento.online', 8 * s, 7 * s);
  // Abajo a la izquierda: producto, hora, radares y escala.
  const pad = 8 * s;
  const bw = Math.min(W - 2 * pad, 330 * s);
  const bh = (i.pal ? 76 : 48) * s;
  const x0 = pad;
  const y0 = out.height - bh - pad;
  g.fillStyle = 'rgba(10,14,22,.78)';
  g.beginPath();
  g.roundRect(x0, y0, bw, bh, 8 * s);
  g.fill();
  g.fillStyle = '#fff';
  g.font = `700 ${Math.round(13 * s)}px system-ui, sans-serif`;
  g.fillText(`${i.title}${i.pal ? ` · ${i.pal.units || i.unit}` : ''}${i.derived ? ' (calculado por Nubento)' : ''}`, x0 + 9 * s, y0 + 7 * s, bw - 18 * s);
  g.fillStyle = '#cbd5e1';
  g.font = `${Math.round(11 * s)}px system-ui, sans-serif`;
  g.fillText(`${i.when} · ${i.radars}`, x0 + 9 * s, y0 + 25 * s, bw - 18 * s);
  if (i.pal && i.pal.stops.length > 1) {
    const st = i.pal.stops;
    const lo = st[0]!.v;
    const hi = st[st.length - 1]!.v;
    const bx = x0 + 9 * s;
    const by = y0 + 44 * s;
    const bwid = bw - 18 * s;
    const n = Math.round(bwid);
    for (let k = 0; k < n; k++) {
      const c = colorAt(st, lo + ((hi - lo) * k) / (n - 1));
      if (!c || !c[3]) continue;
      g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${c[3] / 255})`;
      g.fillRect(bx + k, by, 1.5, 10 * s);
    }
    g.fillStyle = '#e2e8f0';
    g.font = `${Math.round(10 * s)}px system-ui, sans-serif`;
    const ticks = i.ticks.map((t) => t * (i.pal!.scale || 1)).filter((t) => t >= lo && t <= hi);
    for (const t of ticks) {
      const tx = bx + ((t - lo) / (hi - lo)) * bwid;
      const txt = String(Math.round(t * 10) / 10);
      g.fillText(txt, Math.min(bx + bwid - g.measureText(txt).width, Math.max(bx, tx - g.measureText(txt).width / 2)), by + 13 * s);
    }
  }
  g.fillStyle = 'rgba(203,213,225,.75)';
  g.font = `${Math.round(9 * s)}px system-ui, sans-serif`;
  g.textAlign = 'right';
  g.fillText('Datos: WebMet · OHMC', W - pad, out.height - 14 * s);
  g.textAlign = 'left';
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
      await navigator.share({ files: [file], title: 'Radar · Nubento' });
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

export async function saveImage(src: CaptureSource) {
  const out = document.createElement('canvas');
  compose(out, await grab(src.map), src.info());
  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'));
  if (blob) await deliver(blob, `nubento-${src.product()}-${stamp()}.png`);
}

const FRAME_HOLD_MS = 450;

/** Graba la animación (hasta los últimos 15 cuadros) como video. `progress` recibe 0..1. */
export async function saveAnimation(src: CaptureSource, progress: (f: number) => void) {
  const n = src.count();
  if (n < 2) return saveImage(src);
  const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error('Este navegador no puede grabar video. Probá con Chrome.');
  const back = src.index();
  const from = Math.max(0, n - 15);
  const out = document.createElement('canvas');
  await src.go(from);
  compose(out, await grab(src.map), src.info());
  const stream = out.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (let i = from; i < n; i++) {
    if (i > from) {
      await src.go(i);
      compose(out, await grab(src.map), src.info());
    }
    progress((i - from + 1) / (n - from));
    await sleep(i === n - 1 ? 1500 : FRAME_HOLD_MS);
  }
  rec.stop();
  await done;
  stream.getTracks().forEach((t) => t.stop());
  await src.go(back);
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
      await navigator.share({ url, title: 'Radar · Nubento' });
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
