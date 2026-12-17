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
import type { RadarFrame, RadarFramesResponse, RadarInfoResponse, RadarLegend, RadarProduct, RadarRange, RadarSite, RadarTopsResponse, StormCore, StormCoresRecord } from '../../../shared/radar.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { parseCogs, parseColormap, parseRadars, parseTopsFeatures, parseTopsList, type CogStyle } from './parse.ts';
import { DEFAULT_PRODUCT, LONG_RANGE_KM, PRODUCTS, productById, scansFor, webmetKey, type ProductDef } from './productos.ts';

export const WEBMET_API = 'https://webmet.ohmc.ar/api/v1';
const UA = 'Nubento/0.1 (visor de radar; caché propia, pocos pedidos)';
const TIMEOUT_MS = 15_000;

/** Ventana de barridos que se piden por radar (la animación usa hasta 90 min). */
export const WINDOW_MIN = 100;
/** ~1 km por píxel: zoom 7 con teselas de 256 px en latitudes argentinas. */
export const NATIVE_ZOOM = 7;
export const MAX_RADARS_PER_REQUEST = 8;

const TTL = { radars: 6 * 3600_000, frames: 90_000, legend: 24 * 3600_000 };
const MAX_TILE_BYTES = 48 * 1024 * 1024;
const MAX_UPSTREAM = 6;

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

export function httpUpstream(base = WEBMET_API): Upstream {
  const get = async (url: string, accept: string) => {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (r.status === 403) throw new UpstreamError('WebMet rechazó el pedido (403): puede estar bloqueando esta conexión', 403);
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
  private limit = limiter(MAX_UPSTREAM);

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
      Promise.all(PRODUCTS.map((p) => this.legend(p, p.style))),
      Promise.all(PRODUCTS.map((p) => this.legend(p, p.encode))),
    ]);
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
      legend: legends[i],
      encoding: encodings[i],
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
  private framesOf(code: string, key: string, range: RadarRange = 'normal'): Promise<RadarFrame[]> {
    const ck = `${code}|${key}|${range}`;
    const c = this.frames.get(ck);
    if (c && this.now() - c.at < TTL.frames) return Promise.resolve(c.value);
    let p = this.framesPending.get(ck);
    if (!p) {
      const end = new Date(this.now());
      const start = new Date(end.getTime() - WINDOW_MIN * 60_000);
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
        return this.limit(() => this.track(this.upstream.json(`/cogs?${q}`)));
      });
      p = Promise.all(queries)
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
  async framesFor(codes: string[], productId: string = DEFAULT_PRODUCT, filtered = true, wantRange: RadarRange = 'normal'): Promise<RadarFramesResponse> {
    const p = productById(productId) ?? productById(DEFAULT_PRODUCT)!;
    const key = webmetKey(p, filtered);
    // Largo alcance solo existe en reflectividad: para los demás productos, el normal.
    const range: RadarRange = wantRange === 'largo' && p.longRange ? 'largo' : 'normal';
    const known = new Set((await this.radars().catch(() => [])).map((r) => r.code));
    const wanted = [...new Set(codes)].filter((c) => known.has(c)).slice(0, MAX_RADARS_PER_REQUEST);
    let lists = await Promise.all(wanted.map((c) => this.framesOf(c, key, range).catch(() => [] as RadarFrame[])));
    const d = p.derived;
    if (d?.kind === 'granizo') {
      // Cada barrido de ZDR con el de Z 0,5° de la misma hora y radar (WebMet los publica juntos, con otro id).
      const zp = productById(d.pair)!;
      const zs = await Promise.all(wanted.map((c) => this.framesOf(c, webmetKey(zp, filtered), 'normal').catch(() => [] as RadarFrame[])));
      lists = lists.map((l, i) => {
        const byTime = new Map(zs[i].map((f) => [Date.parse(f.time), f.id]));
        return l.flatMap((f) => {
          const t = Date.parse(f.time);
          const pair = byTime.get(t) ?? byTime.get(t - 1000) ?? byTime.get(t + 1000);
          return pair === undefined ? [] : [{ ...f, pair }];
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
        .then((r) => {
          if (r.status === 200 && r.body) {
            this.tiles.set(key, r.body);
            this.tileBytes += r.body.length;
            for (const [k, v] of this.tiles) {
              if (this.tileBytes <= MAX_TILE_BYTES) break;
              this.tiles.delete(k);
              this.tileBytes -= v.length;
            }
          }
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
   * Núcleos convectivos y topes de los últimos WINDOW_MIN minutos, calculados por el OHMC con el volumen completo
   * (GET /tops-cores y /tops-cores/{id}/features, como el visor de WebMet). La lista se pide como mucho cada 90 s
   * por grupo de radares; los núcleos de cada registro no cambian y se guardan.
   */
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
