/**
 * Imágenes de GOES-19: datos abiertos de NOAA en el bucket público de AWS `noaa-goes19` (producto ABI-L2-CMIPF,
 * disco completo cada 10 min).
 *  - Canal 13 (infrarrojo, ~24 MB): temperatura del tope de las nubes, de día y de noche. Base para estimar lluvia.
 *  - Canal 1 (visible azul, ~74 MB): cómo se ven las nubes de día. Solo de día y solo la última hora.
 * Se bajan a pedido (nadie mirando = ningún pedido), de a uno, y de cada uno se guarda solo la grilla de Argentina.
 * Al navegador le llegan teselas PNG ya pintadas y el valor de un punto.
 */
import { SAT_GRID, VIS_GRID, irColor, satTemp, visBright, type GridSpec, type SatFrame, type SatFramesResponse } from '../../../shared/satelite.ts';
import { cosZenith } from '../../../shared/sol.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { encodePngRgba } from '../webmet/png.ts';
import { errorText, fileTimes, httpGlm, listKeys, type GlmUpstream } from '../glm/index.ts';
import { fork, type ChildProcess } from 'node:child_process';
import { setPriority } from 'node:os';

export const ABI_BUCKET = 'https://noaa-goes19.s3.amazonaws.com';
const PRODUCT = 'ABI-L2-CMIPF';
/** Imágenes infrarrojas que se guardan: 2 h (una cada 10 min). */
const KEEP = 13;
/** Visibles: la última hora (pesan 3 veces más y solo sirven de día). */
const KEEP_VIS = 7;
/** Más seguido no hay nada nuevo (una imagen cada 10 min, publicada ~10 min después de empezar). */
const MIN_REFRESH_MS = 60_000;
const MAX_TILE_BYTES = 16 * 1024 * 1024;

/** Baja y lee un archivo del ABI (url, hora de la imagen) → grilla en bytes. */
export type AbiReader = (url: string, t: number) => Promise<Uint8Array>;

/**
 * Lectores que corren en un proceso aparte con prioridad baja (ver abi-proc.ts): el radar no se traba y la memoria
 * se libera cuando el proceso termina (se cierra solo a los 60 s sin trabajo y se vuelve a abrir al necesitarlo).
 */
export function abiProcess(): { ir: AbiReader; vis: AbiReader } {
  let child: ChildProcess | null = null;
  let seq = 0;
  const waiting = new Map<number, { ok: (d: Uint8Array) => void; fail: (e: Error) => void }>();
  const start = () => {
    const c = fork(new URL('./abi-proc.ts', import.meta.url), [], { serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    try {
      setPriority(c.pid!, 19);
    } catch {
      /* sin permiso: igual anda */
    }
    c.on('message', (m: { id: number; data?: Uint8Array; error?: string }) => {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.data) w?.ok(new Uint8Array(m.data));
      else w?.fail(new Error(m.error ?? 'error al leer la imagen'));
    });
    c.on('exit', () => {
      if (child === c) child = null;
      for (const w of waiting.values()) w.fail(new Error('se cerró el lector de imágenes'));
      waiting.clear();
    });
    return c;
  };
  const run = (band: 'C01' | 'C13'): AbiReader => (url, t) =>
    new Promise((ok, fail) => {
      child ??= start();
      const id = ++seq;
      waiting.set(id, { ok, fail });
      child.send({ id, band, url, t });
    });
  return { ir: run('C13'), vis: run('C01') };
}

export type SatTheme = 'claro' | 'oscuro';
export type SatLayerKind = 'nubes';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Carpeta de una hora de un canal: ABI-L2-CMIPF/2026/351/23/OR_ABI-L2-CMIPF-M6C13 */
export function cmiPrefix(ms: number, band: 'C01' | 'C13'): string {
  const d = new Date(ms);
  const doy = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
  return `${PRODUCT}/${d.getUTCFullYear()}/${pad(doy, 3)}/${pad(d.getUTCHours())}/OR_${PRODUCT}-M6${band}`;
}

/** "…_s20263512300213_…" → "20263512300" (año, día, hora, minuto). */
export const frameId = (key: string) => /_s(\d{11})/.exec(key)?.[1] ?? '';

/**
 * Colores de las nubes por tema. Tema oscuro: blancas. Tema claro: gris pizarra (una nube blanca sobre un mapa
 * claro no se vería). Infrarrojo de noche con la misma lógica: más fría (más alta), más marcada.
 */
function cloudRgb(theme: SatTheme): (k: number) => [number, number, number] {
  return theme === 'oscuro' ? (k) => [205 + 50 * k, 210 + 45 * k, 218 + 37 * k] : (k) => [128 - 52 * k, 138 - 52 * k, 152 - 50 * k];
}

/** Opacidad de una nube visible según su brillo (0–1, raíz de la reflectancia): el suelo (~0,3) transparente. */
const visAlpha = (b: number) => Math.max(0, Math.min(1, (b - 0.36) / 0.42));
/** Opacidad de una nube infrarroja según su temperatura (°C), con la paleta de shared/satelite.ts. */
const irAlpha = (c: number) => irColor(c)[3] / 255;

interface Frame {
  time: number;
  ir: Uint8Array;
  vis?: Uint8Array;
}

export class GoesSat {
  private up: GlmUpstream;
  private readIr: AbiReader;
  private readVis: AbiReader;
  private data = new Map<string, Frame>();
  private visKeys = new Map<string, string>();
  private tiles = new Map<string, Buffer>();
  private tileBytes = 0;
  private lastRefresh = 0;
  private inflight: Promise<void> | null = null;
  private backfill: Promise<void> | null = null;
  status: SourceStatus = {
    id: 'goes-abi',
    label: 'NOAA GOES-19 · Nubes (ABI)',
    url: `${ABI_BUCKET}/index.html#${PRODUCT}/`,
    ok: false,
    lastSuccess: null,
    lastAttempt: null,
    error: null,
    items: 0,
    note: null,
  };

  constructor(up: GlmUpstream = httpGlm(), readers: { ir: AbiReader; vis: AbiReader } = abiProcess()) {
    this.up = up;
    this.readIr = readers.ir;
    this.readVis = readers.vis;
  }

  /**
   * Busca imágenes nuevas (como mucho cada 60 s). Espera solo la más nueva (infrarroja y, si es de día, visible);
   * las anteriores se bajan después, de a una, sin hacer esperar.
   */
  refresh(now = Date.now()): Promise<void> {
    if (this.inflight) return this.inflight;
    if (now - this.lastRefresh < MIN_REFRESH_MS) return Promise.resolve();
    this.lastRefresh = now;
    this.inflight = this.doRefresh(now).finally(() => (this.inflight = null));
    return this.inflight;
  }

  private async list(now: number, band: 'C01' | 'C13', n: number): Promise<string[]> {
    const prefixes = [...new Set([cmiPrefix(now - 2.4 * 3600_000, band), cmiPrefix(now - 1.2 * 3600_000, band), cmiPrefix(now, band)])];
    const lists = await Promise.all(prefixes.map((p) => this.up.text(`${ABI_BUCKET}/?list-type=2&prefix=${p}`)));
    return [...new Set(lists.flatMap(listKeys))]
      .filter((k) => fileTimes(k))
      .sort((a, b) => fileTimes(b)!.start - fileTimes(a)!.start)
      .slice(0, n);
  }

  private async doRefresh(now: number) {
    this.status.lastAttempt = new Date(now).toISOString();
    try {
      const [irKeys, visKeys] = await Promise.all([this.list(now, 'C13', KEEP), this.list(now, 'C01', KEEP_VIS).catch(() => [] as string[])]);
      if (!irKeys.length) throw new Error('El satélite no publicó imágenes en las últimas horas');
      const want = new Set(irKeys.map(frameId));
      for (const id of [...this.data.keys()]) if (!want.has(id)) this.data.delete(id);
      this.visKeys = new Map(visKeys.map((k) => [frameId(k), k]));
      const todo = irKeys.filter((k) => !this.data.has(frameId(k)));
      if (todo.length) await this.loadIr(todo[0]);
      const newest = frameId(irKeys[0]);
      await this.loadVis(newest).catch(() => undefined);
      if (!this.backfill)
        this.backfill = (async () => {
          for (const k of todo.slice(1)) await this.loadIr(k).catch(() => undefined);
          for (const id of this.visKeys.keys()) await this.loadVis(id).catch(() => undefined);
        })().finally(() => (this.backfill = null));
      this.status.ok = true;
      this.status.error = null;
      this.status.items = this.data.size;
      this.status.lastSuccess = new Date().toISOString();
    } catch (e) {
      this.status.ok = false;
      this.status.error = errorText(e);
    }
  }

  private async loadIr(key: string) {
    if (this.data.has(frameId(key))) return;
    const ir = await this.readIr(`${ABI_BUCKET}/${key}`, fileTimes(key)!.start);
    this.data.set(frameId(key), { time: fileTimes(key)!.start, ir });
  }

  /** El visible de una imagen, si hay archivo, todavía no se bajó y es de día en alguna parte de la zona. */
  private async loadVis(id: string) {
    const f = this.data.get(id), key = this.visKeys.get(id);
    if (!f || f.vis || !key) return;
    const g = VIS_GRID;
    const pts = [[g.n, g.w], [g.n, g.e], [g.s, g.w], [g.s, g.e], [(g.n + g.s) / 2, (g.w + g.e) / 2]];
    if (!pts.some(([la, lo]) => cosZenith(la, lo, f.time) > 0.05)) return;
    f.vis = await this.readVis(`${ABI_BUCKET}/${key}`, f.time);
    // Las teselas de esta imagen hechas solo con infrarrojo ya no sirven.
    for (const k of [...this.tiles.keys()]) if (k.includes(`/${id}/`)) this.tiles.delete(k);
  }

  frames(): SatFramesResponse {
    const frames: SatFrame[] = [...this.data.entries()]
      .sort((a, b) => a[1].time - b[1].time)
      .map(([id, f]) => ({ id, time: new Date(f.time).toISOString(), vis: !!f.vis }));
    this.status.items = frames.length;
    return { generatedAt: new Date().toISOString(), frames, status: this.status };
  }

  /** El infrarrojo de una imagen (códigos de satCode en SAT_GRID) y su hora. */
  irFrame(id: string): { time: number; ir: Uint8Array } | null {
    const f = this.data.get(id);
    return f ? { time: f.time, ir: f.ir } : null;
  }

  /** La imagen más nueva que ya está bajada. */
  newest(): string | null {
    let best: string | null = null, t = -Infinity;
    for (const [id, f] of this.data) if (f.time > t) (t = f.time), (best = id);
    return best;
  }

  /** Temperatura del tope (°C) en un punto, o null fuera de la zona o sin dato. */
  value(id: string, lon: number, lat: number): number | null {
    const g = this.data.get(id)?.ir;
    if (!g) return null;
    const v = sample(g, SAT_GRID, lon, lat);
    return v ? Math.round((satTemp(v) - 273.15) * 10) / 10 : null;
  }

  /**
   * Tesela PNG de nubes (256 px): de día el visible, de noche el infrarrojo, mezclados en el atardecer según la
   * altura del sol. 404: no hay esa imagen; 204: fuera de la zona.
   */
  tile(kind: SatLayerKind, id: string, z: number, x: number, y: number, theme: SatTheme): { status: number; body: Buffer | null } {
    const f = this.data.get(id);
    if (!f) return { status: 404, body: null };
    const key = `${kind}/${theme}/${id}/${z}/${x}/${y}`;
    const hit = this.tiles.get(key);
    if (hit) return { status: 200, body: hit };
    const S = 256, n = 2 ** z;
    const R = SAT_GRID;
    const lon0 = (x / n) * 360 - 180, lon1 = ((x + 1) / n) * 360 - 180;
    const latOf = (py: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / S)) / n))) * 180) / Math.PI;
    if (lon1 < R.w || lon0 > R.e || latOf(S) > R.n || latOf(0) < R.s) return { status: 204, body: null };
    const rgb = cloudRgb(theme);
    const out = new Uint8Array(S * S * 4);
    for (let py = 0; py < S; py++) {
      const lat = latOf(py + 0.5);
      if (lat > R.n || lat < R.s) continue;
      for (let px = 0; px < S; px++) {
        const lon = lon0 + ((px + 0.5) / S) * (lon1 - lon0);
        if (lon < R.w || lon > R.e) continue;
        // Peso del visible: 1 con el sol a más de ~10° sobre el horizonte, 0 de noche.
        const day = f.vis ? Math.max(0, Math.min(1, (cosZenith(lat, lon, f.time) - 0.05) / 0.12)) : 0;
        let a = 0, k = 0;
        if (day > 0) {
          const b = visBright(bilinear(f.vis!, VIS_GRID, lon, lat));
          if (Number.isFinite(b)) {
            a += day * visAlpha(b);
            k += day * b;
          }
        }
        if (day < 1) {
          const c = satTemp(bilinear(f.ir, SAT_GRID, lon, lat)) - 273.15;
          if (Number.isFinite(c)) {
            const ia = irAlpha(c);
            a += (1 - day) * ia;
            k += (1 - day) * Math.max(0, Math.min(1, (10 - c) / 80));
          }
        }
        if (a <= 0.01) continue;
        const [r, g, b] = rgb(Math.min(1, k));
        const o = (py * S + px) * 4;
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = Math.round(Math.min(1, a) * 235);
      }
    }
    const body = encodePngRgba(S, S, out);
    this.tiles.set(key, body);
    this.tileBytes += body.length;
    for (const [k2, v] of this.tiles) {
      if (this.tileBytes <= MAX_TILE_BYTES) break;
      this.tiles.delete(k2);
      this.tileBytes -= v.length;
    }
    return { status: 200, body };
  }
}

/** Código de la celda que contiene el punto (0 = sin dato). */
export function sample(g: Uint8Array, s: GridSpec, lon: number, lat: number): number {
  const i = Math.floor((lon - s.w) / s.step), j = Math.floor((s.n - lat) / s.step);
  return i < 0 || j < 0 || i >= s.W || j >= s.H ? 0 : g[j * s.W + i];
}

/** Código interpolado entre las 4 celdas vecinas (si falta alguna, la más cercana con dato). */
export function bilinear(g: Uint8Array, s: GridSpec, lon: number, lat: number): number {
  const fi = (lon - s.w) / s.step - 0.5, fj = (s.n - lat) / s.step - 0.5;
  const i0 = Math.floor(fi), j0 = Math.floor(fj);
  if (i0 < 0 || j0 < 0 || i0 + 1 >= s.W || j0 + 1 >= s.H) return sample(g, s, lon, lat);
  const wi = fi - i0, wj = fj - j0, k = j0 * s.W + i0;
  const a = g[k], b = g[k + 1], c = g[k + s.W], d = g[k + s.W + 1];
  if (a && b && c && d) return (a * (1 - wi) + b * wi) * (1 - wj) + (c * (1 - wi) + d * wi) * wj;
  return sample(g, s, lon, lat);
}
