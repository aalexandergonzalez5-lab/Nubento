/**
 * Rayos del GLM (Geostationary Lightning Mapper) del satélite GOES-19 de NOAA: datos abiertos en el bucket público
 * de AWS `noaa-goes19` (programa NOAA Open Data Dissemination). Un archivo cada 20 s, ~40 s después del dato.
 *
 * Se lee a pedido (nadie mirando = ningún pedido) y como mucho cada 20 s; los archivos ya leídos quedan en memoria
 * y solo se bajan los nuevos. Al navegador llega una lista chica de puntos, no los archivos (~250 KB cada uno).
 */
import type { RayoForma } from '../../../shared/mapa3d.ts';
import { SAT_REGION } from '../../../shared/satelite.ts';
import type { LightningResponse } from '../../../shared/rayos.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import type { HistoriaRayos } from './historia.ts';
import type { HistoriaLargos } from './historia-largos.ts';
import { parseGlm, type Flash, type GlmData, type Groups } from './parse.ts';
import { longFlashes, MEGA_KM, type LongFlash } from './largos.ts';
import { SAFE_KM, type LongFlashesResponse, type NearLightning } from '../../../shared/rayos.ts';

export const GLM_BUCKET = 'https://noaa-goes19.s3.amazonaws.com';
const PREFIX = 'GLM-L2-LCFA';
const UA = 'Nubento/0.1 (visor de rayos; caché propia, pocos pedidos)';
const TIMEOUT_MS = 10_000;
const CONCURRENCY = 12;
/** Un archivo cada 20 s: refrescar más seguido no trae nada nuevo. */
const MIN_REFRESH_MS = 20_000;
/** Lo que se guarda en memoria: media hora con margen; la hora entera solo mientras alguien la pide. */
const KEEP_MS = 35 * 60_000;
const KEEP_LONG_MS = 62 * 60_000;
/** Cuánto dura el pedido de la hora entera (si nadie la vuelve a pedir, se vuelve a la media hora). */
const LONG_FOR_MS = 15 * 60_000;
/** Dos archivos seguidos están separados por 20 s; más que esto es un hueco. */
const GAP_MS = 45_000;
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

const slim = (x: LongFlash, path: boolean) => ({ t: new Date(x.t0).toISOString(), s: Math.round((x.t1 - x.t0) / 100) / 10, km: x.km, lon: x.lon, lat: x.lat, a: x.a, b: x.b, parts: x.parts, ...(x.junto ? { junto: x.junto } : {}), ...(x.salto ? { salto: x.salto } : {}), ...(path ? { pts: x.pts, edges: x.edges } : {}) });

const MAX_FORMAS = 6000;
export class GlmFeed {
  private files = new Map<string, { start: number; end: number; flashes: Flash[]; groups?: Groups }>();
  private largos: { key: string; at: number; body: LongFlashesResponse } | null = null;
  /** El rayo más largo visto hoy (hora argentina) desde que anda el servidor. */
  private best: { day: string; since: number; f: LongFlash | null } | null = null;
  private readonly bornAt = Date.now();
  /** Hasta cuándo guardar la hora entera (alguien pidió 60 min). */
  private longUntil = 0;
  private up: GlmUpstream;
  private parse: (b: Uint8Array) => Promise<GlmData>;
  private lastRefresh = 0;
  /** Las 24 h en disco (solo en el servidor que anda siempre). */
  hist: HistoriaRayos | null = null;
  histLargos: HistoriaLargos | null = null;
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

  /** Baja los archivos nuevos de los últimos 35 min (62 si se pidió la hora; como mucho cada 20 s; pedidos simultáneos esperan el mismo). */
  refresh(now = Date.now(), windowMin = 15): Promise<void> {
    if (windowMin > 30) {
      // Si recién se pide la hora entera, hay que bajar lo que falta aunque se haya refrescado hace poco.
      if (this.longUntil < now) this.lastRefresh = 0;
      this.longUntil = now + LONG_FOR_MS;
    }
    if (this.inflight) return this.inflight;
    if (now - this.lastRefresh < MIN_REFRESH_MS) return Promise.resolve();
    this.lastRefresh = now;
    this.inflight = this.doRefresh(now).finally(() => (this.inflight = null));
    return this.inflight;
  }

  private async doRefresh(now: number) {
    this.status.lastAttempt = new Date(now).toISOString();
    try {
      const from = now - (this.longUntil > now ? KEEP_LONG_MS : KEEP_MS);
      const prefixes = [...new Set([hourPrefix(from), hourPrefix((from + now) / 2), hourPrefix(now)])];
      const lists = await Promise.all(prefixes.map((p) => this.up.text(`${GLM_BUCKET}/?list-type=2&prefix=${p}`)));
      const keys = lists.flatMap(listKeys).filter((k) => (fileTimes(k)?.end ?? 0) >= from);
      // Los más nuevos primero: si el tiempo no alcanza (Netlify corta a los 10 s), lo reciente ya está.
      const todo = keys.filter((k) => !this.files.has(k)).sort((a, b) => fileTimes(b)!.end - fileTimes(a)!.end);
      const errors: string[] = [];
      await mapLimit(todo, CONCURRENCY, async (k) => {
        try {
          const flashes = await this.parse(await this.up.bytes(`${GLM_BUCKET}/${k}`));
          this.files.set(k, { ...fileTimes(k)!, flashes, groups: flashes.groups });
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

  /** Fin del archivo más nuevo leído (ms; 0 si no hay). */
  latest(): number {
    let t = 0;
    for (const f of this.files.values()) t = Math.max(t, f.end);
    return t;
  }

  /**
   * Rayos entre `from` y `to` (ms). null si los archivos leídos no cubren todo ese rato sin huecos (no se puede
   * decir «no hubo rayos» si falta un pedazo).
   */
  flashesBetween(from: number, to: number): Flash[] | null {
    return this.deArchivos(from, to) ?? this.hist?.entre(from, to) ?? null;
  }

  /** Pasa a la historia los minutos que ya están enteros. */
  async archivar() {
    const h = this.hist;
    if (!h || !this.files.size) return;
    await h.lista;
    const ini = Math.ceil(Math.min(...[...this.files.values()].map((f) => f.start)) / 60_000), fin = Math.floor(this.latest() / 60_000) - 2;
    for (let m = ini; m < fin; m++) {
      if (h.tiene(m)) continue;
      const xs = this.deArchivos(m * 60_000, m * 60_000 + 59_999);
      if (xs) await h.guardar(m, xs);
    }
    await h.podar();
    const g = this.histLargos;
    if (!g) return;
    await g.lista;
    // Un minuto se cierra cuando llegó también el siguiente: un rayo puede seguir en el archivo que viene.
    const faltan = Array.from({ length: Math.max(0, fin - ini - 1) }, (_, i) => ini + 1 + i).filter((m) => !g.tiene(m) && this.deArchivos((m - 1) * 60_000, (m + 2) * 60_000 - 1));
    if (faltan.length) {
      const megas = this.megas();
      for (const m of faltan) await g.guardar(m, megas.filter((x) => Math.floor(Date.parse(x.t) / 60_000) === m));
    }
    await g.podar();
  }

  /**
   * Rayos de un rato con los lugares por donde se los vio pasar (pedazos de 2 ms), en orden y a 3 km o más uno de
   * otro. El GLM no dice si tocó el suelo: eso no se puede sacar de acá.
   */
  formas(desde: number, hasta: number): RayoForma[] {
    const out: RayoForma[] = [];
    for (const f of this.files.values()) {
      const g = f.groups;
      if (!g || f.end < desde || f.start > hasta) continue;
      const por = new Map<number, RayoForma>();
      for (let k = 0; k < g.t.length; k++) {
        const lon = g.lon[k], lat = g.lat[k];
        if (lon < SAT_REGION.w || lon > SAT_REGION.e || lat < SAT_REGION.s || lat > SAT_REGION.n) continue;
        let r = por.get(g.fid[k]);
        if (!r) por.set(g.fid[k], (r = { t: g.t[k], lon, lat, p: [] }));
        const p = r.p, cos = Math.cos((lat * Math.PI) / 180);
        let lejos = p.length < 24;
        for (let i = 0; lejos && i < p.length; i += 2) lejos = Math.hypot((p[i] - lon) * cos, p[i + 1] - lat) * 111.32 >= 3;
        if (lejos) p.push(lon, lat);
      }
      for (const r of por.values()) if (r.t >= desde && r.t <= hasta) out.push(r);
    }
    out.sort((a, b) => a.t - b.t);
    // Con una tormenta enorme se saltean parejo.
    const s = Math.max(1, out.length / MAX_FORMAS);
    return s === 1 ? out : Array.from({ length: MAX_FORMAS }, (_, k) => out[Math.floor(k * s)]);
  }

  /** Todos los megarrayos de los archivos que hay en memoria, con su forma. */
  private megas() {
    return longFlashes([...this.files].filter(([, f]) => f.groups).map(([key, f]) => ({ key, g: f.groups! })), MEGA_KM).map((x) => slim(x, true));
  }

  /** Los de la última media hora y, de más atrás, los megarrayos guardados (hasta `min` minutos). */
  largosDe(min: number): LongFlashesResponse {
    const b = this.longFlashes(30), h = this.histLargos;
    if (!h || !b.latest || min <= 30) return b;
    const latest = Date.parse(b.latest), corte = Math.max(latest - 30 * 60_000, Date.parse(b.coveredFrom!)), desde = Math.max(latest - min * 60_000, h.corrido(corte));
    // Los más viejos salen de lo guardado aunque falte algún minuto en el medio; `coveredFrom` dice desde cuándo está todo.
    const viejos = h.entre(latest - min * 60_000, corte);
    return { ...b, windowMin: min, coveredFrom: new Date(desde).toISOString(), flashes: [...b.flashes, ...viejos].sort((x, y) => y.km - x.km) };
  }

  private deArchivos(from: number, to: number): Flash[] | null {
    const files = [...this.files.values()].filter((f) => f.end >= from && f.start <= to).sort((a, b) => a.start - b.start);
    if (!files.length || files[0].start > from + GAP_MS || files[files.length - 1].end < to - GAP_MS) return null;
    for (let i = 1; i < files.length; i++) if (files[i].start > files[i - 1].end + GAP_MS) return null;
    const out: Flash[] = [];
    for (const f of files) for (const x of f.flashes) if (x.t >= from && x.t <= to) out.push(x);
    return out;
  }

  /**
   * Rayos largos (50 km o más) y megarrayos (100 km o más) de los últimos `windowMin` minutos (largos.ts). Se recalcula
   * como mucho una vez por minuto y solo si llegaron archivos nuevos.
   */
  longFlashes(windowMin: number, now = Date.now()): LongFlashesResponse {
    const latest = this.latest();
    const from = latest - windowMin * 60_000;
    const files = [...this.files.entries()].filter(([, f]) => f.end >= from && f.groups).sort((a, b) => a[1].start - b[1].start);
    const key = `${windowMin}|${files.length}|${latest}`;
    if (this.largos && (this.largos.key === key || now - this.largos.at < 60_000) && this.largos.key.startsWith(`${windowMin}|`)) return this.largos.body;
    // Lo cubierto sin huecos, hacia atrás desde el último archivo.
    let covered = files.length ? files[files.length - 1][1].start : 0;
    for (let i = files.length - 2; i >= 0 && covered > from; i--) {
      if (files[i][1].end < covered - GAP_MS) break;
      covered = Math.min(covered, files[i][1].start);
    }
    const all = longFlashes(files.map(([k, f]) => ({ key: k, g: f.groups! })), 50).filter((x) => x.t0 >= from);
    const day = new Date(latest - 3 * 3600_000).toISOString().slice(0, 10);
    if (!this.best || this.best.day !== day) this.best = { day, since: Math.max(this.bornAt, Date.parse(`${day}T03:00:00Z`)), f: null };
    if (all[0] && (!this.best.f || all[0].km > this.best.f.km)) this.best.f = all[0];
    const body: LongFlashesResponse = {
      generatedAt: new Date(now).toISOString(),
      latest: latest ? new Date(latest).toISOString() : null,
      windowMin,
      coveredFrom: latest ? new Date(Math.max(covered, from)).toISOString() : null,
      megaKm: MEGA_KM,
      // Con forma: los megarrayos y los 10 rayos largos más largos (una tormenta enorme puede tener cientos).
      flashes: all.slice(0, Math.max(10, all.filter((x) => x.km >= MEGA_KM).length)).map((x) => slim(x, true)),
      best: this.best.f ? { ...slim(this.best.f, false), since: new Date(this.best.since).toISOString() } : null,
      source: this.status,
    };
    this.largos = { key, at: now, body };
    return body;
  }

  /**
   * Rayos cerca de un punto en la última media hora: el más cercano y los que cayeron a 16 km o menos (10 millas: el
   * Servicio Meteorológico de EE.UU. dice que un rayo puede caer hasta a esa distancia de la tormenta, más o menos
   * hasta donde se oye el trueno). null en `flashes` si falta parte de la media hora (no se puede decir «no hubo»).
   */
  near(lon: number, lat: number): NearLightning {
    const latest = this.latest();
    const from = latest - 30 * 60_000;
    const fl = latest ? this.flashesBetween(from, latest) : null;
    const cos = Math.cos((lat * Math.PI) / 180);
    let best: NearLightning['nearest'] = null, n16 = 0, last16 = -Infinity;
    for (const x of fl ?? []) {
      const km = Math.hypot((x.lon - lon) * 111.32 * cos, (x.lat - lat) * 111.32);
      if (!best || km < best.km) best = { km: Math.round(km * 10) / 10, minAgo: Math.round((latest - x.t) / 6000) / 10, lon: Math.round(x.lon * 100) / 100, lat: Math.round(x.lat * 100) / 100 };
      if (km <= SAFE_KM) {
        n16++;
        if (x.t > last16) last16 = x.t;
      }
    }
    return {
      latest: latest ? new Date(latest).toISOString() : null,
      complete: !!fl,
      nearest: best,
      within: n16 ? { km: SAFE_KM, n: n16, lastMin: Math.round((latest - last16) / 6000) / 10 } : null,
    };
  }

  /** Rayos de los últimos `windowMin` minutos, contados desde el fin del último archivo leído. */
  snapshot(windowMin: number): LightningResponse {
    let latest = 0;
    for (const f of this.files.values()) latest = Math.max(latest, f.end);
    const from = latest - windowMin * 60_000;
    // Hacia atrás desde el último archivo, mientras no haya huecos.
    const chain = [...this.files.values()].sort((a, b) => b.end - a.end);
    let covered = chain.length ? chain[0].start : 0;
    for (let i = 1; i < chain.length && covered > from; i++) {
      if (chain[i].end < covered - GAP_MS) break;
      covered = Math.min(covered, chain[i].start);
    }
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
      // Si hubo que recortar, lo cubierto empieza en el rayo más viejo que se manda.
      coveredFrom: latest
        ? new Date(Math.max(covered, from, all.length > MAX_FLASHES ? all[MAX_FLASHES - 1].t : 0)).toISOString()
        : null,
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
