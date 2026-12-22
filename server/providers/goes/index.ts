/**
 * Imágenes de GOES-19: datos abiertos de NOAA en el bucket público de AWS `noaa-goes19` (producto ABI-L2-CMIPF,
 * disco completo cada 10 min).
 *  - Canal 13 (infrarrojo, ~24 MB): temperatura del tope de las nubes, de día y de noche. Base para estimar lluvia.
 *  - Canal 1 (visible azul, ~74 MB): cómo se ven las nubes de día. Solo de día y solo la última hora.
 *  - Canal 9 (vapor de agua de niveles medios, 6,9 µm, ~17 MB): humedad en altura. Solo la última hora y solo
 *    mientras alguien lo mira.
 * Se bajan a pedido (nadie mirando = ningún pedido), de a uno, y de cada uno se guarda solo la grilla de Argentina.
 * Al navegador le llegan teselas PNG ya pintadas y el valor de un punto.
 */
import { SAT_GRID, VIS_GRID, irColor, irEnhanced, satTemp, visBright, wvColor, type GridSpec, type SatFrame, type SatFramesResponse } from '../../../shared/satelite.ts';
import { cosZenith } from '../../../shared/sol.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { encodePngIndexed } from '../../png.ts';
import { errorText, fileTimes, httpGlm, listKeys, type GlmUpstream } from '../glm/index.ts';
import { fork, type ChildProcess } from 'node:child_process';
import { setPriority } from 'node:os';

export const ABI_BUCKET = 'https://noaa-goes19.s3.amazonaws.com';
const PRODUCT = 'ABI-L2-CMIPF';
/** Imágenes infrarrojas que se guardan: 2 h (una cada 10 min). */
const KEEP = 13;
/** Visibles: la última hora (pesan 3 veces más y solo sirven de día). */
const KEEP_VIS = 7;
/** Vapor de agua: la última hora, y solo si alguien lo pidió en los últimos 15 min. */
const KEEP_WV = 7;
const WV_WANT_MS = 15 * 60_000;
/** Más seguido no hay nada nuevo (una imagen cada 10 min, publicada ~10 min después de empezar). */
const MIN_REFRESH_MS = 60_000;
const MAX_TILE_BYTES = 10 * 1024 * 1024;

/** Baja y lee un archivo del ABI (url, hora de la imagen) → grilla en bytes. */
export type AbiReader = (url: string, t: number) => Promise<Uint8Array>;

/**
 * Lectores que corren en un proceso aparte con prioridad baja (ver abi-proc.ts): el resto no se traba y la memoria
 * se libera cuando el proceso termina (se cierra solo a los 60 s sin trabajo y se vuelve a abrir al necesitarlo).
 */
type AbiReaders = { ir: AbiReader; vis: AbiReader; wv: AbiReader; dsi: AbiReader; rr: AbiReader };
let sharedReaders: AbiReaders | null = null;
/** Un solo proceso lector para todo (nubes, vapor, estabilidad): se pide de a un archivo. */
export function abiProcess(): AbiReaders {
  return (sharedReaders ??= startAbiProcess());
}
function startAbiProcess(): AbiReaders {
  type Job = { id: number; band: 'C01' | 'C09' | 'C13' | 'DSI' | 'RR'; url: string; t: number; ok: (d: Uint8Array) => void; fail: (e: Error) => void };
  let child: ChildProcess | null = null;
  let seq = 0;
  /** Se manda un archivo por vez: el lector puede cerrarse después de cualquiera (ver abi-proc.ts) sin perder otros. */
  const queue: Job[] = [];
  let busy: Job | null = null;
  /** El proceso que está leyendo `busy`. */
  let busyChild: ChildProcess | null = null;
  const start = () => {
    const c = fork(new URL('./abi-proc.ts', import.meta.url), [], {
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      // gc a mano después de cada archivo; montón chico: este proceso solo guarda lo de un archivo a la vez.
      execArgv: [...process.execArgv, '--expose-gc', '--max-old-space-size=96'],
    });
    try {
      setPriority(c.pid!, 19);
    } catch {
      /* sin permiso: igual anda */
    }
    c.on('message', (m: { id: number; data?: Uint8Array; error?: string; closing?: boolean }) => {
      if (busyChild !== c || busy?.id !== m.id) return;
      const w = busy;
      busy = busyChild = null;
      // Avisó que se cierra: el próximo archivo va a un proceso nuevo.
      if (m.closing && child === c) child = null;
      if (m.data) w.ok(m.data instanceof Uint8Array ? m.data : new Uint8Array(m.data));
      else w.fail(new Error(m.error ?? 'error al leer la imagen'));
      pump();
    });
    c.on('exit', () => {
      if (child === c) child = null;
      // Solo si se cerró el que estaba leyendo (no el anterior, que ya avisó y terminó lo suyo).
      if (busy && busyChild === c) {
        const b = busy;
        busy = busyChild = null;
        b.fail(new Error('se cerró el lector de imágenes'));
      }
      pump();
    });
    return c;
  };
  const pump = () => {
    if (busy || !queue.length) return;
    busy = queue.shift()!;
    child ??= start();
    busyChild = child;
    const { id, band, url, t } = busy;
    child.send({ id, band, url, t });
  };
  const run = (band: Job['band']): AbiReader => (url, t) =>
    new Promise((ok, fail) => {
      queue.push({ id: ++seq, band, url, t, ok, fail });
      pump();
    });
  return { ir: run('C13'), vis: run('C01'), wv: run('C09'), dsi: run('DSI'), rr: run('RR') };
}

export type SatTheme = 'claro' | 'oscuro';
export type SatLayerKind = 'nubes' | 'topes' | 'vapor';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Carpeta de una hora de un canal: ABI-L2-CMIPF/2026/351/23/OR_ABI-L2-CMIPF-M6C13 */
export function cmiPrefix(ms: number, band: 'C01' | 'C09' | 'C13'): string {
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

/** Paleta de 256: índice = opacidad (0–15) × 16 + tono (0–15). El 0 es transparente. */
const palettes = new Map<SatTheme, Uint8Array>();
function cloudPalette(theme: SatTheme): Uint8Array {
  let p = palettes.get(theme);
  if (p) return p;
  const rgb = cloudRgb(theme);
  p = new Uint8Array(256 * 4);
  for (let ai = 0; ai < 16; ai++)
    for (let ki = 0; ki < 16; ki++) {
      const [r, g, b] = rgb(ki / 15), o = (ai * 16 + ki) * 4;
      p[o] = Math.round(r);
      p[o + 1] = Math.round(g);
      p[o + 2] = Math.round(b);
      p[o + 3] = Math.round((ai / 15) * 235);
    }
  palettes.set(theme, p);
  return p;
}

/** Opacidad de una nube visible según su brillo (0–1, raíz de la reflectancia): el suelo (~0,3) transparente. */
const visAlpha = (b: number) => Math.max(0, Math.min(1, (b - 0.36) / 0.42));
/**
 * Opacidad y tono de una nube infrarroja por código de temperatura (cada 1/4 de código, ~0,2 K), con la paleta de
 * shared/satelite.ts: tabla hecha una vez, en vez de recalcular la paleta en cada píxel.
 */
const IR_A = new Float32Array(256 * 4 + 1), IR_K = new Float32Array(256 * 4 + 1);
for (let q = 4; q <= 255 * 4; q++) {
  const c = satTemp(q / 4) - 273.15;
  IR_A[q] = irColor(c)[3] / 255;
  IR_K[q] = Math.max(0, Math.min(1, (10 - c) / 80));
}

interface Frame {
  time: number;
  ir: Uint8Array;
  vis?: Uint8Array;
  /** Canal 9 (vapor de agua), códigos de satCode en SAT_GRID. */
  wv?: Uint8Array;
}

export class GoesSat {
  private up: GlmUpstream;
  private readIr: AbiReader;
  private readVis: AbiReader;
  private readWv: AbiReader;
  private wvKeys = new Map<string, string>();
  private wantWv = 0;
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

  constructor(up: GlmUpstream = httpGlm(), readers: { ir: AbiReader; vis: AbiReader; wv?: AbiReader } = abiProcess()) {
    this.up = up;
    this.readIr = readers.ir;
    this.readVis = readers.vis;
    this.readWv = readers.wv ?? (() => Promise.reject(new Error('sin lector de vapor de agua')));
  }

  /** Alguien mira el vapor de agua: se baja en los próximos refrescos (y la imagen más nueva ya mismo). */
  wantVapor(now = Date.now()): Promise<void> {
    const first = now - this.wantWv > WV_WANT_MS;
    this.wantWv = now;
    if (!first) return Promise.resolve();
    this.lastRefresh = 0;
    return this.refresh(now);
  }

  /**
   * Busca imágenes nuevas (como mucho cada 60 s). Espera solo la infrarroja más nueva; el visible y las anteriores
   * se bajan después, de a una, sin hacer esperar.
   */
  refresh(now = Date.now()): Promise<void> {
    if (this.inflight) return this.inflight;
    if (now - this.lastRefresh < MIN_REFRESH_MS) return Promise.resolve();
    this.lastRefresh = now;
    this.inflight = this.doRefresh(now).finally(() => (this.inflight = null));
    return this.inflight;
  }

  private async list(now: number, band: 'C01' | 'C09' | 'C13', n: number): Promise<string[]> {
    // Una carpeta por hora, sin saltear ninguna: la actual y las 3 anteriores (13 imágenes = 2 h, más el atraso).
    const prefixes = [...new Set([0, 1, 2, 3].map((h) => cmiPrefix(now - h * 3600_000, band)))];
    const lists = await Promise.all(prefixes.map((p) => this.up.text(`${ABI_BUCKET}/?list-type=2&prefix=${p}`)));
    return [...new Set(lists.flatMap(listKeys))]
      .filter((k) => fileTimes(k))
      .sort((a, b) => fileTimes(b)!.start - fileTimes(a)!.start)
      .slice(0, n);
  }

  private async doRefresh(now: number) {
    this.status.lastAttempt = new Date(now).toISOString();
    try {
      const vapor = now - this.wantWv <= WV_WANT_MS;
      const [irKeys, visKeys, wvKeys] = await Promise.all([
        this.list(now, 'C13', KEEP),
        this.list(now, 'C01', KEEP_VIS).catch(() => [] as string[]),
        vapor ? this.list(now, 'C09', KEEP_WV).catch(() => [] as string[]) : Promise.resolve([] as string[]),
      ]);
      if (!irKeys.length) throw new Error('El satélite no publicó imágenes en las últimas horas');
      const want = new Set(irKeys.map(frameId));
      for (const id of [...this.data.keys()]) if (!want.has(id)) this.data.delete(id);
      this.visKeys = new Map(visKeys.map((k) => [frameId(k), k]));
      if (vapor) this.wvKeys = new Map(wvKeys.map((k) => [frameId(k), k]));
      const todo = irKeys.filter((k) => !this.data.has(frameId(k)));
      if (todo.length) await this.loadIr(todo[0]);
      // El vapor de agua más nuevo (17 MB, se lee rápido) sí se espera si alguien lo está mirando.
      if (vapor) await this.loadWv(frameId(irKeys[0])).catch(() => undefined);
      // El visible (74 MB) no se espera: primero se muestra con el infrarrojo y la foto llega después.
      const newest = frameId(irKeys[0]);
      if (!this.backfill)
        this.backfill = (async () => {
          await this.loadVis(newest).catch(() => undefined);
          for (const k of todo.slice(1)) await this.loadIr(k).catch(() => undefined);
          for (const id of this.visKeys.keys()) await this.loadVis(id).catch(() => undefined);
          if (Date.now() - this.wantWv <= WV_WANT_MS) for (const id of this.wvKeys.keys()) await this.loadWv(id).catch(() => undefined);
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

  private async loadWv(id: string) {
    const f = this.data.get(id), key = this.wvKeys.get(id);
    if (!f || f.wv || !key) return;
    f.wv = await this.readWv(`${ABI_BUCKET}/${key}`, f.time);
  }

  /**
   * Cambio del tope en un punto: promedio del infrarrojo en un cuadrado de ~`km` de lado en esta imagen menos el de
   * la anterior (10 min antes), como el método «de caja» de UW-CIMSS (Sieglaff y otros). Negativo = se enfría
   * (la nube crece). null si falta alguna imagen o no hay nube fría (más cálido que 0 °C) en el cuadrado.
   */
  topTrend(id: string, lon: number, lat: number, km = 10): { dC: number; minutes: number; nowC: number } | null {
    const cur = this.data.get(id);
    if (!cur) return null;
    let prev: Frame | null = null;
    for (const f of this.data.values()) if (f.time < cur.time && f.time >= cur.time - 11 * 60_000 && (!prev || f.time > prev.time)) prev = f;
    if (!prev) return null;
    const g = SAT_GRID;
    const half = km / 2;
    const dj = Math.max(1, Math.round(half / (111.32 * g.step))), di = Math.max(1, Math.round(half / (111.32 * Math.cos((lat * Math.PI) / 180) * g.step)));
    const ci = Math.floor((lon - g.w) / g.step), cj = Math.floor((g.n - lat) / g.step);
    const mean = (a: Uint8Array) => {
      let s = 0, n = 0;
      for (let j = cj - dj; j <= cj + dj; j++)
        for (let i = ci - di; i <= ci + di; i++) {
          if (i < 0 || j < 0 || i >= g.W || j >= g.H) continue;
          const c = a[j * g.W + i];
          if (!c) return NaN;
          s += satTemp(c);
          n++;
        }
      return n ? s / n - 273.15 : NaN;
    };
    const a = mean(cur.ir), b = mean(prev.ir);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a > 0) return null;
    return { dC: Math.round((a - b) * 10) / 10, minutes: Math.round((cur.time - prev.time) / 60_000), nowC: Math.round(a * 10) / 10 };
  }

  /** Vapor de agua (°C, canal 9) en un punto, o null. */
  vaporValue(id: string, lon: number, lat: number): number | null {
    const g = this.data.get(id)?.wv;
    if (!g) return null;
    const v = sample(g, SAT_GRID, lon, lat);
    return v ? Math.round((satTemp(v) - 273.15) * 10) / 10 : null;
  }

  frames(): SatFramesResponse {
    const frames: SatFrame[] = [...this.data.entries()]
      .sort((a, b) => a[1].time - b[1].time)
      .map(([id, f]) => ({ id, time: new Date(f.time).toISOString(), vis: !!f.vis, wv: !!f.wv }));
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
    if (kind === 'topes') return this.store(key, enhancedTile(f.ir, z, x, y, 'ir'));
    if (kind === 'vapor') return f.wv ? this.store(key, enhancedTile(f.wv, z, x, y, 'wv')) : { status: 404, body: null };
    // 16 tonos × 16 opacidades en una paleta: la tesela pesa varias veces menos y a la vista es lo mismo.
    const pal = cloudPalette(theme);
    const out = new Uint8Array(S * S);
    // El sol cambia despacio: se calcula cada 16 px y se interpola (en vez de en cada píxel).
    const G = 16, gn = S / G + 1;
    const sun = new Float32Array(gn * gn);
    if (f.vis)
      for (let gy = 0; gy < gn; gy++)
        for (let gx = 0; gx < gn; gx++) sun[gy * gn + gx] = cosZenith(latOf(gy * G), lon0 + ((gx * G) / S) * (lon1 - lon0), f.time);
    for (let py = 0; py < S; py++) {
      const lat = latOf(py + 0.5);
      if (lat > R.n || lat < R.s) continue;
      const gy = Math.min(gn - 2, Math.floor(py / G)), fy = (py + 0.5) / G - gy;
      for (let px = 0; px < S; px++) {
        const lon = lon0 + ((px + 0.5) / S) * (lon1 - lon0);
        if (lon < R.w || lon > R.e) continue;
        // Peso del visible: 1 con el sol a más de ~10° sobre el horizonte, 0 de noche.
        let day = 0;
        if (f.vis) {
          const gx = Math.min(gn - 2, Math.floor(px / G)), fx = (px + 0.5) / G - gx, k0 = gy * gn + gx;
          const cz = (sun[k0] * (1 - fx) + sun[k0 + 1] * fx) * (1 - fy) + (sun[k0 + gn] * (1 - fx) + sun[k0 + gn + 1] * fx) * fy;
          day = Math.max(0, Math.min(1, (cz - 0.05) / 0.12));
        }
        let a = 0, k = 0;
        if (day > 0) {
          const b = visBright(bilinear(f.vis!, VIS_GRID, lon, lat));
          if (Number.isFinite(b)) {
            a += day * visAlpha(b);
            k += day * b;
          }
        }
        if (day < 1) {
          const code = bilinear(f.ir, SAT_GRID, lon, lat);
          if (code > 0) {
            const q = Math.round(code * 4);
            a += (1 - day) * IR_A[q];
            k += (1 - day) * IR_K[q];
          }
        }
        const ai = Math.round(Math.min(1, a) * 15);
        if (!ai) continue;
        out[py * S + px] = ai * 16 + Math.round(Math.min(1, k) * 15);
      }
    }
    return this.store(key, encodePngIndexed(S, S, out, pal));
  }

  private store(key: string, body: Buffer): { status: number; body: Buffer } {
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

/**
 * Paletas indexadas: temperatura del tope (infrarrojo) y vapor de agua. Los colores se redondean (cada ~2 °C y 16
 * niveles de gris), así la tesela comprime bien y a la vista es lo mismo. `idx[código]` es el índice de la paleta.
 */
const enhCache = new Map<'ir' | 'wv', { pal: Uint8Array; idx: Uint8Array }>();
function enhanced(which: 'ir' | 'wv'): { pal: Uint8Array; idx: Uint8Array } {
  const hit = enhCache.get(which);
  if (hit) return hit;
  const color = which === 'ir' ? irEnhanced : wvColor;
  const colors: number[][] = [[0, 0, 0, 0]];
  const seen = new Map<string, number>([['0,0,0,0', 0]]);
  const idx = new Uint8Array(256);
  for (let code = 1; code < 256; code++) {
    // Cada 2 °C (los códigos van de a 0,7 K): pocas entradas en la paleta.
    const c = Math.round((satTemp(code) - 273.15) / 2) * 2;
    const rgba = color(c).map((v) => Math.round(v / 17) * 17);
    const k = rgba.join(',');
    let i = seen.get(k);
    if (i === undefined) seen.set(k, (i = colors.push(rgba) - 1));
    idx[code] = i;
  }
  const pal = new Uint8Array(colors.length * 4);
  colors.forEach((c, i) => pal.set(c, i * 4));
  const r = { pal, idx };
  enhCache.set(which, r);
  return r;
}

/** Tesela de temperatura del tope (infrarrojo) o de vapor de agua: siempre igual, de día y de noche. */
function enhancedTile(ir: Uint8Array, z: number, x: number, y: number, which: 'ir' | 'wv'): Buffer {
  const S = 256, n = 2 ** z, R = SAT_GRID;
  const { pal, idx } = enhanced(which);
  const lon0 = (x / n) * 360 - 180, lon1 = ((x + 1) / n) * 360 - 180;
  const out = new Uint8Array(S * S);
  for (let py = 0; py < S; py++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (py + 0.5) / S)) / n))) * 180) / Math.PI;
    if (lat > R.n || lat < R.s) continue;
    for (let px = 0; px < S; px++) {
      const lon = lon0 + ((px + 0.5) / S) * (lon1 - lon0);
      if (lon < R.w || lon > R.e) continue;
      out[py * S + px] = idx[Math.round(bilinear(ir, SAT_GRID, lon, lat))];
    }
  }
  return encodePngIndexed(S, S, out, pal);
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
