/**
 * Protocolo "nbradar://" de MapLibre: pide al servidor de Nubento las teselas de cada barrido (pintadas con la
 * paleta lectora), lee el valor de cada píxel, arma el mosaico de los radares que cubren la tesela y la devuelve
 * pintada con la paleta elegida (y, con Hi-Res, interpolada).
 *   nbradar://{producto}/{id1-id2-…}/{z}/{x}/{y}?v={versión}
 * La versión cambia cuando cambia la paleta o Hi-Res: así MapLibre no reutiliza teselas pintadas de antes.
 * El PNG original lo guarda la caché del navegador (es inmutable), así que cambiar de paleta no baja datos.
 */
import type { RadarFrame, RadarProduct } from '../../shared/radar.ts';
import { buildLut, type Palette } from './paletas.ts';
import { decodePixels, makeDecoder, mergeParts, paint, poolChildren, tileBbox, tileOf, type Decoder, type Part } from './recolor.ts';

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
const MAX_DECODED = 64;
/** Teselas de barrido que se están bajando (un barrido puede estar en varios cuadros a la vez). */
const inflight = new Map<string, Promise<{ idx: Int16Array; w: number; h: number } | null>>();

/** Caja y ubicación del radar de cada barrido: para no pedir teselas fuera del barrido y para el mosaico. */
const frames = new Map<number, { bbox: [number, number, number, number]; lat: number; lon: number }>();
export function setFrames(fs: RadarFrame[], sites: Map<string, { lat: number; lon: number }>) {
  for (const f of fs) {
    const s = sites.get(f.radar);
    if (s) frames.set(f.id, { bbox: f.bbox, lat: s.lat, lon: s.lon });
  }
}

/** Cómo se combinan radares superpuestos en reflectividad (velocidad y ZDR: siempre el más cercano). */
let zMerge: 'max' | 'nearest' = 'max';

/**
 * Al alejar el mapa, armar cada tesela con las de más detalle quedándose con el valor más alto de cada zona
 * (WebMet promedia en sus teselas de zoom bajo y un núcleo de 63 dBZ queda en ~52 a zoom 4: medido el 17/12/2026).
 */
let pool = true;
let nativeZoom = 7;

const conf = new Map<string, ProductConf>();
let hiRes = false;
let registered = false;

/** Arma lo necesario para pintar un producto con una paleta. Devuelve false si el producto no trae paleta lectora. */
export function configure(p: RadarProduct, palette: Palette, interp: boolean, merge: 'max' | 'nearest' = 'max', keepPeaks = true, native = 7): boolean {
  hiRes = interp;
  zMerge = merge;
  // Las teselas de zoom bajo ya leídas se armaron de otra manera: no sirven si cambia esta opción.
  if (keepPeaks !== pool || native !== nativeZoom) decoded.clear();
  pool = keepPeaks;
  nativeZoom = native;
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

type Tile = { idx: Int16Array; w: number; h: number };

/** ZDR no se arma así: el valor más alto de ZDR en una zona no dice nada útil; se usa la de WebMet. */
const pooled = (product: string, z: number) => pool && z < nativeZoom && product !== 'zdr';

/** Tesela de zoom bajo armada con sus hijas de más detalle (hasta 4 niveles más: 256 hijas como máximo). */
async function poolTile(product: string, id: string, z: number, x: number, y: number, c: ProductConf): Promise<Tile | null> {
  const k = Math.min(4, nativeZoom - z);
  const n = 1 << k;
  const fb = frames.get(Number(id))?.bbox;
  const jobs: Promise<Tile | null>[] = [];
  for (let cy = 0; cy < n; cy++)
    for (let cx = 0; cx < n; cx++) {
      const b = tileBbox(z + k, x * n + cx, y * n + cy);
      // Solo las hijas que toca el barrido (un radar ocupa ~3×3 teselas de zoom 7).
      const inside = !fb || (fb[0] < b[2] && b[0] < fb[2] && fb[1] < b[3] && b[1] < fb[3]);
      jobs.push(inside ? frameTile(product, id, z + k, x * n + cx, y * n + cy, c, false) : Promise.resolve(null));
    }
  const kids = await Promise.all(jobs);
  const s = kids.find((t) => t)?.w;
  if (!s || s % n) return null;
  const ok = kids.map((t) => (t && t.w === s && t.h === s ? t.idx : null));
  const levels = c.decoder.colors.length;
  const center = Math.round(((0 - c.vmin) / (c.vmax - c.vmin)) * (levels - 1));
  return { idx: poolChildren(ok, k, s, product === 'vrad' ? 'absmax' : 'max', center), w: s, h: s };
}

/** Escalones de la tesela de un barrido (de la caché o bajándola). null: no hay tesela (fuera del barrido). */
function frameTile(product: string, id: string, z: number, x: number, y: number, c: ProductConf, store = true): Promise<Tile | null> {
  const key = `${product}/${id}/${z}/${x}/${y}`;
  const hit = decoded.get(key);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(key);
  if (!p) {
    p = (async () => {
      if (pooled(product, z)) {
        const t = await poolTile(product, id, z, x, y, c);
        if (t && store) decoded.set(key, t);
        if (decoded.size > MAX_DECODED) decoded.delete(decoded.keys().next().value!);
        return t;
      }
      // No se cancela con el abort de una tesela: otra (otro cuadro) puede estar esperando la misma.
      const r = await fetch(`/api/radar/teselas/${key}.png`);
      if (!r.ok) return null; // fuera del barrido o fuente caída: transparente
      // Sin conversión de color ni premultiplicado: hace falta el color exacto para leer el valor.
      const bmp = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const ctx = canvas2d(bmp.width, bmp.height);
      if (!ctx) return null;
      ctx.drawImage(bmp, 0, 0);
      const out = { idx: decodePixels(ctx.getImageData(0, 0, bmp.width, bmp.height).data, c.decoder), w: bmp.width, h: bmp.height };
      bmp.close();
      if (store) decoded.set(key, out);
      if (decoded.size > MAX_DECODED) decoded.delete(decoded.keys().next().value!);
      return out;
    })()
      .catch(() => null)
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/** Mosaico (escalones) de los barridos `ids` en una tesela. null: ningún barrido tiene dato ahí. */
async function mosaicTile(product: string, ids: string[], z: number, x: number, y: number, c: ProductConf, mode: 'max' | 'nearest', store = true) {
  const tb = tileBbox(z, x, y);
  // Solo los barridos cuya caja toca la tesela.
  const touching = ids.filter((id) => {
    const f = frames.get(Number(id));
    return !f || (f.bbox[0] < tb[2] && tb[0] < f.bbox[2] && f.bbox[1] < tb[3] && tb[1] < f.bbox[3]);
  });
  const got = await Promise.all(touching.map((id) => frameTile(product, id, z, x, y, c, store)));
  const parts: (Part & { w: number; h: number })[] = [];
  got.forEach((g, i) => {
    const f = frames.get(Number(touching[i]));
    if (g && (parts.length === 0 || (g.w === parts[0].w && g.h === parts[0].h))) parts.push({ idx: g.idx, w: g.w, h: g.h, lat: f?.lat ?? 0, lon: f?.lon ?? 0 });
  });
  if (!parts.length) return null;
  const { w, h } = parts[0];
  return { idx: mergeParts(parts, w, h, z, x, y, mode), w, h };
}

async function load(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const m = /^nbradar:\/\/([a-z]+)\/([\d-]+)\/(\d+)\/(\d+)\/(\d+)/.exec(url);
  const c = m && conf.get(m[1]);
  if (!m || !c) return empty();
  const mode = m[1] === 'vrad' || m[1] === 'zdr' ? 'nearest' : zMerge;
  const t = await mosaicTile(m[1], m[2].split('-'), Number(m[3]), Number(m[4]), Number(m[5]), c, mode);
  if (!t || signal.aborted) return empty();
  const out = paint(t.idx, t.w, t.h, c.lut, hiRes ? 2 : 1);
  return createImageBitmap(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.w, out.h));
}

/**
 * Valores del mosaico en una tesela, en la unidad del producto (NaN = sin eco), combinando por máximo.
 * Para el nowcasting: no guarda nada en la caché de "tocá el mapa" para no desplazar las teselas a la vista.
 */
export async function mosaicValues(product: string, ids: number[], z: number, x: number, y: number) {
  const c = conf.get(product);
  if (!c) return null;
  const t = await mosaicTile(product, ids.map(String), z, x, y, c, 'max', false);
  if (!t) return null;
  const n = c.decoder.colors.length;
  const v = new Float32Array(t.idx.length);
  for (let i = 0; i < v.length; i++) v[i] = t.idx[i] < 0 ? NaN : c.vmin + (t.idx[i] / (n - 1)) * (c.vmax - c.vmin);
  return { v, w: t.w, h: t.h };
}

/**
 * Valor del dato en un punto para un barrido, leído de la tesela ya cargada de mayor detalle.
 * undefined: no hay tesela cargada ahí (fuera de la vista o todavía bajando). v null: sin eco en ese punto.
 * `blockKm`: si el mapa está alejado y la tesela se armó con el valor más alto de cada zona, el tamaño de esa zona.
 */
export function sampleAt(product: string, frameId: number, lng: number, lat: number, maxZ: number): { v: number | null; blockKm: number | null } | undefined {
  const c = conf.get(product);
  if (!c) return undefined;
  const n = c.decoder.colors.length;
  for (let z = maxZ; z >= 0; z--) {
    const t = tileOf(lng, lat, z);
    const d = decoded.get(`${product}/${frameId}/${z}/${t.x}/${t.y}`);
    if (!d) continue;
    const i = d.idx[Math.min(d.h - 1, Math.floor(t.fy * d.h)) * d.w + Math.min(d.w - 1, Math.floor(t.fx * d.w))];
    const blockKm = pooled(product, z) ? (40075 * Math.cos((lat * Math.PI) / 180)) / (d.w * 2 ** z) : null;
    return { v: i < 0 ? null : c.vmin + (i / (n - 1)) * (c.vmax - c.vmin), blockKm };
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
