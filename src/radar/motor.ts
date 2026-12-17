/**
 * Motor de teselas del radar: baja las teselas de cada barrido (pintadas con la paleta lectora), lee el valor de
 * cada píxel, arma el mosaico de los radares, conserva los núcleos al alejar y pinta con la paleta elegida.
 *
 * Corre dentro de Web Workers (motor.worker.ts) para no trabar el hilo que dibuja la pantalla: decodificar una
 * tesela son ~65 mil píxeles, y con el mapa alejado una tesela se arma con hasta 16 de detalle. Si el navegador no
 * tiene workers con canvas, protocolo.ts lo usa directo en el hilo principal (como antes).
 */
import { azShearField, CTX_DBZ, HDR_STEPS, hdrField, srvField } from './derivados.ts';
import { decodePixels, makeDecoder, mergeParts, paint, poolChildren, tileBbox, tileOf, type Decoder, type Part } from './recolor.ts';

export interface ProductSetup {
  product: string;
  /** De qué producto se bajan las teselas (un producto calculado usa las de su fuente). */
  src: string;
  /** Colores de la paleta lectora (uno por escalón). */
  colors: string[];
  vmin: number;
  vmax: number;
  /** Tabla de colores de la paleta elegida (buildLut, se arma en el hilo principal). */
  lut: Uint8ClampedArray;
  /**
   * Productos de dos variables: `src` es ZDR (granizo, HDR) o la velocidad (rotación, AzShear) y esta es la Z del
   * mismo barrido (ver FrameInfo[4]). `range`: escala de la señal; `both`: rotación en los dos sentidos.
   */
  pair?: { kind: 'hdr' | 'rot' | 'div' | 'srv'; range: [number, number]; both?: boolean; motion?: [number, number]; src: string; colors: string[]; vmin: number; vmax: number; minZ: number; context: boolean };
}

export interface EngineOptions {
  hiRes: boolean;
  merge: 'max' | 'nearest';
  keepPeaks: boolean;
  nativeZoom: number;
}

/** [id, bbox, lat del radar, lon del radar, id del barrido par (granizo)] */
export type FrameInfo = [number, [number, number, number, number], number, number, number?];

export interface Sample {
  v: number | null;
  /** Con el mapa alejado y "conservar núcleos": tamaño (km) de la zona de la que este valor es el máximo. */
  blockKm: number | null;
  /** Zoom de la tesela de donde salió (gana la de más detalle). */
  z: number;
}

interface ProductConf {
  src: string;
  decoder: Decoder;
  lut: Uint8ClampedArray;
  /** Escala de los escalones guardados (idx 0 … n−1 = vmin … vmax). */
  n: number;
  vmin: number;
  vmax: number;
  /** Escala de la tesela de `src` (distinta de la guardada en granizo). */
  srcMin: number;
  srcMax: number;
  pair?: { kind: 'hdr' | 'rot' | 'div' | 'srv'; both: boolean; motion: [number, number]; src: string; decoder: Decoder; vmin: number; vmax: number; minZ: number; context: boolean };
}

type Tile = { idx: Int16Array; w: number; h: number };

/** Tope de teselas leídas guardadas (para "tocá el mapa" sin volver a bajar). Cada una ocupa ~128 KB. */
const MAX_DECODED = 48;

function canvas2d(w: number, h: number) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: true });
}

export class Engine {
  private conf = new Map<string, ProductConf>();
  private frames = new Map<number, { bbox: [number, number, number, number]; lat: number; lon: number; pair?: number }>();
  private decoded = new Map<string, Tile>();
  private inflight = new Map<string, Promise<Tile | null>>();
  private o: EngineOptions = { hiRes: false, merge: 'max', keepPeaks: true, nativeZoom: 7 };

  configure(p: ProductSetup, o: EngineOptions) {
    // Las teselas de zoom bajo ya leídas se armaron de otra manera: no sirven si cambia esta opción.
    if (o.keepPeaks !== this.o.keepPeaks || o.nativeZoom !== this.o.nativeZoom) this.decoded.clear();
    this.o = o;
    const prev = this.conf.get(p.product);
    // Otra fuente de teselas (acumulado: otra ventana o fórmula) u otro movimiento (SRV): lo leído antes ya no vale.
    const moved = String(prev?.pair?.motion) !== String(p.pair?.motion ?? [0, 0]);
    if (prev && (prev.src !== p.src || (p.pair?.kind === 'srv' && moved))) for (const k of [...this.decoded.keys()]) if (k.startsWith(`${p.product}/`)) this.decoded.delete(k);
    const decoder = prev?.decoder ?? makeDecoder(p.colors);
    const pair = p.pair && {
      kind: p.pair.kind,
      both: Boolean(p.pair.both),
      motion: p.pair.motion ?? [0, 0],
      src: p.pair.src,
      decoder: prev?.pair?.decoder ?? makeDecoder(p.pair.colors),
      vmin: p.pair.vmin,
      vmax: p.pair.vmax,
      minZ: p.pair.minZ,
      context: p.pair.context,
    };
    const [vmin, vmax] = p.pair ? p.pair.range : [p.vmin, p.vmax];
    this.conf.set(p.product, { src: p.src, decoder, lut: p.lut, n: pair ? HDR_STEPS * 2 : p.colors.length, vmin, vmax, srcMin: p.vmin, srcMax: p.vmax, pair });
  }

  setFrames(list: FrameInfo[]) {
    for (const [id, bbox, lat, lon, pair] of list) this.frames.set(id, { bbox, lat, lon, pair });
  }

  /** Escalones de una tesela PNG pintada con la paleta lectora. null: no hay (fuera del barrido). */
  private async fetchIdx(url: string, decoder: Decoder): Promise<Tile | null> {
    const r = await fetch(url);
    if (!r.ok) return null; // fuera del barrido o fuente caída: transparente
    // Sin conversión de color ni premultiplicado: hace falta el color exacto para leer el valor.
    const bmp = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const ctx = canvas2d(bmp.width, bmp.height);
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    const out = { idx: decodePixels(ctx.getImageData(0, 0, bmp.width, bmp.height).data, decoder), w: bmp.width, h: bmp.height };
    bmp.close();
    return out;
  }

  /**
   * Granizo (HDR, con ZDR) o rotación (AzShear, con la velocidad), con la Z del mismo barrido, píxel a píxel.
   * Escalones: 0…255 la Z en gris de fondo, 256…511 la señal (sin nada: −1).
   */
  private async pairTile(id: number, z: number, x: number, y: number, c: ProductConf): Promise<Tile | null> {
    const fr = this.frames.get(id);
    const pid = fr?.pair;
    if (!c.pair || pid === undefined) return null;
    const [d, zt] = await Promise.all([
      this.fetchIdx(`/api/radar/teselas/${c.src}/${id}/${z}/${x}/${y}.png`, c.decoder),
      this.fetchIdx(`/api/radar/teselas/${c.pair.src}/${pid}/${z}/${x}/${y}.png`, c.pair.decoder),
    ]);
    if (!d || !zt || d.w !== zt.w || d.h !== zt.h) return null;
    const dn = c.decoder.colors.length - 1;
    const zn = c.pair.decoder.colors.length - 1;
    const n = d.idx.length;
    const zv = new Float32Array(n).fill(NaN);
    const dv = new Float32Array(n).fill(NaN);
    for (let i = 0; i < n; i++) {
      if (zt.idx[i] >= 0) zv[i] = c.pair.vmin + (zt.idx[i] / zn) * (c.pair.vmax - c.pair.vmin);
      if (d.idx[i] >= 0) dv[i] = c.srcMin + (d.idx[i] / dn) * (c.srcMax - c.srcMin);
    }
    // HDR sobre Z y ZDR suavizados (ver hdrField): zonas continuas en vez de puntitos por el ruido de ZDR.
    const f =
      c.pair.kind === 'srv'
        ? srvField(dv, d.w, d.h, { z, x, y, lat: fr!.lat, lon: fr!.lon }, c.pair.motion)
        : c.pair.kind !== 'hdr'
        ? azShearField(dv, zv, d.w, d.h, { z, x, y, lat: fr!.lat, lon: fr!.lon }, c.pair.minZ, c.pair.both, c.pair.kind === 'div' ? 'div' : 'az')
        : hdrField(zv, dv, d.w, d.h, c.pair.minZ);
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      const h = f[i];
      const dbz = zv[i];
      if (h >= c.vmin || (c.pair.kind === 'srv' && !Number.isNaN(h))) out[i] = HDR_STEPS + Math.round(((Math.min(Math.max(h, c.vmin), c.vmax) - c.vmin) / (c.vmax - c.vmin)) * (HDR_STEPS - 1));
      // Rotación: el gris solo donde hay velocidad (no más allá de su alcance, donde no se puede calcular).
      else if (c.pair.context && dbz >= CTX_DBZ[0] && (c.pair.kind === 'hdr' || !Number.isNaN(dv[i]))) out[i] = Math.round(((Math.min(dbz, CTX_DBZ[1]) - CTX_DBZ[0]) / (CTX_DBZ[1] - CTX_DBZ[0])) * (HDR_STEPS - 1));
      else out[i] = -1;
    }
    return { idx: out, w: d.w, h: d.h };
  }

  /**
   * ZDR no se arma así: el valor más alto de ZDR en una zona no dice nada útil; se usa la de WebMet. El granizo
   * sí: se calcula en las teselas de detalle (las de zoom bajo de WebMet promedian y la señal desaparece).
   */
  private pooled(product: string, z: number) {
    // La rotación se calcula siempre en las de detalle: en las promediadas de WebMet el par se borra.
    const k = this.conf.get(product)?.pair?.kind;
    // SRV: se calcula en cualquier zoom (la velocidad promediada de WebMet sirve; el máximo no tiene sentido).
    if (k === 'srv') return false;
    const rot = k === 'rot' || k === 'div';
    return (this.o.keepPeaks || rot) && z < this.o.nativeZoom && product !== 'zdr';
  }

  /** Valor (unidad del producto) de un escalón. NaN: sin dato o, en granizo, solo el gris de fondo. */
  private valueOf(c: ProductConf, i: number): number {
    if (i < 0) return NaN;
    if (c.pair) return i < HDR_STEPS ? NaN : c.vmin + ((i - HDR_STEPS) / (HDR_STEPS - 1)) * (c.vmax - c.vmin);
    return c.vmin + (i / (c.n - 1)) * (c.vmax - c.vmin);
  }

  private remember(key: string, t: Tile) {
    this.decoded.set(key, t);
    if (this.decoded.size > MAX_DECODED) this.decoded.delete(this.decoded.keys().next().value!);
  }

  /** Tesela de zoom bajo armada con sus hijas de más detalle (hasta 4 niveles más). */
  private async poolTile(product: string, id: number, z: number, x: number, y: number, c: ProductConf): Promise<Tile | null> {
    const k = Math.min(4, this.o.nativeZoom - z);
    const n = 1 << k;
    const fb = this.frames.get(id)?.bbox;
    const jobs: Promise<Tile | null>[] = [];
    for (let cy = 0; cy < n; cy++)
      for (let cx = 0; cx < n; cx++) {
        const b = tileBbox(z + k, x * n + cx, y * n + cy);
        // Solo las hijas que toca el barrido (un radar ocupa ~3×3 teselas de zoom 7).
        const inside = !fb || (fb[0] < b[2] && b[0] < fb[2] && fb[1] < b[3] && b[1] < fb[3]);
        jobs.push(inside ? this.frameTile(product, id, z + k, x * n + cx, y * n + cy, c, false) : Promise.resolve(null));
      }
    const kids = await Promise.all(jobs);
    const s = kids.find((t) => t)?.w;
    if (!s || s % n) return null;
    const ok = kids.map((t) => (t && t.w === s && t.h === s ? t.idx : null));
    const center = Math.round(((0 - c.vmin) / (c.vmax - c.vmin)) * (c.n - 1));
    return { idx: poolChildren(ok, k, s, product === 'vrad' ? 'absmax' : 'max', center), w: s, h: s };
  }

  /** Escalones de la tesela de un barrido (de la caché o bajándola). null: no hay tesela (fuera del barrido). */
  private frameTile(product: string, id: number, z: number, x: number, y: number, c: ProductConf, store = true): Promise<Tile | null> {
    const pool = this.pooled(product, z);
    const key = `${product}/${id}/${z}/${x}/${y}`;
    const hit = this.decoded.get(key);
    if (hit) return Promise.resolve(hit);
    let p = this.inflight.get(key);
    if (!p) {
      p = (async () => {
        if (pool) {
          const t = await this.poolTile(product, id, z, x, y, c);
          if (t && store) this.remember(key, t);
          return t;
        }
        // No se cancela con el abort de una tesela: otra (otro cuadro) puede estar esperando la misma.
        const out = c.pair ? await this.pairTile(id, z, x, y, c) : await this.fetchIdx(`/api/radar/teselas/${c.src}/${id}/${z}/${x}/${y}.png`, c.decoder);
        if (out && store) this.remember(key, out);
        return out;
      })()
        .catch(() => null)
        .finally(() => this.inflight.delete(key));
      this.inflight.set(key, p);
    }
    return p;
  }

  /** Mosaico (escalones) de los barridos `ids` en una tesela. null: ningún barrido tiene dato ahí. */
  private async mosaicTile(product: string, ids: number[], z: number, x: number, y: number, c: ProductConf, mode: 'max' | 'nearest', store = true) {
    const tb = tileBbox(z, x, y);
    const touching = ids.filter((id) => {
      const f = this.frames.get(id);
      return !f || (f.bbox[0] < tb[2] && tb[0] < f.bbox[2] && f.bbox[1] < tb[3] && tb[1] < f.bbox[3]);
    });
    const got = await Promise.all(touching.map((id) => this.frameTile(product, id, z, x, y, c, store)));
    const parts: (Part & { w: number; h: number })[] = [];
    got.forEach((g, i) => {
      const f = this.frames.get(touching[i]);
      if (g && (parts.length === 0 || (g.w === parts[0].w && g.h === parts[0].h))) parts.push({ idx: g.idx, w: g.w, h: g.h, lat: f?.lat ?? 0, lon: f?.lon ?? 0 });
    });
    if (!parts.length) return null;
    const { w, h } = parts[0];
    return { idx: mergeParts(parts, w, h, z, x, y, mode), w, h };
  }

  /** Tesela pintada lista para el mapa. null: transparente. `canceled`: el mapa ya no la necesita. */
  async render(product: string, ids: number[], z: number, x: number, y: number, canceled: () => boolean): Promise<ImageBitmap | null> {
    const c = this.conf.get(product);
    if (!c || canceled()) return null;
    const mode = product === 'vrad' || product === 'zdr' ? 'nearest' : this.o.merge;
    const t = await this.mosaicTile(product, ids, z, x, y, c, mode);
    if (!t || canceled()) return null;
    const out = paint(t.idx, t.w, t.h, c.lut, this.o.hiRes ? 2 : 1, c.pair ? HDR_STEPS : 0);
    return createImageBitmap(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.w, out.h));
  }

  /** Valores del mosaico (máximo) en la unidad del producto, NaN = sin eco. Para el nowcasting. */
  async values(product: string, ids: number[], z: number, x: number, y: number) {
    const c = this.conf.get(product);
    if (!c) return null;
    const t = await this.mosaicTile(product, ids, z, x, y, c, 'max', false);
    if (!t) return null;
    const v = new Float32Array(t.idx.length);
    for (let i = 0; i < v.length; i++) v[i] = this.valueOf(c, t.idx[i]);
    return { v, w: t.w, h: t.h };
  }

  /** Valor en un punto, de la tesela ya leída de más detalle. undefined: no hay ninguna leída ahí. */
  sample(product: string, frameId: number, lng: number, lat: number, maxZ: number): Sample | undefined {
    const c = this.conf.get(product);
    if (!c) return undefined;
    for (let z = maxZ; z >= 0; z--) {
      const t = tileOf(lng, lat, z);
      const d = this.decoded.get(`${product}/${frameId}/${z}/${t.x}/${t.y}`);
      if (!d) continue;
      const i = d.idx[Math.min(d.h - 1, Math.floor(t.fy * d.h)) * d.w + Math.min(d.w - 1, Math.floor(t.fx * d.w))];
      const blockKm = this.pooled(product, z) ? (40075 * Math.cos((lat * Math.PI) / 180)) / (d.w * 2 ** z) : null;
      const v = this.valueOf(c, i);
      return { v: Number.isNaN(v) ? null : v, blockKm, z };
    }
    return undefined;
  }
}
