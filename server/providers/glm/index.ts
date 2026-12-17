/**
 * Rayos del GLM (Geostationary Lightning Mapper) del satélite GOES-19 de NOAA: datos abiertos en el bucket público
 * de AWS `noaa-goes19` (programa NOAA Open Data Dissemination). Un archivo cada 20 s, ~40 s después del dato.
 *
 * Se lee a pedido (nadie mirando = ningún pedido) y como mucho cada 20 s; los archivos ya leídos quedan en memoria
 * y solo se bajan los nuevos. Al navegador llega una lista chica de puntos, no los archivos (~250 KB cada uno).
 */
import type { LightningResponse } from '../../../shared/rayos.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { parseGlm, type Flash } from './parse.ts';

export const GLM_BUCKET = 'https://noaa-goes19.s3.amazonaws.com';
const PREFIX = 'GLM-L2-LCFA';
const UA = 'Nubento/0.1 (visor de rayos; caché propia, pocos pedidos)';
const TIMEOUT_MS = 10_000;
const CONCURRENCY = 12;
/** Un archivo cada 20 s: refrescar más seguido no trae nada nuevo. */
const MIN_REFRESH_MS = 20_000;
/** Lo que se guarda en memoria (la ventana más larga que se ofrece, con margen). */
const KEEP_MS = 35 * 60_000;
/** Tope de puntos por respuesta (los más nuevos): una tormenta enorme no debe trabar el celular. */
const MAX_FLASHES = 25_000;

export interface GlmUpstream {
  text(url: string): Promise<string>;
  bytes(url: string): Promise<Uint8Array>;
}

export function httpGlm(): GlmUpstream {
  const get = async (url: string) => {
    const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  };
  return {
    text: async (u) => (await get(u)).text(),
    bytes: async (u) => new Uint8Array(await (await get(u)).arrayBuffer()),
  };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Carpeta de una hora: GLM-L2-LCFA/2026/351/02/ (año, día del año, hora UTC). */
export function hourPrefix(ms: number): string {
  const d = new Date(ms);
  const doy = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
  return `${PREFIX}/${d.getUTCFullYear()}/${pad(doy, 3)}/${pad(d.getUTCHours())}/`;
}

/** Inicio y fin de un archivo según su nombre (…_s20263510200000_e20263510200200_…; el último dígito son décimas). */
export function fileTimes(key: string): { start: number; end: number } | null {
  const m = /_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})(\d)_e(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})(\d)_/.exec(key);
  if (!m) return null;
  const at = (y: string, j: string, h: string, mi: string, s: string, t: string) =>
    Date.UTC(+y, 0, 1) + (+j - 1) * 86_400_000 + +h * 3_600_000 + +mi * 60_000 + +s * 1000 + +t * 100;
  return { start: at(m[1], m[2], m[3], m[4], m[5], m[6]), end: at(m[7], m[8], m[9], m[10], m[11], m[12]) };
}

/** Claves de un listado ListObjectsV2 de S3. */
export function listKeys(xml: string): string[] {
  return [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]).filter((k) => k.endsWith('.nc'));
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

export class GlmFeed {
  private files = new Map<string, { end: number; flashes: Flash[] }>();
  private up: GlmUpstream;
  private parse: (b: Uint8Array) => Promise<Flash[]>;
  private lastRefresh = 0;
  private inflight: Promise<void> | null = null;
  status: SourceStatus = {
    id: 'goes-glm',
    label: 'NOAA GOES-19 · Rayos (GLM)',
    url: `${GLM_BUCKET}/index.html#${PREFIX}/`,
    ok: false,
    lastSuccess: null,
    lastAttempt: null,
    error: null,
    items: 0,
    note: null,
  };

  constructor(up: GlmUpstream = httpGlm(), parse = parseGlm) {
    this.up = up;
    this.parse = parse;
  }

  /** Baja los archivos nuevos de los últimos 35 min (como mucho cada 20 s; pedidos simultáneos esperan el mismo). */
  refresh(now = Date.now()): Promise<void> {
    if (this.inflight) return this.inflight;
    if (now - this.lastRefresh < MIN_REFRESH_MS) return Promise.resolve();
    this.lastRefresh = now;
    this.inflight = this.doRefresh(now).finally(() => (this.inflight = null));
    return this.inflight;
  }

  private async doRefresh(now: number) {
    this.status.lastAttempt = new Date(now).toISOString();
    try {
      const from = now - KEEP_MS;
      const prefixes = [...new Set([hourPrefix(from), hourPrefix((from + now) / 2), hourPrefix(now)])];
      const lists = await Promise.all(prefixes.map((p) => this.up.text(`${GLM_BUCKET}/?list-type=2&prefix=${p}`)));
      const keys = lists.flatMap(listKeys).filter((k) => (fileTimes(k)?.end ?? 0) >= from);
      // Los más nuevos primero: si el tiempo no alcanza (Netlify corta a los 10 s), lo reciente ya está.
      const todo = keys.filter((k) => !this.files.has(k)).sort((a, b) => fileTimes(b)!.end - fileTimes(a)!.end);
      const errors: string[] = [];
      await mapLimit(todo, CONCURRENCY, async (k) => {
        try {
          const flashes = await this.parse(await this.up.bytes(`${GLM_BUCKET}/${k}`));
          this.files.set(k, { end: fileTimes(k)!.end, flashes });
        } catch (e) {
          errors.push(`${k.split('/').pop()}: ${errorText(e)}`);
        }
      });
      for (const [k, f] of this.files) if (f.end < from) this.files.delete(k);
      if (!keys.length) throw new Error('El satélite no publicó archivos en la última media hora');
      if (todo.length && errors.length === todo.length && !this.files.size) throw new Error(`No se pudo leer ningún archivo. Primero: ${errors[0]}`);
      this.status.ok = true;
      this.status.error = errors.length ? `${errors.length} archivos con error. Primero: ${errors[0]}` : null;
      this.status.items = this.files.size;
      this.status.lastSuccess = new Date().toISOString();
    } catch (e) {
      this.status.ok = false;
      this.status.error = errorText(e);
    }
  }

  /** Rayos de los últimos `windowMin` minutos, contados desde el fin del último archivo leído. */
  snapshot(windowMin: number): LightningResponse {
    let latest = 0;
    for (const f of this.files.values()) latest = Math.max(latest, f.end);
    const from = latest - windowMin * 60_000;
    const all: Flash[] = [];
    for (const f of this.files.values()) if (f.end >= from) for (const x of f.flashes) if (x.t >= from) all.push(x);
    all.sort((a, b) => b.t - a.t);
    const flashes = all.slice(0, MAX_FLASHES).map(
      (x) => [Math.round(x.lon * 1000) / 1000, Math.round(x.lat * 1000) / 1000, Math.max(0, Math.round((latest - x.t) / 1000)), Math.round(x.energyFj)] as [number, number, number, number],
    );
    return {
      generatedAt: new Date().toISOString(),
      latest: latest ? new Date(latest).toISOString() : null,
      windowMin,
      source: { ...this.status, note: all.length > MAX_FLASHES ? `Se muestran los ${MAX_FLASHES} más nuevos de ${all.length}.` : null },
      flashes,
    };
  }
}

/** Texto legible de cualquier error (los de WebAssembly/Emscripten no siempre traen `message`). */
export function errorText(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  if (e && typeof e === 'object') {
    const o = e as { name?: unknown; errno?: unknown; code?: unknown };
    const parts = [o.name, o.code, o.errno !== undefined ? `errno ${o.errno}` : undefined].filter((x) => x !== undefined && x !== '');
    if (parts.length) return parts.join(' ');
  }
  return String(e);
}
