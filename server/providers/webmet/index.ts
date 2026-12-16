/**
 * Adaptador de radar WebMet (OHMC, Córdoba). Pide solo lo que el cliente está mirando, con caché:
 *   - radares: 6 h
 *   - lista de barridos por radar: 90 s
 *   - paleta: 24 h
 *   - teselas: en memoria (un barrido no cambia: su id es fijo), con tope de tamaño
 *
 * Las teselas pasan por el servidor de Nubento porque no sabemos si WebMet permite que otras
 * páginas las usen directo (CORS), y así cada tesela se baja una sola vez para todos los usuarios.
 * Ver docs/fuentes-webmet.md: desde IPs de datacenter WebMet responde 403.
 */
import type { RadarFrame, RadarFramesResponse, RadarInfoResponse, RadarLegend, RadarSite } from '../../../shared/radar.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { parseCogs, parseColormap, parseRadars, type CogStyle } from './parse.ts';

export const WEBMET_API = 'https://webmet.ohmc.ar/api/v1';
const UA = 'Nubento/0.1 (visor de radar; caché propia, pocos pedidos)';
const TIMEOUT_MS = 15_000;

/** Producto y estrategia que pide el visor de WebMet (URLs copiadas del navegador, 16/12/2026). */
export const PRODUCT = 'DBZH';
const STRATEGY = '0315';
const VOLS = ['01', '02'];
/** Paleta y escala que traían los 4 barridos reales vistos. Se piden explícitas para que la leyenda coincida. */
export const DEFAULT_STYLE: CogStyle = { colormap: 'grc_th', vmin: -20, vmax: 70 };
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
  private legendCache: Cached<RadarLegend | null> | null = null;
  private frames = new Map<string, Cached<RadarFrame[]>>();
  private framesPending = new Map<string, Promise<RadarFrame[]>>();
  private tiles = new Map<string, Buffer>();
  private tileBytes = 0;
  private tilesPending = new Map<string, Promise<{ status: number; body: Buffer | null }>>();
  private limit = limiter(MAX_UPSTREAM);
  /** Barridos cuya paleta propia difiere de la de la leyenda (para avisar si WebMet ignora los parámetros). */
  private styleMismatch = 0;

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

  async legend(): Promise<RadarLegend | null> {
    const c = this.legendCache;
    if (c && this.now() - c.at < TTL.legend) return c.value;
    const s = DEFAULT_STYLE;
    try {
      const j = await this.upstream.json(`/colormap/info/${PRODUCT}?colormap=${encodeURIComponent(s.colormap)}`);
      const value = parseColormap(j, s);
      this.legendCache = { at: this.now(), value };
      return value;
    } catch {
      return c?.value ?? null;
    }
  }

  async info(): Promise<RadarInfoResponse> {
    const [radars, legend] = await Promise.all([this.radars().catch(() => [] as RadarSite[]), this.legend()]);
    return {
      generatedAt: new Date(this.now()).toISOString(),
      simulation: this.simulation,
      attribution: this.simulation
        ? 'Radar: SIMULACIÓN de Nubento (no son datos reales)'
        : 'Radar: <a href="https://webmet.ohmc.ar/" target="_blank" rel="noopener">WebMet · OHMC</a> (SINARAME)',
      product: { key: PRODUCT, label: 'Reflectividad (DBZH)', unit: 'dBZ' },
      radars,
      legend,
      tileTemplate: '/api/radar/teselas/{id}/{z}/{x}/{y}.png',
      nativeZoom: NATIVE_ZOOM,
      status: this.statusSnapshot(),
    };
  }

  private statusSnapshot(): SourceStatus {
    const note = this.styleMismatch
      ? `${this.styleMismatch} barridos usan otra escala de colores que la leyenda: revisar.`
      : this.simulation
        ? 'Modo simulación: tormentas inventadas para probar la interfaz.'
        : null;
    return { ...this.status, note };
  }

  private framesOf(code: string): Promise<RadarFrame[]> {
    const c = this.frames.get(code);
    if (c && this.now() - c.at < TTL.frames) return Promise.resolve(c.value);
    let p = this.framesPending.get(code);
    if (!p) {
      const end = new Date(this.now());
      const start = new Date(end.getTime() - WINDOW_MIN * 60_000);
      const q = new URLSearchParams({
        radar_code: code,
        product_key: PRODUCT,
        strategy: STRATEGY,
        page_size: '100',
        start_time: start.toISOString(),
        end_time: end.toISOString(),
      });
      for (const v of VOLS) q.append('vol_nr', v);
      p = this.limit(() => this.track(this.upstream.json(`/cogs?${q}`)))
        .then((j) => {
          const parsed = parseCogs(j).filter((c) => c.frame.radar === code);
          this.styleMismatch += parsed.filter(
            (c) => c.style && (c.style.colormap !== DEFAULT_STYLE.colormap || c.style.vmin !== DEFAULT_STYLE.vmin || c.style.vmax !== DEFAULT_STYLE.vmax),
          ).length;
          const value = parsed.map((c) => c.frame).sort((a, b) => a.time.localeCompare(b.time));
          this.frames.set(code, { at: this.now(), value });
          return value;
        })
        .catch((e) => {
          if (c) return c.value;
          throw e;
        })
        .finally(() => this.framesPending.delete(code));
      this.framesPending.set(code, p);
    }
    return p;
  }

  /** Barridos recientes de los radares pedidos. Los códigos desconocidos se ignoran. */
  async framesFor(codes: string[]): Promise<RadarFramesResponse> {
    const known = new Set((await this.radars().catch(() => [])).map((r) => r.code));
    const wanted = [...new Set(codes)].filter((c) => known.has(c)).slice(0, MAX_RADARS_PER_REQUEST);
    const lists = await Promise.all(wanted.map((c) => this.framesOf(c).catch(() => [] as RadarFrame[])));
    return {
      generatedAt: new Date(this.now()).toISOString(),
      simulation: this.simulation,
      frames: lists.flat(),
      status: this.statusSnapshot(),
    };
  }

  /** Tesela PNG de un barrido. Inmutable: se guarda en memoria hasta MAX_TILE_BYTES. */
  async tile(id: number, z: number, x: number, y: number): Promise<{ status: number; body: Buffer | null }> {
    const key = `${id}/${z}/${x}/${y}`;
    const hit = this.tiles.get(key);
    if (hit) {
      this.tiles.delete(key); // LRU: al final
      this.tiles.set(key, hit);
      return { status: 200, body: hit };
    }
    let p = this.tilesPending.get(key);
    if (!p) {
      p = this.limit(() => this.upstream.tile(id, z, x, y, DEFAULT_STYLE))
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
}
