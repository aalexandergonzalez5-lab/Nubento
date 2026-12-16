/**
 * Protocolo "nbradar://" de MapLibre: pide la tesela al servidor de Nubento (pintada con la paleta lectora),
 * lee el valor de cada píxel y la devuelve pintada con la paleta elegida (y, con Hi-Res, interpolada).
 *   nbradar://{producto}/{id}/{z}/{x}/{y}?v={versión}
 * La versión cambia cuando cambia la paleta o Hi-Res: así MapLibre no reutiliza teselas pintadas de antes.
 * El PNG original lo guarda la caché del navegador (es inmutable), así que cambiar de paleta no baja datos.
 */
import type { RadarProduct } from '../../shared/radar.ts';
import { buildLut, type Palette } from './paletas.ts';
import { decodePixels, makeDecoder, paint, tileOf, type Decoder } from './recolor.ts';

export const SCHEME = 'nbradar';

interface ProductConf {
  decoder: Decoder;
  lut: Uint8ClampedArray;
  vmin: number;
  vmax: number;
}

/**
 * Escalones ya leídos de las últimas teselas (para "tocá el mapa y mirá el valor" sin volver a bajar nada).
 * Clave "producto/id/z/x/y". Tope chico: cada una ocupa ~128 KB.
 */
const decoded = new Map<string, { idx: Int16Array; w: number; h: number }>();
const MAX_DECODED = 48;

const conf = new Map<string, ProductConf>();
let hiRes = false;
let registered = false;

/** Arma lo necesario para pintar un producto con una paleta. Devuelve false si el producto no trae paleta lectora. */
export function configure(p: RadarProduct, palette: Palette, interp: boolean): boolean {
  hiRes = interp;
  const enc = p.encoding;
  if (!enc) return false;
  const prev = conf.get(p.id);
  const decoder = prev?.decoder ?? makeDecoder(enc.colors);
  conf.set(p.id, { decoder, lut: buildLut(palette, enc.vmin, enc.vmax, enc.colors.length), vmin: enc.vmin, vmax: enc.vmax });
  return true;
}

function canvas2d(w: number, h: number) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: true });
}

const empty = () => createImageBitmap(new ImageData(1, 1));

async function load(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const m = /^nbradar:\/\/([a-z]+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)/.exec(url);
  const c = m && conf.get(m[1]);
  if (!m || !c) return empty();
  const r = await fetch(`/api/radar/teselas/${m[1]}/${m[2]}/${m[3]}/${m[4]}/${m[5]}.png`, { signal });
  if (!r.ok) return empty(); // tesela fuera del barrido o fuente caída: transparente
  // Sin conversión de color ni premultiplicado: hace falta el color exacto para leer el valor.
  const bmp = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const ctx = canvas2d(bmp.width, bmp.height);
  if (!ctx) return bmp;
  ctx.drawImage(bmp, 0, 0);
  const src = ctx.getImageData(0, 0, bmp.width, bmp.height);
  const idx = decodePixels(src.data, c.decoder);
  const key = `${m[1]}/${m[2]}/${m[3]}/${m[4]}/${m[5]}`;
  decoded.delete(key);
  decoded.set(key, { idx, w: bmp.width, h: bmp.height });
  if (decoded.size > MAX_DECODED) decoded.delete(decoded.keys().next().value!);
  const out = paint(idx, bmp.width, bmp.height, c.lut, hiRes ? 2 : 1);
  bmp.close();
  return createImageBitmap(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.w, out.h));
}

/**
 * Valor del dato en un punto para un barrido, leído de la tesela ya cargada de mayor detalle.
 * undefined: no hay tesela cargada ahí (fuera de la vista o todavía bajando). null: sin eco en ese punto.
 */
export function sampleAt(product: string, frameId: number, lng: number, lat: number, maxZ: number): number | null | undefined {
  const c = conf.get(product);
  if (!c) return undefined;
  const n = c.decoder.colors.length;
  for (let z = maxZ; z >= 0; z--) {
    const t = tileOf(lng, lat, z);
    const d = decoded.get(`${product}/${frameId}/${z}/${t.x}/${t.y}`);
    if (!d) continue;
    const i = d.idx[Math.min(d.h - 1, Math.floor(t.fy * d.h)) * d.w + Math.min(d.w - 1, Math.floor(t.fx * d.w))];
    return i < 0 ? null : c.vmin + (i / (n - 1)) * (c.vmax - c.vmin);
  }
  return undefined;
}

/** Registra el protocolo en MapLibre (una sola vez). */
export async function registerProtocol() {
  if (registered) return;
  registered = true;
  const { addProtocol } = await import('maplibre-gl');
  addProtocol(SCHEME, async (params, abort) => ({ data: await load(params.url, abort.signal) }));
}
