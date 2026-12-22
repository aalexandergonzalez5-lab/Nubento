/**
 * Adaptador de radar WebMet (OHMC, Córdoba). Pide solo lo que el cliente está mirando, con caché:
 *   - radares: 6 h
 *   - lista de barridos por radar: 90 s
 *   - paleta de cada producto: 24 h
 *   - teselas: en memoria (un barrido no cambia: su id es fijo), con tope de tamaño
 *
 * Las teselas pasan por el servidor de Nubento porque no sabemos si WebMet permite que otras
 * páginas las usen directo (CORS), y así cada tesela se baja una sola vez para todos los usuarios.
 * Ver docs/fuentes-webmet.md: desde IPs de datacenter WebMet responde 403.
 */
import { HISTORY_MIN } from '../../../shared/radar.ts';
import type { GridSpec } from '../../../shared/satelite.ts';
import type { RadarFrame, RadarFramesResponse, RadarInfoResponse, RadarLegend, RadarProduct, RadarRange, RadarSite, RadarTopsResponse, StormCore, StormCoresRecord } from '../../../shared/radar.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { parseCogs, parseColormap, parseRadars, parseTopsFeatures, parseTopsList, type CogStyle } from './parse.ts';
import { DEFAULT_PRODUCT, LONG_RANGE_KM, PRODUCTS, productById, scansFor, webmetKey, type ProductDef } from './productos.ts';
import { decodePngRgba, encodePngRgba } from './png.ts';
import { clutterMask, coreHoles, countFlips, HOLES_Z, HOLES_ZDR, dropStreaks, presenceBits, type StreakOpts } from './ecos.ts';
import { ACC24_ZOOM, ACC_ZOOM, ACC_MAX, ACC_N, ACC_STEP, accColor, accColors, accWeights, parseAccSrc, type AccHours, type AccZR } from '../../../shared/acumulado.ts';
import { rainRate } from '../../../src/radar/derivados.ts';

export const WEBMET_API = 'https://webmet.ohmc.ar/api/v1';
const UA = 'Nubento/0.1 (visor de radar; caché propia, pocos pedidos)';
const TIMEOUT_MS = 15_000;

/** Ventana de barridos que se piden por radar si no se dice otra (1 h de animación más un margen). */
export const WINDOW_MIN = 100;
/** Margen sobre la historia pedida: el primer cuadro usa el último barrido de antes. */
const HISTORY_MARGIN_MIN = 15;
/** Lluvia acumulada: 3 h más un barrido de margen (el primero de la ventana cuenta desde el anterior). */
export const ACC_WINDOW_MIN = 200;
/** Lluvia de 24 h: un día más 20 min de margen. */
export const ACC24_WINDOW_MIN = 24 * 60 + 20;
/** Lo mínimo que se suma (dBZ): menos es ruido o llovizna que no deja nada. */
const ACC_MIN_DBZ = 10;
/** Menos que esto (mm) queda transparente en la tesela de acumulado. */
const ACC_MIN_MM = 0.25;
/** ~1 km por píxel: zoom 7 con teselas de 256 px en latitudes argentinas. */
export const NATIVE_ZOOM = 7;
export const MAX_RADARS_PER_REQUEST = 8;

const TTL = { radars: 6 * 3600_000, frames: 90_000, legend: 24 * 3600_000 };
interface AccState {
  sum: Float64Array;
  /** Historia para reconocer ecos fijos: barridos con eco, suma y suma de cuadrados de dBZ, barridos mirados. */
  cnt: Uint16Array;
  s1: Float32Array;
  s2: Float32Array;
  nStat: number;
  W: number;
  H: number;
  rate: Float32Array;
  per: Map<number, { f: RadarFrame; w: number; s: boolean }>;
  /** Presencia de eco de cada barrido de la historia (null: sin eco en la tesela). */
  bits: Map<number, Uint8Array | null>;
}

/** Dónde queda el radar en la tesela (centro de la extensión del barrido) y cuántos km mide un píxel. */
function tileGeom(f: RadarFrame, z: number, x: number, y: number, size: number): StreakOpts {
  const [W, S, E, N] = f.bbox;
  const lon = (W + E) / 2, lat = (S + N) / 2;
  const world = size * 2 ** z;
  const gx = ((lon + 180) / 360) * world;
  const sin = Math.sin((lat * Math.PI) / 180);
  const gy = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
  return { rx: gx - x * size, ry: gy - y * size, kmPx: (40075 * Math.cos((lat * Math.PI) / 180)) / world };
}

// 24 MB: con el satélite ampliado, servidor + lector rozaban los 512 MB de Render (18/12/2026).
const MAX_TILE_BYTES = 24 * 1024 * 1024;
/** Sumas de acumulado guardadas para sumar de a poco (cada una ~1,2 MB). */
const ACC_STATE_MAX = 24;
const MAX_UPSTREAM = 10;

/** De dónde salen los datos: WebMet real o la simulación de desarrollo. */
export interface Upstream {
  simulation: boolean;
  json(path: string): Promise<unknown>;
  tile(id: number, z: number, x: number, y: number, style: CogStyle): Promise<{ status: number; body: Buffer | null }>;
}

export class UpstreamError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Si WebMet contesta 403, no se le insiste con cada visita: se espera 5 minutos, y hasta 30 si sigue igual. */
const PAUSA_403 = 5 * 60_000, PAUSA_403_MAX = 30 * 60_000;

export function httpUpstream(base = WEBMET_API, pedir: typeof fetch = fetch, now: () => number = Date.now): Upstream {
  let hasta = 0, pausa = 0;
  const rechazo = () => new UpstreamError('WebMet rechazó el pedido (403): puede estar bloqueando esta conexión', 403);
  const get = async (url: string, accept: string) => {
    if (now() < hasta) throw rechazo();
    const r = await pedir(url, { headers: { 'user-agent': UA, accept }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (r.status === 403) {
      // Los pedidos que ya estaban en camino no alargan la pausa.
      if (now() >= hasta) {
        pausa = Math.min(PAUSA_403_MAX, pausa * 2 || PAUSA_403);
        hasta = now() + pausa;
      }
      throw rechazo();
    }
    pausa = 0;
    return r;
  };
  return {
    simulation: false,
    async json(path) {
      const r = await get(base + path, 'application/json');
      if (!r.ok) throw new UpstreamError(`WebMet respondió ${r.status} en ${path.split('?')[0]}`, r.status);
      return r.json();
    },
    async tile(id, z, x, y, style) {
      const q = new URLSearchParams({ colormap: style.colormap, vmin: String(style.vmin), vmax: String(style.vmax) });
      const r = await get(`${base}/tiles/${id}/${z}/${x}/${y}.png?${q}`, 'image/png');
      if (!r.ok) return { status: r.status, body: null };
      return { status: 200, body: Buffer.from(await r.arrayBuffer()) };
    },
  };
}

/** Escalón de cada color de una paleta lectora (exacto; si no está, el más parecido, y se recuerda). */
const lookups = new WeakMap<string[], (rgb: number) => number>();

/** Índice de la paleta lectora de cada color (recordado por paleta: se arma una sola vez). */
function colorLookup(hex: string[]) {
  let f = lookups.get(hex);
  if (!f) lookups.set(hex, (f = makeLookup(hex)));
  return f;
}

function makeLookup(hex: string[]) {
  const colors = hex.map((h) => parseInt(h.replace('#', '').slice(0, 6), 16));
  const index = new Map<number, number>();
  colors.forEach((c, i) => {
    if (!index.has(c)) index.set(c, i);
  });
  return (rgb: number) => {
    const hit = index.get(rgb);
    if (hit !== undefined) return hit;
    let best = 0;
    let bestD = Infinity;
    const r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
    colors.forEach((c, i) => {
      const d = (r - (c >> 16)) ** 2 + (g - ((c >> 8) & 255)) ** 2 + (b - (c & 255)) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    index.set(rgb, best);
    return best;
  };
}

/** Semáforo simple para no abrir demasiadas conexiones contra WebMet. */
function limiter(max: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((r) => queue.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}

interface Cached<T> {
  at: number;
  value: T;
}

export class WebMet {
  readonly status: SourceStatus;
  private radarsCache: Cached<RadarSite[]> | null = null;
  private radarsPending: Promise<RadarSite[]> | null = null;
  private legends = new Map<string, Cached<RadarLegend | null>>();
  private frames = new Map<string, Cached<RadarFrame[]>>();
  private framesPending = new Map<string, Promise<RadarFrame[]>>();
  private tiles = new Map<string, Buffer>();
  /** Núcleos y topes del OHMC: la lista por grupo de radares (dura poco) y los núcleos de cada registro (inmutables). */
  private topsLists = new Map<string, Cached<{ id: number; radar: string; time: string; strategy: string | null; vol: string | null }[]>>();
  private topsCores = new Map<number, StormCore[]>();
  private topsPending = new Map<number, Promise<StormCore[]>>();
  private tileBytes = 0;
  private tilesPending = new Map<string, Promise<{ status: number; body: Buffer | null }>>();
  /** Acumulados: última suma de cada tesela (por producto, radar y tesela) y cola para no pisarse. */
  private accState = new Map<string, AccState>();
  private accRuns = new Map<string, Promise<void>>();
  private limit = limiter(MAX_UPSTREAM);
  /**
   * Barrido sin filtrar (DBZHo, COLMAXo, ZDRo) del mismo radar y hora de cada barrido filtrado, para rellenar huecos
   * del filtro; en ZDR, también la Z sin filtrar (`ref`) que dice dónde está el núcleo.
   */
  private rawOf = new Map<number, { raw: number; ref?: number }>();

  private upstream: Upstream;
  private now: () => number;

  constructor(upstream: Upstream, now: () => number = Date.now) {
    this.upstream = upstream;
    this.now = now;
    this.status = {
      id: 'webmet-radar',
      label: upstream.simulation ? 'Radar · SIMULACIÓN (datos inventados)' : 'WebMet / OHMC · Radar',
      url: 'https://webmet.ohmc.ar/',
      ok: false,
      lastSuccess: null,
      lastAttempt: null,
      error: null,
      items: 0,
      note: null,
    };
  }

  get simulation() {
    return this.upstream.simulation;
  }

  private async track<T>(p: Promise<T>): Promise<T> {
    this.status.lastAttempt = new Date(this.now()).toISOString();
    try {
      const v = await p;
      this.status.ok = true;
      this.status.error = null;
      this.status.lastSuccess = new Date(this.now()).toISOString();
      return v;
    } catch (e) {
      this.status.ok = false;
      this.status.error = (e as Error).message;
      throw e;
    }
  }

  async radars(): Promise<RadarSite[]> {
    const c = this.radarsCache;
    if (c && this.now() - c.at < TTL.radars) return c.value;
    this.radarsPending ??= this.track(this.upstream.json('/radars?active_only=true'))
      .then((j) => {
        const list = parseRadars(j);
        this.radarsCache = { at: this.now(), value: list };
        this.status.items = list.length;
        return list;
      })
      .catch((e) => {
        if (c) return c.value; // último dato bueno
        throw e;
      })
      .finally(() => (this.radarsPending = null));
    return this.radarsPending;
  }

  /** Tabla de colores de una paleta de WebMet para un producto, repartida sobre la escala `style`. */
  async legend(p: ProductDef, style: CogStyle): Promise<RadarLegend | null> {
    const key = `${p.id}|${style.colormap}`;
    const c = this.legends.get(key);
    if (c && this.now() - c.at < TTL.legend) return c.value;
    try {
      const j = await this.upstream.json(`/colormap/info/${p.filteredKey ?? p.rawKey}?colormap=${encodeURIComponent(style.colormap)}`);
      const value = parseColormap(j, style);
      this.legends.set(key, { at: this.now(), value });
      return value;
    } catch {
      return c?.value ?? null;
    }
  }

  async info(): Promise<RadarInfoResponse> {
    const [radars, legends, encodings] = await Promise.all([
      this.radars().catch(() => [] as RadarSite[]),
      Promise.all(PRODUCTS.map((p) => (p.derived?.kind === 'acumulado' ? null : this.legend(p, p.style)))),
      Promise.all(PRODUCTS.map((p) => (p.derived?.kind === 'acumulado' ? null : this.legend(p, p.encode)))),
    ]);
    const acc: RadarLegend = { colormap: 'nubento-acumulado', vmin: 0, vmax: ACC_MAX, colors: accColors() };
    const products: RadarProduct[] = PRODUCTS.map((p, i) => ({
      id: p.id,
      name: p.name,
      short: p.short,
      unit: p.unit,
      help: p.help,
      filterable: p.filteredKey !== null,
      rangeKm: p.rangeKm,
      longRange: p.longRange,
      longRangeKm: p.longRange ? LONG_RANGE_KM : null,
      legend: p.derived?.kind === 'acumulado' ? acc : legends[i],
      encoding: p.derived?.kind === 'acumulado' ? acc : encodings[i],
      ticks: p.ticks,
      words: p.words,
      filteredFrom: p.filteredFrom,
      note: p.note,
      derived: p.derived ?? null,
      // Un producto calculado usa las teselas de su fuente (misma caché del servidor y del navegador).
      tileTemplate: `/api/radar/teselas/${p.derived?.source ?? p.id}/{id}/{z}/{x}/{y}.png`,
    }));
    return {
      generatedAt: new Date(this.now()).toISOString(),
      simulation: this.simulation,
      attribution: this.simulation
        ? 'Radar: SIMULACIÓN de Nubento (no son datos reales)'
        : 'Radar: <a href="https://webmet.ohmc.ar/" target="_blank" rel="noopener">WebMet · OHMC</a> (SINARAME)',
      products,
      radars,
      nativeZoom: NATIVE_ZOOM,
      status: this.statusSnapshot(),
    };
  }

  private statusSnapshot(): SourceStatus {
    const note = this.simulation ? 'Modo simulación: tormentas inventadas para probar la interfaz.' : null;
    return { ...this.status, note };
  }

  /** Barridos recientes de un radar para una clave de producto de WebMet (p. ej. "COLMAX" o "VRADo"). */
  private framesOf(code: string, key: string, range: RadarRange = 'normal', windowMin = WINDOW_MIN): Promise<RadarFrame[]> {
    const ck = `${code}|${key}|${range}|${windowMin}`;
    const c = this.frames.get(ck);
    if (c && this.now() - c.at < TTL.frames) return Promise.resolve(c.value);
    let p = this.framesPending.get(ck);
    if (!p) {
      const end = new Date(this.now());
      const start = new Date(end.getTime() - windowMin * 60_000);
      // Una consulta por estrategia de escaneo (los AR usan otra que los RMA), como el visor de WebMet.
      const queries = scansFor(code, range).map((scan) => {
        const q = new URLSearchParams({
          radar_code: code,
          product_key: key,
          strategy: scan.strategy,
          page_size: '100',
          start_time: start.toISOString(),
          end_time: end.toISOString(),
        });
        for (const v of scan.vols) q.append('vol_nr', v);
        const page = (n: number) => {
          q.set('page', String(n));
          return this.limit(() => this.track(this.upstream.json(`/cogs?${q}`)));
        };
        // WebMet da hasta 100 por página: con mucha historia puede hacer falta una segunda (como mucho 3).
        return page(1).then(async (j: any) => {
          const out = [j];
          for (let n = 2; n <= (windowMin > 400 ? 4 : 3) && Number(j?.total) > (n - 1) * 100; n++) out.push(await page(n));
          return out;
        });
      });
      p = Promise.all(queries)
        .then((pages) => pages.flat())
        .then((js) => {
          const seen = new Set<number>();
          const value = js
            .flatMap((j) => parseCogs(j, range === 'largo'))
            .map((c) => c.frame)
            .filter((f) => f.radar === code && !seen.has(f.id) && seen.add(f.id))
            .sort((a, b) => a.time.localeCompare(b.time));
          this.frames.set(ck, { at: this.now(), value });
          return value;
        })
        .catch((e) => {
          if (c) return c.value;
          throw e;
        })
        .finally(() => this.framesPending.delete(ck));
      this.framesPending.set(ck, p);
    }
    return p;
  }

  /**
   * Barridos recientes de los radares pedidos, para un producto. Los códigos desconocidos se ignoran;
   * un producto desconocido usa el de por defecto. `filtered` se ignora si el producto no tiene versión filtrada.
   */
  async framesFor(codes: string[], productId: string = DEFAULT_PRODUCT, filtered = true, wantRange: RadarRange = 'normal', historyMin?: number, acc24 = false): Promise<RadarFramesResponse> {
    const p = productById(productId) ?? productById(DEFAULT_PRODUCT)!;
    const key = webmetKey(p, filtered);
    // Largo alcance solo existe en reflectividad: para los demás productos, el normal.
    const range: RadarRange = wantRange === 'largo' && p.longRange ? 'largo' : 'normal';
    const known = new Set((await this.radars().catch(() => [])).map((r) => r.code));
    const wanted = [...new Set(codes)].filter((c) => known.has(c)).slice(0, MAX_RADARS_PER_REQUEST);
    const d = p.derived;
    const hist = (HISTORY_MIN as readonly number[]).includes(historyMin ?? -1) ? historyMin! + HISTORY_MARGIN_MIN : WINDOW_MIN;
    const win = d?.kind === 'acumulado' ? ACC_WINDOW_MIN : hist;
    let lists = await Promise.all(wanted.map((c) => this.framesOf(c, key, range, win).catch(() => [] as RadarFrame[])));
    if (d?.kind !== 'acumulado') await Promise.all(wanted.map((c, i) => this.pairRaw(c, key, range, win, lists[i])));
    if (d?.kind === 'acumulado') {
      // No hay animación: alcanzan los últimos barridos de cada radar, con cuántos entran en cada suma.
      // 24 h: la lista de un día (solo si se la pide: son 3–4 consultas por radar).
      const longs = acc24 ? await Promise.all(wanted.map((c) => this.framesOf(c, key, range, ACC24_WINDOW_MIN).catch(() => [] as RadarFrame[]))) : null;
      lists = lists.map((l, i) =>
        l.slice(-3).map((f) => ({
          ...f,
          acc: {
            '1': this.accSummary(l, f.id, 1),
            '3': this.accSummary(l, f.id, 3),
            ...(longs ? { '24': this.accSummary(longs[i], f.id, 24) } : {}),
          },
        })),
      );
    }
    if (d && 'pair' in d) {
      // Cada barrido de ZDR (granizo) o de velocidad (rotación) con el de Z 0,5° de la misma hora y radar (WebMet los
      // publica juntos, con otro id).
      const zp = productById(d.pair)!;
      const zs = await Promise.all(wanted.map((c) => this.framesOf(c, webmetKey(zp, filtered), 'normal', win).catch(() => [] as RadarFrame[])));
      await Promise.all(wanted.map((c, i) => this.pairRaw(c, webmetKey(zp, filtered), 'normal', win, zs[i])));
      lists = lists.map((l, i) => {
        // Granizo: el mismo volumen (±1 s). Rotación: la velocidad sale de otro volumen (el 02, ~5 min corrido), así
        // que vale la Z más cercana hasta ±6 min: solo se usa para saber dónde hay eco (ver azShearField).
        const tol = d.kind === 'rotacion' || d.kind === 'divergencia' || d.kind === 'srv' ? 6 * 60_000 : 1000;
        const zt = zs[i].map((f) => ({ t: Date.parse(f.time), id: f.id }));
        return l.flatMap((f) => {
          const t = Date.parse(f.time);
          let best: { t: number; id: number } | null = null;
          for (const c of zt) if (Math.abs(c.t - t) <= tol && (!best || Math.abs(c.t - t) < Math.abs(best.t - t))) best = c;
          return best ? [{ ...f, pair: best.id }] : [];
        });
      });
    }
    return {
      generatedAt: new Date(this.now()).toISOString(),
      simulation: this.simulation,
      product: p.id,
      filtered: key === p.filteredKey,
      range,
      frames: lists.flat(),
      status: this.statusSnapshot(),
    };
  }

  /**
   * Tesela PNG de un barrido, pintada con la paleta "lectora" del producto (`encode`): el navegador la vuelve a
   * pintar con la paleta elegida. Inmutable: se guarda en memoria
   * hasta MAX_TILE_BYTES. Producto desconocido → 404 (no se aceptan paletas arbitrarias).
   */
  async tile(productId: string, id: number, z: number, x: number, y: number): Promise<{ status: number; body: Buffer | null }> {
    const acc = parseAccSrc(productId);
    if (acc) return this.accTile(productId, acc.hours, acc.zr, acc.cap, acc.qc, id, z, x, y);
    const prod = productById(productId);
    if (!prod) return { status: 404, body: null };
    const key = `${prod.id}/${id}/${z}/${x}/${y}`;
    const hit = this.tiles.get(key);
    if (hit) {
      this.tiles.delete(key); // LRU: al final
      this.tiles.set(key, hit);
      return { status: 200, body: hit };
    }
    let p = this.tilesPending.get(key);
    if (!p) {
      p = this.limit(() => this.upstream.tile(id, z, x, y, prod.encode))
        .then((r) => (r.status === 200 && r.body && this.rawOf.has(id) ? this.fillHoles(prod, r.body, this.rawOf.get(id)!, z, x, y).then((body) => ({ status: 200, body })) : r))
        .then((r) => {
          if (r.status === 200 && r.body) this.store(key, r.body);
          return r;
        })
        .catch((e) => {
          this.status.error = (e as Error).message;
          return { status: e instanceof UpstreamError ? 502 : 504, body: null };
        })
        .finally(() => this.tilesPending.delete(key));
      this.tilesPending.set(key, p);
    }
    return p;
  }

  /**
   * Anota el barrido sin filtrar de cada barrido filtrado de Z (misma hora, ±2 s). Solo Z 0,5° y Z máx: el filtro de
   * WebMet a veces borra el núcleo más fuerte (ver coreHoles).
   */
  private async pairRaw(code: string, key: string, range: RadarRange, win: number, list: RadarFrame[]) {
    if ((key !== 'DBZH' && key !== 'COLMAX' && key !== 'ZDR') || !list.length || list.every((f) => this.rawOf.has(f.id))) return;
    const near = (l: RadarFrame[], t: number) => l.find((q) => Math.abs(Date.parse(q.time) - t) <= 2000)?.id;
    const [raws, refs] = await Promise.all([
      this.framesOf(code, `${key}o`, range, win).catch(() => [] as RadarFrame[]),
      key === 'ZDR' ? this.framesOf(code, 'DBZHo', range, win).catch(() => [] as RadarFrame[]) : null,
    ]);
    for (const f of list) {
      const t = Date.parse(f.time);
      const raw = near(raws, t);
      const ref = refs ? near(refs, t) : undefined;
      if (raw !== undefined && (!refs || ref !== undefined)) this.rawOf.set(f.id, { raw, ref });
    }
    // Tope de memoria: los más viejos primero.
    for (const k of this.rawOf.keys()) {
      if (this.rawOf.size <= 50_000) break;
      this.rawOf.delete(k);
    }
  }

  /**
   * Rellena con el valor sin filtrar los agujeros que el filtro dejó en medio de una tormenta. Solo si hay un núcleo
   * en la tesela (Z ≥ 40 dBZ; en ZDR, según la Z sin filtrar): si no, no pide nada más. Ante cualquier falla, la
   * filtrada tal cual.
   */
  private async fillHoles(prod: ProductDef, body: Buffer, pair: { raw: number; ref?: number }, z: number, x: number, y: number): Promise<Buffer> {
    try {
      const a = decodePngRgba(body);
      if (!a) return body;
      const S = a.width * a.height;
      const values = async (p: ProductDef, px: Uint8Array) => {
        const legend = await this.legend(p, p.encode);
        if (!legend) return null;
        const lookup = colorLookup(legend.colors);
        const n = legend.colors.length - 1;
        const v = new Float32Array(S).fill(NaN);
        for (let i = 0, j = 0; i < S; i++, j += 4) if (px[j + 3] >= 128) v[i] = legend.vmin + (lookup((px[j] << 16) | (px[j + 1] << 8) | px[j + 2]) / n) * (legend.vmax - legend.vmin);
        return v;
      };
      const rawTile = async (id: number, p: ProductDef) => {
        const r = await this.limit(() => this.upstream.tile(id, z, x, y, p.encode));
        const b = r.status === 200 && r.body ? decodePngRgba(r.body) : null;
        return b && b.width === a.width && b.height === a.height ? b : null;
      };
      const fv = await values(prod, a.rgba);
      if (!fv) return body;
      // Dónde está el núcleo: en Z, la misma tesela; en ZDR, la Z sin filtrar del mismo barrido.
      const zp = productById('dbzh')!;
      let ref: Float32Array | null = fv;
      if (pair.ref !== undefined) {
        const zt = await rawTile(pair.ref, zp);
        ref = zt ? await values(zp, zt.rgba) : null;
      }
      if (!ref) return body;
      let core = false;
      for (let i = 0; i < S && !core; i++) core = ref[i] >= 40;
      if (!core) return body;
      const b = await rawTile(pair.raw, prod);
      const rv = b ? await values(prod, b.rgba) : null;
      if (!b || !rv) return body;
      const mask = pair.ref !== undefined ? coreHoles(fv, rv, a.width, a.height, ref, HOLES_ZDR) : coreHoles(fv, rv, a.width, a.height, rv, HOLES_Z);
      let filled = 0;
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        a.rgba.set(b.rgba.subarray(i * 4, i * 4 + 4), i * 4);
        filled++;
      }
      return filled ? encodePngRgba(a.width, a.height, a.rgba) : body;
    } catch {
      return body;
    }
  }

  private store(key: string, body: Buffer) {
    this.tiles.set(key, body);
    this.tileBytes += body.length;
    for (const [k, v] of this.tiles) {
      if (this.tileBytes <= MAX_TILE_BYTES) break;
      this.tiles.delete(k);
      this.tileBytes -= v.length;
    }
  }

  /**
   * Barridos que entran en la suma que termina en `endId`, de más viejo a más nuevo, con su peso (horas). Si hay
   * dos volúmenes a la misma hora se usa uno solo (el 01). Lista vacía: el barrido no está en la lista `l`.
   */
  private accFrames(l: RadarFrame[], endId: number, hours: AccHours): { frames: RadarFrame[]; w: number[]; coverage: number } {
    const end = l.find((f) => f.id === endId);
    if (!end) return { frames: [], w: [], coverage: 0 };
    const tEnd = Date.parse(end.time);
    const from = tEnd - hours * 3600_000 - 20 * 60_000;
    const picked: RadarFrame[] = [];
    for (const f of [...l].sort((a, b) => a.time.localeCompare(b.time))) {
      const t = Date.parse(f.time);
      if (t < from || t > tEnd) continue;
      const last = picked.at(-1);
      if (last && t - Date.parse(last.time) < 60_000) {
        // Mismo momento: queda el final pedido, o si no el volumen 01.
        if (f.id === endId || (last.id !== endId && f.vol === '01' && last.vol !== '01')) picked[picked.length - 1] = f;
        continue;
      }
      picked.push(f);
    }
    const { w, coverage } = accWeights(picked.map((f) => Date.parse(f.time)), hours);
    return { frames: picked, w, coverage };
  }

  private accSummary(l: RadarFrame[], endId: number, hours: AccHours) {
    const a = this.accFrames(l, endId, hours);
    return { n: a.w.filter((x) => x > 0).length, coverage: Math.round(a.coverage * 100) / 100 };
  }

  /**
   * La lista de barridos de DBZH (filtrada o no) que tiene este id, de las que se pidieron para acumulados. 24 h: la
   * de un día del mismo radar y clave (se pide si no está).
   */
  private async accList(id: number, hours: AccHours): Promise<RadarFrame[] | null> {
    for (const [k, c] of this.frames) {
      if (!k.endsWith(`|normal|${ACC_WINDOW_MIN}`) && !k.endsWith(`|normal|${ACC24_WINDOW_MIN}`)) continue;
      if (!c.value.some((f) => f.id === id)) continue;
      if (hours !== 24 || k.endsWith(`|normal|${ACC24_WINDOW_MIN}`)) return c.value;
      const [code, key] = k.split('|');
      return this.framesOf(code, key, 'normal', ACC24_WINDOW_MIN).catch(() => null);
    }
    return null;
  }

  /**
   * Tesela de lluvia acumulada de un radar: suma la lluvia estimada (Z‑R) de cada barrido de DBZH de la ventana,
   * por su intervalo, y la devuelve pintada con la paleta lectora de acumulado (ver shared/acumulado.ts). Se guarda:
   * los barridos de una ventana que ya pasó no cambian.
   */
  private accTile(src: string, hours: AccHours, zr: AccZR, cap: boolean, qc: boolean, id: number, z: number, x: number, y: number): Promise<{ status: number; body: Buffer | null }> {
    const key = `${src}/${id}/${z}/${x}/${y}`;
    const hit = this.tiles.get(key);
    if (hit) return Promise.resolve({ status: 200, body: hit });
    let p = this.tilesPending.get(key);
    if (p) return p;
    p = (async () => {
      // Con más detalle que el zoom de cálculo (1 y 3 h: ACC_ZOOM, ~1 km; 24 h: ACC24_ZOOM, ~2,5 km): la parte que
      // corresponde de esa tesela, ampliada. Acercar el mapa no vuelve a sumar todo.
      const zc = hours === 24 ? ACC24_ZOOM : ACC_ZOOM;
      if (z > zc) {
        const k = z - zc;
        const parent = await this.accTile(src, hours, zr, cap, qc, id, zc, x >> k, y >> k);
        if (parent.status !== 200 || !parent.body) return parent;
        const img = decodePngRgba(parent.body);
        if (!img) return { status: 502, body: null };
        const n = 1 << k;
        const W = img.width, H = img.height;
        const ox = ((x % n) * W) / n, oy = ((y % n) * H) / n;
        const out = new Uint8Array(W * H * 4);
        let any = false;
        for (let yy = 0; yy < H; yy++)
          for (let xx = 0; xx < W; xx++) {
            const si = (Math.floor(oy + yy / n) * W + Math.floor(ox + xx / n)) * 4;
            const di = (yy * W + xx) * 4;
            out[di] = img.rgba[si];
            out[di + 1] = img.rgba[si + 1];
            out[di + 2] = img.rgba[si + 2];
            out[di + 3] = img.rgba[si + 3];
            if (img.rgba[si + 3]) any = true;
          }
        if (!any) return { status: 404, body: null };
        const body = encodePngRgba(W, H, out);
        this.store(key, body);
        return { status: 200, body };
      }
      const l = await this.accList(id, hours);
      if (!l) return { status: 404, body: null };
      const { frames, w } = this.accFrames(l, id, hours);
      const dbzh = productById('dbzh')!;
      const legend = await this.legend(dbzh, dbzh.encode);
      if (!legend) return { status: 502, body: null };
      const lookup = colorLookup(legend.colors);
      const n = legend.colors.length - 1;
      const dbzOf = (i: number) => legend.vmin + (i / n) * (legend.vmax - legend.vmin);
      // Lluvia (mm/h) de cada escalón de la paleta lectora de WebMet: una sola vez por tesela.
      const rate = new Float32Array(legend.colors.length).map((_, i) => (dbzOf(i) < ACC_MIN_DBZ ? 0 : rainRate(dbzOf(i), zr, cap)));
      // Cada barrido: su peso en la suma y si entra en la historia para reconocer ecos fijos.
      const want = new Map<number, { f: RadarFrame; w: number; s: boolean }>();
      frames.forEach((f, i) => w[i] > 0 && want.set(f.id, { f, w: w[i], s: false }));
      if (qc) {
        // 1 h: 2 h de historia (~14 barridos, alcanza para ver si titila); 3 y 24 h: su propia ventana.
        const st = this.accFrames(l, id, (hours === 1 ? 2 : hours) as AccHours);
        st.frames.forEach((f, i) => {
          if (!(st.w[i] > 0)) return;
          const u = want.get(f.id);
          if (u) u.s = true;
          else want.set(f.id, { f, w: 0, s: true });
        });
      }
      const radar = frames.at(-1);
      // Suma incremental: se guarda la suma de esta tesela y, para otro final, solo se suman o restan los barridos
      // cuyo peso cambió (con un volumen nuevo, 3 o 4). Así 24 h no vuelve a pedir el día entero a WebMet.
      const sk = `${src}|${radar?.radar ?? ''}|${z}/${x}/${y}`;
      const run = (this.accRuns.get(sk) ?? Promise.resolve()).then(async () => {
        const prev = this.accState.get(sk);
        const old = prev && prev.rate.every((r, i) => r === rate[i]) ? prev : null;
        const delta: { f: RadarFrame; d: number; ds: number }[] = [];
        for (const [fid, u] of want) {
          const o = old?.per.get(fid);
          const d = u.w - (o?.w ?? 0);
          const ds = (u.s ? 1 : 0) - (o?.s ? 1 : 0);
          if (Math.abs(d) > 1e-9 || ds) delta.push({ f: u.f, d, ds });
        }
        if (old) for (const [fid, o] of old.per) if (!want.has(fid)) delta.push({ f: o.f, d: -o.w, ds: o.s ? -1 : 0 });
        const got = await Promise.all(delta.map((u) => this.tile('dbzh', u.f.id, z, x, y)));
        if (got.some((g) => g.status !== 200 && g.status !== 404)) return null;
        let W = old?.W ?? 0, H = old?.H ?? 0;
        let acc = old ? { sum: new Float64Array(old.sum), cnt: new Uint16Array(old.cnt), s1: new Float32Array(old.s1), s2: new Float32Array(old.s2) } : null;
        let nStat = old?.nStat ?? 0;
        const bits = new Map(old?.bits ?? []);
        got.forEach((g, k) => {
          const u = delta[k];
          nStat += u.ds;
          if (u.ds > 0) bits.set(u.f.id, null);
          if (u.ds < 0) bits.delete(u.f.id);
          if (g.status !== 200 || !g.body) return;
          const img = decodePngRgba(g.body);
          if (!img) return;
          if (!acc) {
            W = img.width;
            H = img.height;
            acc = { sum: new Float64Array(W * H), cnt: new Uint16Array(W * H), s1: new Float32Array(W * H), s2: new Float32Array(W * H) };
          }
          if (img.width !== W || img.height !== H) return;
          const px = img.rgba;
          const idx = new Int16Array(W * H).fill(-1);
          const dbz = new Float32Array(W * H).fill(NaN);
          for (let i = 0, j = 0; i < W * H; i++, j += 4) {
            if (px[j + 3] < 128) continue;
            const c = lookup((px[j] << 16) | (px[j + 1] << 8) | px[j + 2]);
            if (rate[c] <= 0) continue;
            idx[i] = c;
            dbz[i] = dbzOf(c);
          }
          if (qc) dropStreaks(dbz, W, H, tileGeom(u.f, z, x, y, W));
          if (u.ds > 0) bits.set(u.f.id, presenceBits(dbz));
          const { sum, cnt, s1, s2 } = acc;
          for (let i = 0; i < W * H; i++) {
            const v = dbz[i];
            if (Number.isNaN(v)) continue;
            if (u.d) sum[i] += rate[idx[i]] * u.d;
            if (u.ds) {
              cnt[i] += u.ds;
              s1[i] += v * u.ds;
              s2[i] += v * v * u.ds;
            }
          }
        });
        if (!acc) return { acc: null, W, H, nStat, seq: [] };
        this.accState.delete(sk);
        this.accState.set(sk, { ...(acc as NonNullable<typeof acc>), W, H, rate, nStat, bits, per: new Map([...want].map(([fid, u]) => [fid, u])) });
        while (this.accState.size > ACC_STATE_MAX) this.accState.delete(this.accState.keys().next().value!);
        const seq = [...want.values()].filter((u) => u.s).sort((p, q) => p.f.time.localeCompare(q.f.time)).map((u) => bits.get(u.f.id) ?? null);
        return { acc: acc as NonNullable<typeof acc>, W, H, nStat, seq };
      });
      const tail = run.then(() => undefined, () => undefined);
      this.accRuns.set(sk, tail);
      void tail.then(() => this.accRuns.get(sk) === tail && this.accRuns.delete(sk));
      const r = await run;
      if (!r) return { status: 502, body: null };
      if (!r.acc) return { status: 404, body: null };
      const { W, H } = r;
      const s = r.acc.sum;
      const fixed = qc ? clutterMask({ ...r.acc, flips: countFlips(r.seq, W * H), n: r.nStat, W, H, steady: hours === 24 }) : null;
      const out = new Uint8Array(W * H * 4);
      for (let i = 0; i < W * H; i++) {
        if (s[i] < ACC_MIN_MM || fixed?.[i]) continue;
        const c = accColor(Math.min(ACC_N - 1, Math.round(s[i] / ACC_STEP)));
        out[i * 4] = parseInt(c.slice(1, 3), 16);
        out[i * 4 + 1] = parseInt(c.slice(3, 5), 16);
        out[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
        out[i * 4 + 3] = 255;
      }
      const body = encodePngRgba(W, H, out);
      this.store(key, body);
      return { status: 200, body };
    })()
      .catch(() => ({ status: 502, body: null }))
      .finally(() => this.tilesPending.delete(key));
    this.tilesPending.set(key, p);
    return p;
  }

  /**
   * Núcleos convectivos y topes de los últimos WINDOW_MIN minutos, calculados por el OHMC con el volumen completo
   * (GET /tops-cores y /tops-cores/{id}/features, como el visor de WebMet). La lista se pide como mucho cada 90 s
   * por grupo de radares; los núcleos de cada registro no cambian y se guardan.
   */
  /**
   * Lluvia de todos los radares (mm/h, Z‑R convectiva con tope de granizo, como «Lluvia») cerca de la hora `t`,
   * pasada a una grilla regular en grados: para calibrar la lluvia estimada por satélite. NaN = ningún radar mira
   * ahí; 0 = el radar mira y no llueve. Solo hasta `maxKm` de cada radar (lejos el haz pasa alto y subestima).
   * Usa teselas de poco detalle (zoom 5, ~5 km): ~50 pedidos para los 21 radares.
   */
  async rainGrid(t: number, g: GridSpec, maxKm = 200, tolMin = 5): Promise<{ grid: Float32Array; radars: string[]; cover: Uint8Array }> {
    const Z = 5, S = 256;
    const sites = await this.radars();
    const dbzh = productById('dbzh')!;
    const legend = await this.legend(dbzh, dbzh.encode);
    if (!legend) throw new Error('sin paleta de reflectividad');
    const lookup = colorLookup(legend.colors);
    const n = legend.colors.length - 1;
    const dbzOf = (i: number) => legend.vmin + (i / n) * (legend.vmax - legend.vmin);
    const rate = new Float32Array(legend.colors.length).map((_, i) => (dbzOf(i) < ACC_MIN_DBZ ? 0 : rainRate(dbzOf(i), 'conv', true)));
    // El barrido más cercano a `t` de cada radar (de a 8 radares por consulta, como el visor).
    const codes = sites.map((r) => r.code);
    const lists: RadarFrame[] = [];
    for (let i = 0; i < codes.length; i += MAX_RADARS_PER_REQUEST) lists.push(...(await this.framesFor(codes.slice(i, i + MAX_RADARS_PER_REQUEST), 'dbzh', true)).frames);
    const grid = new Float32Array(g.W * g.H).fill(NaN);
    const cover = new Uint8Array(g.W * g.H);
    const used: string[] = [];
    const world = S * 2 ** Z;
    const gx = (lon: number) => ((lon + 180) / 360) * world;
    const gy = (lat: number) => {
      const sin = Math.sin((lat * Math.PI) / 180);
      return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
    };
    await Promise.all(
      sites.map(async (site) => {
        let f: RadarFrame | null = null;
        for (const c of lists) if (c.radar === site.code && Math.abs(Date.parse(c.time) - t) <= tolMin * 60_000 && (!f || Math.abs(Date.parse(c.time) - t) < Math.abs(Date.parse(f.time) - t))) f = c;
        if (!f) return;
        const [W, Sb, E, N] = f.bbox;
        const tx0 = Math.floor(gx(W) / S), tx1 = Math.floor(gx(E) / S), ty0 = Math.floor(gy(N) / S), ty1 = Math.floor(gy(Sb) / S);
        // Teselas del radar en una tabla (fila × columna): buscarlas con un texto por celda costaba la mitad del cálculo.
        const tw = tx1 - tx0 + 1;
        const tiles: (Float32Array | null)[] = new Array(tw * (ty1 - ty0 + 1)).fill(null);
        const jobs: Promise<void>[] = [];
        for (let x = tx0; x <= tx1; x++)
          for (let y = ty0; y <= ty1; y++)
            jobs.push(
              this.tile('dbzh', f.id, Z, x, y).then((r) => {
                if (r.status === 404 || r.status === 204) return; // sin eco
                const img = r.status === 200 && r.body ? decodePngRgba(r.body) : null;
                if (!img || img.width !== S || img.height !== S) throw new Error('tesela de radar ilegible');
                const dbz = new Float32Array(S * S).fill(NaN);
                for (let i = 0, j = 0; i < S * S; i++, j += 4) if (img.rgba[j + 3] >= 128) dbz[i] = dbzOf(lookup((img.rgba[j] << 16) | (img.rgba[j + 1] << 8) | img.rgba[j + 2]));
                // Mismo filtro de interferencias y ruido que los acumulados.
                dropStreaks(dbz, S, S, tileGeom(f!, Z, x, y, S));
                const rr = new Float32Array(S * S);
                for (let i = 0; i < S * S; i++) if (!Number.isNaN(dbz[i])) rr[i] = rate[Math.round(((dbz[i] - legend.vmin) / (legend.vmax - legend.vmin)) * n)] ?? 0;
                tiles[(y - ty0) * tw + (x - tx0)] = rr;
              }),
            );
        // Si falla alguna tesela, ese radar no entra (mejor sin dato que un cero falso).
        if ((await Promise.allSettled(jobs)).some((j) => j.status === 'rejected')) return;
        used.push(site.code);
        const kLat = 111.2, kLon = 111.2 * Math.cos((site.lat * Math.PI) / 180);
        const dLat = site.rangeKm / kLat, dLon = site.rangeKm / kLon;
        const j0 = Math.max(0, Math.floor((g.n - (site.lat + dLat)) / g.step)), j1 = Math.min(g.H - 1, Math.ceil((g.n - (site.lat - dLat)) / g.step));
        const i0 = Math.max(0, Math.floor((site.lon - dLon - g.w) / g.step)), i1 = Math.min(g.W - 1, Math.ceil((site.lon + dLon - g.w) / g.step));
        // Columna de cada celda en el mundo de teselas (igual para todas las filas).
        const pxs = new Int32Array(i1 - i0 + 1);
        for (let i = i0; i <= i1; i++) pxs[i - i0] = Math.floor(gx(g.w + (i + 0.5) * g.step));
        const r2 = site.rangeKm * site.rangeKm, max2 = maxKm * maxKm;
        for (let j = j0; j <= j1; j++) {
          const lat = g.n - (j + 0.5) * g.step;
          const py = Math.floor(gy(lat));
          const trow = Math.floor(py / S) - ty0, prow = (py % S) * S;
          const dy2 = ((lat - site.lat) * kLat) ** 2;
          for (let i = i0; i <= i1; i++) {
            const dx = (g.w + (i + 0.5) * g.step - site.lon) * kLon;
            const d2 = dx * dx + dy2;
            if (d2 > r2) continue;
            const k = j * g.W + i;
            // Cobertura (para no tapar al radar con la estimación): todo el alcance.
            cover[k] = 1;
            if (d2 > max2 || d2 < 25) continue;
            const px = pxs[i - i0];
            const tc = Math.floor(px / S) - tx0;
            const tl = trow >= 0 && tc >= 0 && tc < tw ? tiles[trow * tw + tc] : null;
            const v = tl ? tl[prow + (px % S)] : 0;
            if (!(grid[k] >= v)) grid[k] = v;
          }
        }
      }),
    );
    return { grid, radars: used.sort(), cover };
  }

  async topes(codes: string[]): Promise<RadarTopsResponse> {
    const known = new Set((await this.radars().catch(() => [])).map((r) => r.code));
    const wanted = [...new Set(codes)].filter((c) => known.has(c)).sort().slice(0, MAX_RADARS_PER_REQUEST);
    const generatedAt = new Date(this.now()).toISOString();
    if (!wanted.length || this.simulation) return { generatedAt, records: [] };
    const ck = wanted.join(',');
    let list = this.topsLists.get(ck);
    if (!list || this.now() - list.at >= TTL.frames) {
      const end = new Date(this.now());
      const q = new URLSearchParams({ time_from: new Date(end.getTime() - WINDOW_MIN * 60_000).toISOString(), time_to: end.toISOString() });
      for (const c of wanted) q.append('radar_codes', c);
      try {
        list = { at: this.now(), value: parseTopsList(await this.limit(() => this.upstream.json(`/tops-cores?${q}`))) };
        this.topsLists.set(ck, list);
        if (this.topsLists.size > 200) this.topsLists.delete(this.topsLists.keys().next().value!);
      } catch {
        if (!list) return { generatedAt, records: [] };
      }
    }
    const cores = (id: number) => {
      const hit = this.topsCores.get(id);
      if (hit) return Promise.resolve(hit);
      let p = this.topsPending.get(id);
      if (!p) {
        p = this.limit(() => this.upstream.json(`/tops-cores/${id}/features`))
          .then((j) => {
            const v = parseTopsFeatures(j);
            this.topsCores.set(id, v);
            if (this.topsCores.size > 3000) this.topsCores.delete(this.topsCores.keys().next().value!);
            return v;
          })
          .finally(() => this.topsPending.delete(id));
        this.topsPending.set(id, p);
      }
      return p;
    };
    const records: StormCoresRecord[] = [];
    await Promise.all(
      list.value.map(async (r) => {
        const c = await cores(r.id).catch(() => null);
        if (c) records.push({ radar: r.radar, time: r.time, strategy: r.strategy, vol: r.vol, cores: c });
      }),
    );
    records.sort((a, b) => a.time.localeCompare(b.time) || a.radar.localeCompare(b.radar));
    return { generatedAt, records };
  }
}
