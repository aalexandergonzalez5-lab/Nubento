/**
 * Lluvia estimada por satélite: producto operativo «Enterprise Rain Rate» de NOAA (RRQPE, compuesto global de los
 * satélites geoestacionarios, 0,02° y cada 10 min), del bucket público de AWS `noaa-enterprise-rainrate-pds`.
 *
 * Se baja una imagen nueva cada 10 min (~5 MB), se recorta a la región y se guarda en un byte por celda, comprimida.
 * Con 24 h de imágenes se suman los acumulados, y se ajustan con los pluviómetros oficiales (ajuste.ts): sin eso no se
 * muestran, porque el satélite puede dar muchas veces más de lo que llovió. Al navegador le llegan teselas PNG donde el gris ES el código del valor
 * (ver shared/lluvia.ts), y las pinta con la paleta elegida.
 */
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { deflate, inflateSync } from 'node:zlib';
import type { LluviaNucleo } from '../../../shared/peligros.ts';
import { accHours, RR_GRID, RR_STEP_MIN, rrCode, rrValue, type RainFrame, type RainFramesResponse, type RainProductId } from '../../../shared/lluvia.ts';
import { ralear } from '../../../shared/historia.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { encodePngIndexed } from '../../png.ts';
import { errorText, httpGlm, listKeys, type GlmUpstream } from '../glm/index.ts';
import type { AbiReader } from '../goes/index.ts';
import { ajustar, campo, type Pluvio } from './ajuste.ts';

export const RR_BUCKET = 'https://noaa-enterprise-rainrate-pds.s3.amazonaws.com';
const PRODUCT = 'BLEND/RainRate-Blend-INST';
const STEP = RR_STEP_MIN * 60_000;
const MIN_REFRESH_MS = 60_000;
const POLL_MS = 150_000;
const MAX_TILE_BYTES = 12 * 1024 * 1024;
/** Un acumulado sin al menos esta parte de sus imágenes no se muestra: daría de menos sin avisar. */
export const MIN_COVERAGE = 0.5;
const deflateP = promisify(deflate);

const pad = (n: number) => String(n).padStart(2, '0');
export const hourDir = (ms: number): string => {
  const d = new Date(ms);
  return `${PRODUCT}/${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${pad(d.getUTCHours())}/`;
};
/** «…_s202612221350000_…» → «202612221350». */
export const rrId = (key: string): string => /_s(\d{12})\d*_/.exec(key)?.[1] ?? '';
export const idTime = (id: string): number => Date.UTC(+id.slice(0, 4), +id.slice(4, 6) - 1, +id.slice(6, 8), +id.slice(8, 10), +id.slice(10, 12));

const MM = Float32Array.from({ length: 256 }, (_, c) => (c ? rrValue(c) : 0));
const GRAY = Uint8Array.from({ length: 1024 }, (_, i) => (i % 4 === 3 ? 255 : i >> 2));
const pausa = () => new Promise<void>((r) => setImmediate(r));

type Acc = { id: string; n: number; pluvios: number; campo: ReturnType<typeof campo>; at: number; grids: Record<number, { g: Uint8Array; coverage: number }> };

export interface RainOptions {
  up?: GlmUpstream;
  read: AbiReader;
  /** Carpeta donde se guarda la historia (sobrevive a un reinicio). Sin esto, solo memoria. */
  dir?: string | null;
  /** Horas de historia. */
  hours?: number;
  /** Lo que midieron las estaciones oficiales en 24 h, para ajustar los acumulados. */
  pluvios?: () => Pluvio[];
}

export class SatRainNoaa {
  private up: GlmUpstream;
  private read: AbiReader;
  private dir: string | null;
  private keep: number;
  private pluvios: () => Pluvio[];
  private packed = new Map<string, Buffer>();
  private open = new Map<string, Uint8Array>();
  private tiles = new Map<string, Buffer>();
  private tileBytes = 0;
  private acc: Acc | null = null;
  /** La suma anterior: quien la está mirando la sigue viendo hasta que su página se entere de la nueva. */
  private accPrev: Acc | null = null;
  private accJob: Promise<Acc | null> | null = null;
  private accTry = 0;
  private last = 0;
  private inflight: Promise<void> | null = null;
  private filling: Promise<void> | null = null;
  private loaded: Promise<void> | null = null;
  /** Archivos que no se pudieron leer: se prueban un par de veces y no más. */
  private failed = new Map<string, number>();
  status: SourceStatus = {
    id: 'noaa-lluvia',
    label: 'NOAA · Lluvia estimada por satélite (Enterprise Rain Rate)',
    url: `${RR_BUCKET}/index.html#${PRODUCT}/`,
    ok: false,
    lastSuccess: null,
    lastAttempt: null,
    error: null,
    items: 0,
    note: 'Estimación a partir de las nubes, no una medición.',
  };

  constructor(o: RainOptions) {
    this.up = o.up ?? httpGlm();
    this.read = o.read;
    this.dir = o.dir ?? null;
    this.keep = (o.hours ?? 24) * 3600_000;
    this.pluvios = o.pluvios ?? (() => []);
  }

  /** Actualización continua (proceso persistente). */
  start() {
    const tick = async () => {
      await this.refresh();
      setTimeout(tick, POLL_MS).unref();
    };
    void tick();
  }

  refresh(now = Date.now()): Promise<void> {
    if (this.inflight) return this.inflight;
    if (now - this.last < MIN_REFRESH_MS) return Promise.resolve();
    this.last = now;
    return (this.inflight = this.doRefresh(now).finally(() => (this.inflight = null)));
  }

  private async fromDisk() {
    if (!this.dir) return;
    await mkdir(this.dir, { recursive: true });
    for (const f of await readdir(this.dir)) {
      const id = /^(\d{12})\.bin$/.exec(f)?.[1];
      if (!id) continue;
      if (Date.now() - idTime(id) > this.keep + 3600_000) await unlink(join(this.dir, f)).catch(() => undefined);
      else this.packed.set(id, await readFile(join(this.dir, f)));
    }
  }

  private async list(from: number, to: number): Promise<Map<string, string>> {
    const dirs = new Set<string>();
    for (let t = from; t <= to; t += 3600_000) dirs.add(hourDir(t));
    dirs.add(hourDir(to));
    const out = new Map<string, string>();
    const all = [...dirs];
    for (let i = 0; i < all.length; i += 6) {
      const xs = await Promise.all(all.slice(i, i + 6).map((d) => this.up.text(`${RR_BUCKET}/?list-type=2&prefix=${d}`)));
      for (const k of xs.flatMap(listKeys)) if (rrId(k)) out.set(rrId(k), k);
    }
    return out;
  }

  private async doRefresh(now: number) {
    this.status.lastAttempt = new Date(now).toISOString();
    try {
      await (this.loaded ??= this.fromDisk().catch(() => undefined));
      // Lo último (la hora actual y la anterior); la historia que falte se completa de fondo.
      const recent = await this.list(now - 2 * 3600_000, now);
      const ids = [...recent.keys()].sort();
      if (!ids.length) throw new Error('NOAA no publicó lluvia en las últimas horas');
      await this.load(ids[ids.length - 1], recent.get(ids[ids.length - 1])!);
      this.prune(now);
      this.filling ??= this.fill(now).catch(() => undefined).finally(() => (this.filling = null));
      this.status.ok = true;
      this.status.error = null;
      this.status.items = this.packed.size;
      this.status.lastSuccess = new Date().toISOString();
    } catch (e) {
      this.status.ok = false;
      this.status.error = errorText(e);
    }
  }

  /** Completa la historia, de lo más nuevo a lo más viejo y de a un archivo. */
  private async fill(now: number) {
    const missing = [];
    for (let t = Math.floor(now / STEP) * STEP; t > now - this.keep; t -= STEP) if (!this.packed.has(new Date(t).toISOString().replace(/\D/g, '').slice(0, 12))) missing.push(t);
    if (!missing.length) return;
    const keys = await this.list(Math.min(...missing), now);
    for (const id of [...keys.keys()].sort().reverse()) {
      if (this.packed.has(id) || now - idTime(id) > this.keep || (this.failed.get(id) ?? 0) >= 2) continue;
      await this.load(id, keys.get(id)!).catch(() => this.failed.set(id, (this.failed.get(id) ?? 0) + 1));
    }
  }

  private async load(id: string, key: string) {
    if (this.packed.has(id)) return;
    const g = await this.read(`${RR_BUCKET}/${key}`, idTime(id));
    if (g.length !== RR_GRID.W * RR_GRID.H) throw new Error('grilla de lluvia inesperada');
    const z = (await deflateP(g, { level: 6 })) as Buffer;
    this.packed.set(id, z);
    this.status.items = this.packed.size;
    if (this.dir) {
      const f = join(this.dir, `${id}.bin`);
      await writeFile(`${f}.tmp`, z).then(() => rename(`${f}.tmp`, f)).catch(() => undefined);
    }
  }

  private prune(now: number) {
    for (const id of [...this.packed.keys()])
      if (now - idTime(id) > this.keep + STEP) {
        this.packed.delete(id);
        this.open.delete(id);
        if (this.dir) void unlink(join(this.dir, `${id}.bin`)).catch(() => undefined);
      }
    for (const id of this.failed.keys()) if (now - idTime(id) > this.keep) this.failed.delete(id);
  }

  private grid(id: string): Uint8Array | null {
    const hit = this.open.get(id);
    if (hit) {
      this.open.delete(id);
      this.open.set(id, hit);
      return hit;
    }
    const z = this.packed.get(id);
    if (!z) return null;
    const g = new Uint8Array(inflateSync(z));
    this.open.set(id, g);
    // ~2,8 MB cada una: las que se miran al animar.
    if (this.open.size > 6) this.open.delete(this.open.keys().next().value!);
    return g;
  }

  private ids = (): string[] => [...this.packed.keys()].sort();
  newest = (): string | null => this.ids().at(-1) ?? null;

  /** La imagen de una hora: la última hasta 5 min después, y no más de 25 min más vieja. */
  at(t: number): string | null {
    let best: string | null = null;
    for (const id of this.ids()) if (idTime(id) <= t + 5 * 60_000) best = id;
    return best && t - idTime(best) <= 25 * 60_000 ? best : null;
  }

  /**
   * Suma de 1, 3 y 24 h hasta la imagen más nueva: cada imagen vale por 10 min. Se hace en una sola pasada, de a una
   * imagen y dejando respirar al servidor. Una celda a la que le faltan muchas imágenes queda sin dato.
   */
  private accumulate(): Promise<Acc | null> {
    const id = this.newest();
    if (!id) return Promise.resolve(null);
    if (this.acc?.id === id && (this.acc.n === this.packed.size || Date.now() - this.acc.at < (this.filling ? 20_000 : 120_000))) return Promise.resolve(this.acc);
    if (!this.acc && Date.now() - this.accTry < 20_000) return Promise.resolve(null);
    return (this.accJob ??= this.sum(id).finally(() => {
      this.accJob = null;
      this.accTry = Date.now();
    }));
  }

  private async sum(newest: string): Promise<Acc | null> {
    const n = this.packed.size, end = idTime(newest), N = RR_GRID.W * RR_GRID.H;
    const mm = new Float32Array(N), ok = new Uint8Array(N);
    const per = MM.map((v) => v * (RR_STEP_MIN / 60));
    const list = this.ids().reverse();
    const grids: Acc['grids'] = {};
    const sumas: { h: number; mm: Float32Array; ok: Uint8Array; used: number }[] = [];
    let used = 0, k = 0;
    for (const h of [1, 3, 24]) {
      for (; k < list.length && end - idTime(list[k]) < h * 3600_000; k++) {
        const z = this.packed.get(list[k]);
        if (!z) continue;
        const g = this.open.get(list[k]) ?? inflateSync(z);
        for (let i = 0; i < N; i++) {
          const c = g[i];
          if (!c) continue;
          ok[i]++;
          if (c > 1) mm[i] += per[c];
        }
        used++;
        await pausa();
      }
      sumas.push({ h, mm: h === 24 ? mm : mm.slice(), ok: h === 24 ? ok : ok.slice(), used });
      await pausa();
    }
    // Sin casi todo el día no se puede comparar con las estaciones; si ya había un ajuste de hace poco, sirve.
    const G = RR_GRID;
    const cerca = (lon: number, lat: number) => {
      const k = this.cell(lon, lat), i = k % G.W, j = Math.floor(k / G.W);
      if (k < 0 || i < 2 || j < 2 || i >= G.W - 2 || j >= G.H - 2 || ok[k] < used * 0.8) return null;
      let s = 0;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) s += mm[k + y * G.W + x];
      return s / 25;
    };
    const a = used >= 24 * 6 * 0.8 ? ajustar(this.pluvios(), cerca) : null;
    const prev = this.acc && end - idTime(this.acc.id) <= 6 * 3600_000 ? this.acc : null;
    const factor = a ? campo(a) : prev?.campo;
    if (!factor) return null;
    const fila = new Float32Array(G.W);
    for (const s of sumas) grids[s.h] = { g: new Uint8Array(N), coverage: Math.min(1, s.used / (s.h * 6)) };
    for (let j = 0; j < G.H; j++) {
      factor.fila(j, fila);
      for (const s of sumas) {
        const g = grids[s.h].g, min = s.used * 0.8;
        for (let i = 0, k = j * G.W; i < G.W; i++, k++) g[k] = s.ok[k] >= min && s.ok[k] ? rrCode(s.mm[k] * fila[i]) : 0;
      }
      if (j % 200 === 199) await pausa();
    }
    for (const t of [...this.tiles.keys()]) if (t.startsWith('acum')) this.drop(t);
    if (this.acc && this.acc.id !== newest) this.accPrev = this.acc;
    return (this.acc = { id: newest, n, pluvios: a?.n ?? prev!.pluvios, campo: factor, at: Date.now(), grids });
  }

  async frames(p: RainProductId, min = 120): Promise<RainFramesResponse> {
    const base = { generatedAt: new Date().toISOString(), product: p, status: this.status };
    const h = accHours(p);
    if (h) {
      const a = await this.accumulate();
      const g = a?.grids[h];
      return { ...base, frames: a && g && g.coverage >= MIN_COVERAGE ? [{ id: a.id, time: new Date(idTime(a.id)).toISOString(), coverage: Math.round(g.coverage * 100) / 100, pluvios: a.pluvios, v: a.n }] : [] };
    }
    const ids = this.ids();
    const frames: RainFrame[] = ralear(ids, idTime, min).map((id) => ({ id, time: new Date(idTime(id)).toISOString(), v: 1 }));
    return { ...base, frames };
  }

  private cell(lon: number, lat: number): number {
    const g = RR_GRID, i = Math.floor((lon - g.w) / g.step), j = Math.floor((g.n - lat) / g.step);
    return i < 0 || j < 0 || i >= g.W || j >= g.H ? -1 : j * g.W + i;
  }

  /** mm/h estimados en un punto (0: no llueve; null: sin dato). */
  value(id: string | null, lon: number, lat: number): number | null {
    const g = id ? this.grid(id) : null, k = this.cell(lon, lat);
    if (!g || k < 0 || !g[k]) return null;
    return Math.round(rrValue(g[k]) * 10) / 10;
  }

  /** Lo que se estima que sumó en 1, 3 y 24 h (null: faltan imágenes o todavía no se calculó). */
  sums(lon: number, lat: number): Record<'1' | '3' | '24', number | null> {
    const k = this.cell(lon, lat);
    void this.accumulate();
    const v = (h: number) => {
      const g = this.acc?.grids[h];
      return g && k >= 0 && g.coverage >= MIN_COVERAGE && g.g[k] ? Math.round(rrValue(g.g[k]) * 10) / 10 : null;
    };
    return { '1': v(1), '3': v(3), '24': v(24) };
  }

  /** Cuánto de lo que dice el satélite midieron las estaciones de la zona (0,1: la décima parte). null: no se sabe. */
  factor(lon: number, lat: number, now = Date.now()): number | null {
    void this.accumulate();
    return this.acc && now - idTime(this.acc.id) <= 6 * 3600_000 ? Math.round(this.acc.campo.en(lon, lat) * 1000) / 1000 : null;
  }

  /** La lluvia más fuerte (imagen más nueva, si es de hace 40 min o menos) a `km` o menos de un punto. */
  strongest(lon: number, lat: number, km: number, now = Date.now(), inside?: (lon: number, lat: number) => boolean): { mmh: number; lon: number; lat: number; km: number } | null {
    const id = this.newest();
    if (!id || now - idTime(id) > 40 * 60_000) return null;
    const g = this.grid(id)!, G = RR_GRID, cos = Math.cos((lat * Math.PI) / 180);
    const ci = Math.floor((lon - G.w) / G.step), cj = Math.floor((G.n - lat) / G.step);
    const dj = Math.ceil(km / (111.2 * G.step)), di = Math.ceil(km / (111.2 * cos * G.step));
    let best: { mmh: number; lon: number; lat: number; km: number } | null = null, bc = 1;
    for (let j = Math.max(0, cj - dj); j <= Math.min(G.H - 1, cj + dj); j++)
      for (let i = Math.max(0, ci - di); i <= Math.min(G.W - 1, ci + di); i++) {
        const c = g[j * G.W + i];
        if (c <= bc) continue;
        const x = G.w + (i + 0.5) * G.step, y = G.n - (j + 0.5) * G.step, d = Math.hypot((x - lon) * cos, y - lat) * 111.2;
        if (d > km || (inside && !inside(x, y))) continue;
        bc = c;
        best = { mmh: rrValue(c), lon: x, lat: y, km: d };
      }
    return best;
  }

  /**
   * La lluvia de un núcleo: hasta 30 km, en la imagen de esa hora. La más fuerte, y el promedio y el ancho (de un círculo de la misma
   * superficie) de la zona con 10 mm/h o más. Llevada a lo que midieron las estaciones de la zona, sin agrandarla.
   */
  nucleo(lon: number, lat: number, t: number, km = 30): LluviaNucleo | null {
    const id = this.at(t), g = id ? this.grid(id) : null;
    if (!g) return null;
    const G = RR_GRID, ky = 111.2 * G.step, kx = ky * Math.cos((lat * Math.PI) / 180), f = Math.min(1, this.factor(lon, lat, t) ?? 1);
    const ci = Math.floor((lon - G.w) / G.step), cj = Math.floor((G.n - lat) / G.step);
    const h1 = this.acc && Math.abs(idTime(this.acc.id) - t) <= 30 * 60_000 ? this.acc.grids[1] : null, suma = h1 && h1.coverage >= MIN_COVERAGE ? h1.g : null;
    let max = 0, s = 0, n = 0, hay = 0, h = 0;
    for (let j = Math.max(0, cj - Math.ceil(km / ky)); j <= Math.min(G.H - 1, cj + km / ky); j++)
      for (let i = Math.max(0, ci - Math.ceil(km / kx)); i <= Math.min(G.W - 1, ci + km / kx); i++) {
        if (Math.hypot((i - ci) * kx, (j - cj) * ky) > km) continue;
        const k = j * G.W + i;
        if (suma?.[k]) h = Math.max(h, rrValue(suma[k]));
        if (!g[k]) continue;
        hay++;
        const v = rrValue(g[k]) * f;
        if (v > max) max = v;
        if (v >= 10) (s += v), n++;
      }
    return hay ? { mmh: max, media: n ? s / n : 0, ancho: 2 * Math.sqrt((n * kx * ky) / Math.PI), h1: suma ? h : null } : null;
  }

  /**
   * Tesela de códigos (gris = código). Alejado, cada píxel se queda con el valor más alto de las celdas que cubre: un
   * chaparrón fuerte no desaparece al alejarse. 204: fuera de la región o sin lluvia. 404: no hay esa imagen.
   */
  tile(p: RainProductId, id: string, z: number, x: number, y: number): { status: number; body: Buffer | null } {
    const key = `${p}/${id}/${z}/${x}/${y}`;
    const hit = this.tiles.get(key);
    if (hit) return hit.length ? { status: 200, body: hit } : { status: 204, body: null };
    const h = accHours(p);
    const src = h ? ([this.acc, this.accPrev].find((a) => a?.id === id)?.grids[h].g ?? null) : this.grid(id);
    if (!src) return { status: 404, body: null };
    const S = 256, n = 2 ** z, G = RR_GRID;
    const colAt = (px: number) => (((x + px / S) / n) * 360 - 180 - G.w) / G.step;
    const rowAt = (py: number) => (G.n - (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / S)) / n))) * 180) / Math.PI) / G.step;
    const out = new Uint8Array(S * S);
    let any = false;
    const span = (a: number, b: number, max: number): [number, number] => {
      // Con detalle de sobra (menos de una celda por píxel), la celda del centro.
      if (b - a <= 1) return [Math.floor((a + b) / 2), Math.floor((a + b) / 2)];
      return [Math.max(0, Math.floor(a)), Math.min(max - 1, Math.ceil(b) - 1)];
    };
    const cols = Array.from({ length: S }, (_, px) => span(colAt(px), colAt(px + 1), G.W));
    for (let py = 0; py < S; py++) {
      const [j0, j1] = span(rowAt(py), rowAt(py + 1), G.H);
      if (j1 < 0 || j0 >= G.H) continue;
      for (let px = 0; px < S; px++) {
        const [i0, i1] = cols[px];
        if (i1 < 0 || i0 >= G.W) continue;
        let m = 0;
        for (let j = Math.max(0, j0); j <= j1; j++) for (let i = Math.max(0, i0); i <= i1; i++) if (src[j * G.W + i] > m) m = src[j * G.W + i];
        out[py * S + px] = m;
        if (m > 1) any = true;
      }
    }
    const png = any ? encodePngIndexed(S, S, out, GRAY) : Buffer.alloc(0);
    this.tiles.set(key, png);
    this.tileBytes += png.length + 100;
    while (this.tileBytes > MAX_TILE_BYTES) this.drop(this.tiles.keys().next().value!);
    return any ? { status: 200, body: png } : { status: 204, body: null };
  }

  private drop(key: string) {
    const b = this.tiles.get(key);
    if (!b) return;
    this.tileBytes -= b.length + 100;
    this.tiles.delete(key);
  }
}
