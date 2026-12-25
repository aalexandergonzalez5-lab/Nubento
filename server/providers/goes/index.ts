/**
 * Imágenes de GOES-19: datos abiertos de NOAA en el bucket público de AWS `noaa-goes19` (producto ABI-L2-CMIPF,
 * disco completo cada 10 min).
 *  - Canal 13 (infrarrojo, ~24 MB): temperatura del tope de las nubes, de día y de noche. Base para estimar lluvia.
 *  - Canal 1 (visible azul, ~74 MB): cómo se ven las nubes de día. Solo de día y solo la última hora.
 *  - Canal 9 (vapor de agua de niveles medios, 6,9 µm, ~17 MB): humedad en altura. Solo la última hora y solo
 *    mientras alguien lo mira.
 * Se bajan a pedido (nadie mirando = ningún pedido), de a uno, y de cada uno se guarda solo la grilla de Argentina.
 * Al navegador le llegan teselas PNG grises con el valor (él les pone el color de la paleta elegida) y el valor de un punto.
 */
import { DIA_MIN, enBarra, sirve } from '../../../shared/historia.ts';
import type { HistoriaSat } from './historia.ts';
import { SAT_BORDE, SAT_GRID, VIS_GRID, satTemp, visBright, type GridSpec, type SatFrame, type SatFramesResponse } from '../../../shared/satelite.ts';
import { BARRIDO_MS, derechoCon } from '../../../shared/paralaje.ts';
import { cosZenith } from '../../../shared/sol.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { encodePngGray } from '../../png.ts';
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
type AbiReaders = { ir: AbiReader; vis: AbiReader; wv: AbiReader; dsi: AbiReader; dmw: AbiReader; alto: AbiReader; espesor: AbiReader; fuegos: AbiReader };
let sharedReaders: AbiReaders | null = null;
/** Un solo proceso lector para todo (nubes, vapor, estabilidad): se pide de a un archivo. */
export function abiProcess(): AbiReaders {
  return (sharedReaders ??= startAbiProcess());
}
function startAbiProcess(): AbiReaders {
  type Job = { id: number; band: 'C01' | 'C09' | 'C13' | 'DSI' | 'DMW' | 'ACHA' | 'COD' | 'FDC'; url: string; t: number; ok: (d: Uint8Array) => void; fail: (e: Error) => void };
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
  return { ir: run('C13'), vis: run('C01'), wv: run('C09'), dsi: run('DSI'), dmw: run('DMW'), alto: run('ACHA'), espesor: run('COD'), fuegos: run('FDC') };
}

/** ir: temperatura del tope · wv: vapor de agua · foto: temperatura, brillo visible y cuánto es de día. */
export type SatLayerKind = 'ir' | 'wv' | 'foto';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Carpeta de una hora de un canal: ABI-L2-CMIPF/2026/351/23/OR_ABI-L2-CMIPF-M6C13 */
export function cmiPrefix(ms: number, band: 'C01' | 'C09' | 'C13'): string {
  const d = new Date(ms);
  const doy = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
  return `${PRODUCT}/${d.getUTCFullYear()}/${pad(doy, 3)}/${pad(d.getUTCHours())}/OR_${PRODUCT}-M6${band}`;
}

/** "…_s20263512300213_…" → "20263512300" (año, día, hora, minuto). */
export const frameId = (key: string) => /_s(\d{11})/.exec(key)?.[1] ?? '';

/** A qué hora se vio esta zona (el nombre del archivo dice cuándo empezó el disco completo). */
export const horaDe = (key: string): number => fileTimes(key)!.start + BARRIDO_MS;

/** Entre dos imágenes de la historia: sin apuro y sin ahogar al lector. */
const PAUSA_MS = 1500;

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
  /** Las 24 h en disco (solo en el servidor que anda siempre). */
  hist: HistoriaSat | null = null;
  private llenando: Promise<void> | null = null;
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
    const id = frameId(key), time = horaDe(key);
    await this.hist?.lista;
    const ir = this.hist?.ir(id) ?? (await this.readIr(`${ABI_BUCKET}/${key}`, time));
    this.data.set(id, { time, ir });
    await this.hist?.guardar(id, time, ir).catch(() => undefined);
  }

  /** Baja lo que falte de las últimas 24 h, de lo más nuevo a lo más viejo. Se llama seguido: si no falta nada, no pide nada. */
  completarDia(now = Date.now()): Promise<void> {
    return (this.llenando ??= this.llenar(now).catch(() => undefined).finally(() => (this.llenando = null)));
  }
  private fallas = new Map<string, number>();
  private async llenar(now: number) {
    const h = this.hist;
    if (!h) return;
    await h.lista;
    await h.podar(now);
    const hay = new Set(h.imagenes().map(([, t]) => Math.floor(t / 600_000)));
    const faltan = new Set<number>();
    for (let t = Math.floor(now / 600_000) - 3; t > now / 600_000 - DIA_MIN / 10; t--) if (!hay.has(t) && sirve(t * 600_000, now) && (this.fallas.get(String(t)) ?? 0) < 3) faltan.add(t);
    const horas = [...new Set([...faltan].map((t) => Math.floor(t / 6)))].sort((a, b) => b - a);
    for (const hr of horas) {
      const keys = listKeys(await this.up.text(`${ABI_BUCKET}/?list-type=2&prefix=${cmiPrefix(hr * 3600_000, 'C13')}`)).filter((k) => fileTimes(k));
      for (const k of keys.sort().reverse()) {
        const t = horaDe(k), turno = Math.floor(t / 600_000), id = frameId(k);
        if (!faltan.has(turno) || h.tiene(id)) continue;
        try {
          await h.guardar(id, t, this.data.get(id)?.ir ?? (await this.readIr(`${ABI_BUCKET}/${k}`, t)));
        } catch {
          this.fallas.set(String(turno), (this.fallas.get(String(turno)) ?? 0) + 1);
        }
        await new Promise((r) => setTimeout(r, PAUSA_MS));
      }
      // Lo que NOAA no publicó no va a aparecer: se prueba un par de veces y listo.
      for (const t of faltan) if (Math.floor(t / 6) === hr && !h.imagenes().some(([, x]) => Math.floor(x / 600_000) === t)) this.fallas.set(String(t), (this.fallas.get(String(t)) ?? 0) + 1);
    }
  }

  /** El visible de una imagen, si hay archivo, todavía no se bajó y es de día en alguna parte de la zona. */
  private async loadVis(id: string) {
    const f = this.data.get(id), key = this.visKeys.get(id);
    if (!f || f.vis || !key) return;
    const g = VIS_GRID;
    const pts = [[g.n, g.w], [g.n, g.e], [g.s, g.w], [g.s, g.e], [(g.n + g.s) / 2, (g.w + g.e) / 2]];
    if (!pts.some(([la, lo]) => cosZenith(la, lo, f.time) > 0.05)) return;
    f.vis = derechoCon(await this.readVis(`${ABI_BUCKET}/${key}`, f.time), VIS_GRID, f.ir);
    // Las teselas de esta imagen hechas solo con infrarrojo ya no sirven.
    for (const k of [...this.tiles.keys()]) if (k.startsWith(`foto/${id}/`)) {
      this.tileBytes -= this.tiles.get(k)!.length;
      this.tiles.delete(k);
    }
  }

  private async loadWv(id: string) {
    const f = this.data.get(id), key = this.wvKeys.get(id);
    if (!f || f.wv || !key) return;
    f.wv = derechoCon(await this.readWv(`${ABI_BUCKET}/${key}`, f.time), SAT_GRID, f.ir);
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

  /** Las últimas 2 h; con `min`, además la historia separada como pide esa barra de tiempo. */
  frames(min = 120): SatFramesResponse {
    const ultimas: SatFrame[] = [...this.data.entries()]
      .sort((a, b) => a[1].time - b[1].time)
      .map(([id, f]) => ({ id, time: new Date(f.time).toISOString(), vis: !!f.vis, wv: !!f.wv }));
    this.status.items = ultimas.length;
    const desde = ultimas.length ? Date.parse(ultimas[0].time) : Infinity, guardadas = this.hist?.imagenes() ?? [], fin = ultimas.length ? Date.parse(ultimas[ultimas.length - 1].time) : (guardadas.at(-1)?.[1] ?? 0);
    // También con la barra corta: recién prendido el servidor, en memoria hay una sola y el resto está en el disco.
    const viejas = guardadas.filter(([id, t]) => t < desde && !this.data.has(id) && fin - t <= (min + (min > 120 ? 10 : 5)) * 60_000 && enBarra(t, min));
    const frames: SatFrame[] = [...viejas.map(([id, t]) => ({ id, time: new Date(t).toISOString(), vis: false, wv: false })), ...ultimas];
    return { generatedAt: new Date().toISOString(), frames, status: this.status };
  }

  /** El infrarrojo de una imagen (códigos de satCode en SAT_GRID) y su hora. */
  irFrame(id: string): { time: number; ir: Uint8Array } | null {
    const f = this.imagen(id);
    return f ? { time: f.time, ir: f.ir } : null;
  }

  /** Todas las que hay, en memoria y en el disco, sin ralear. */
  guardadas(): { id: string; t: number }[] {
    const m = new Map([...(this.hist?.imagenes() ?? []), ...[...this.data].map(([id, f]) => [id, f.time] as [string, number])]);
    return [...m].map(([id, t]) => ({ id, t })).sort((a, b) => a.t - b.t);
  }

  private imagen(id: string): Frame | null {
    const f = this.data.get(id), ir = f ? null : this.hist?.ir(id);
    return f ?? (ir ? { time: this.hist!.hora(id)!, ir } : null);
  }

  /** La imagen más nueva que ya está bajada. */
  newest(): string | null {
    let best: string | null = null, t = -Infinity;
    for (const [id, f] of this.data) if (f.time > t) (t = f.time), (best = id);
    return best;
  }

  /** Temperatura del tope (°C) en un punto, o null fuera de la zona o sin dato. */
  value(id: string, lon: number, lat: number): number | null {
    const g = this.imagen(id)?.ir;
    if (!g) return null;
    const v = sample(g, SAT_GRID, lon, lat);
    return v ? Math.round((satTemp(v) - 273.15) * 10) / 10 : null;
  }

  /**
   * Tesela PNG con valores. `ir` y `wv`: el código de temperatura (satCode), 256 px más SAT_BORDE por lado. `foto`: tres
   * imágenes de 256 px una debajo de la otra: temperatura, brillo visible (0–255) y cuánto pesa lo visible (255 de día, 0
   * de noche, según la altura del sol). 404: no hay esa imagen; 204: fuera de la zona.
   */
  tile(kind: SatLayerKind, id: string, z: number, x: number, y: number): { status: number; body: Buffer | null } {
    const key = `${kind}/${id}/${z}/${x}/${y}`;
    const hit = this.tiles.get(key);
    if (hit) return { status: 200, body: hit };
    const f = this.imagen(id);
    if (!f) return { status: 404, body: null };
    const S = 256, n = 2 ** z, R = SAT_GRID;
    const lonOf = (px: number) => ((x + px / S) / n) * 360 - 180;
    const latOf = (py: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / S)) / n))) * 180) / Math.PI;
    if (lonOf(S) < R.w || lonOf(0) > R.e || latOf(S) > R.n || latOf(0) < R.s) return { status: 204, body: null };
    if (kind !== 'foto') {
      const g = kind === 'ir' ? f.ir : f.wv;
      if (!g) return { status: 404, body: null };
      const B = SAT_BORDE, W = S + 2 * B, out = new Uint8Array(W * W);
      for (let py = 0; py < W; py++) {
        const lat = latOf(py - B + 0.5);
        if (lat > R.n || lat < R.s) continue;
        for (let px = 0; px < W; px++) out[py * W + px] = Math.round(cubic(g, R, lonOf(px - B + 0.5), lat));
      }
      return this.store(key, encodePngGray(W, W, out));
    }
    const out = new Uint8Array(S * S * 3), V = S * S;
    // El sol cambia despacio: se calcula cada 16 px y se interpola (en vez de en cada píxel).
    const G = 16, gn = S / G + 1, sun = new Float32Array(gn * gn);
    if (f.vis) for (let gy = 0; gy < gn; gy++) for (let gx = 0; gx < gn; gx++) sun[gy * gn + gx] = cosZenith(latOf(gy * G), lonOf(gx * G), f.time);
    for (let py = 0; py < S; py++) {
      const lat = latOf(py + 0.5);
      if (lat > R.n || lat < R.s) continue;
      const gy = Math.floor(py / G), fy = (py + 0.5) / G - gy;
      for (let px = 0; px < S; px++) {
        const lon = lonOf(px + 0.5), k = py * S + px;
        if (lon < R.w || lon > R.e) continue;
        out[k] = Math.round(bilinear(f.ir, R, lon, lat));
        if (!f.vis) continue;
        const b = visBright(bilinear(f.vis, VIS_GRID, lon, lat));
        if (!Number.isFinite(b)) continue;
        // De a 2 niveles: a la vista es igual y pesa bastante menos.
        out[V + k] = Math.round(b * 127) * 2;
        const gx = Math.floor(px / G), fx = (px + 0.5) / G - gx, k0 = gy * gn + gx;
        const cz = (sun[k0] * (1 - fx) + sun[k0 + 1] * fx) * (1 - fy) + (sun[k0 + gn] * (1 - fx) + sun[k0 + gn + 1] * fx) * fy;
        // 1 con el sol a más de ~10° sobre el horizonte, 0 de noche.
        out[2 * V + k] = Math.round(Math.max(0, Math.min(1, (cz - 0.05) / 0.12)) * 255);
      }
    }
    return this.store(key, encodePngGray(S, S * 3, out));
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

/** Interpolación cúbica (Catmull-Rom, 16 celdas): más nítida que la bilineal. En los bordes o si falta algo, la bilineal. */
export function cubic(g: Uint8Array, s: GridSpec, lon: number, lat: number): number {
  const fi = (lon - s.w) / s.step - 0.5, fj = (s.n - lat) / s.step - 0.5, i = Math.floor(fi), j = Math.floor(fj);
  if (i < 1 || j < 1 || i + 2 >= s.W || j + 2 >= s.H) return bilinear(g, s, lon, lat);
  const x = fi - i, y = fj - j;
  const x0 = ((2 - x) * x - 1) * x * 0.5, x1 = ((3 * x - 5) * x * x + 2) * 0.5, x2 = ((4 - 3 * x) * x + 1) * x * 0.5, x3 = (x - 1) * x * x * 0.5;
  const y0 = ((2 - y) * y - 1) * y * 0.5, y1 = ((3 * y - 5) * y * y + 2) * 0.5, y2 = ((4 - 3 * y) * y + 1) * y * 0.5, y3 = (y - 1) * y * y * 0.5;
  let v = 0;
  for (let r = 0; r < 4; r++) {
    const k = (j - 1 + r) * s.W + i, a = g[k - 1], b = g[k], c = g[k + 1], d = g[k + 2];
    if (!a || !b || !c || !d) return bilinear(g, s, lon, lat);
    v += (a * x0 + b * x1 + c * x2 + d * x3) * (r === 0 ? y0 : r === 1 ? y1 : r === 2 ? y2 : y3);
  }
  return Math.max(1, Math.min(255, v));
}
