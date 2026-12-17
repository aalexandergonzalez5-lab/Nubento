/**
 * Isotermas de 0 °C y −20 °C del modelo GFS de NOAA (datos abiertos en el bucket público de AWS
 * `noaa-gfs-bdp-pds`, programa NOAA Open Data Dissemination). Sirven para estimar el granizo de cada tormenta
 * (POH y MESH necesitan saber dónde hace 0 °C y −20 °C).
 *
 * Se baja solo lo necesario con pedidos por rango (el índice .idx dice dónde está cada campo): la altura de la
 * isoterma de 0 °C, la del terreno y altura + temperatura en 13 niveles de presión, de la grilla de 1°. Unos 2 MB
 * cada 3 h, se recorta a Argentina y queda en memoria. Si falla, se sigue usando el último que se bajó.
 */

import { decodeGrib2, type GribField } from './grib2.ts';

export const GFS_BUCKET = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com';
const UA = 'Nubento/0.1 (isotermas para estimar granizo; caché propia, pocos pedidos)';
const TIMEOUT_MS = 20_000;
/** Niveles de presión (hPa) donde se busca la isoterma de −20 °C. */
const LEVELS = [850, 800, 750, 700, 650, 600, 550, 500, 450, 400, 350, 300, 250];
/** Recorte: de 15° S a 60° S y de 80° O a 45° O. */
const BOX = { north: -15, south: -60, west: -80, east: -45 };
/** Cada cuánto mirar si hay un pronóstico más nuevo (el GFS tiene un paso cada 3 h). */
const REFRESH_MS = 30 * 60_000;
/** Tras un error, cuánto esperar antes de volver a intentar. */
const RETRY_MS = 5 * 60_000;

export interface GfsUpstream {
  text(url: string): Promise<string | null>;
  bytes(url: string, from: number, to: number): Promise<Uint8Array>;
}

export function httpGfs(): GfsUpstream {
  return {
    async text(url) {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (r.status === 404 || r.status === 403) return null;
      if (!r.ok) throw new Error(`GFS respondió ${r.status}`);
      return r.text();
    },
    async bytes(url, from, to) {
      const r = await fetch(url, { headers: { 'user-agent': UA, range: `bytes=${from}-${to}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (r.status !== 206 && r.status !== 200) throw new Error(`GFS respondió ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    },
  };
}

/** Grilla recortada: alturas en metros sobre el nivel del mar. */
export interface IsoGrid {
  /** Corrida del modelo y hora a la que vale el pronóstico (ISO UTC). */
  run: string;
  valid: string;
  west: number;
  north: number;
  step: number;
  ni: number;
  nj: number;
  h0: Float32Array;
  /** NaN donde no se encontró (no debería pasar en Argentina). */
  hm20: Float32Array;
  ground: Float32Array;
}

export interface IsoPoint {
  h0: number;
  hm20: number | null;
  ground: number;
}

/** Valor de la grilla en un punto (interpolación bilineal); null fuera del recorte. */
export function isoAt(g: IsoGrid, lon: number, lat: number): IsoPoint | null {
  const x = (lon - g.west) / g.step;
  const y = (g.north - lat) / g.step;
  if (!(x >= 0 && y >= 0 && x <= g.ni - 1 && y <= g.nj - 1)) return null;
  const i = Math.min(Math.floor(x), g.ni - 2);
  const j = Math.min(Math.floor(y), g.nj - 2);
  const fx = x - i;
  const fy = y - j;
  const bil = (a: Float32Array) => {
    const k = j * g.ni + i;
    return (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy) + (a[k + g.ni] * (1 - fx) + a[k + g.ni + 1] * fx) * fy;
  };
  const hm20 = bil(g.hm20);
  return { h0: bil(g.h0), hm20: Number.isFinite(hm20) ? hm20 : null, ground: bil(g.ground) };
}

/** Altura (m) donde la temperatura cruza `t` (°C) en una columna ordenada de abajo hacia arriba; NaN si no cruza. */
export function crossing(heights: number[], temps: number[], t: number): number {
  if (!heights.length) return NaN;
  if (temps[0] <= t) return heights[0];
  for (let k = 0; k + 1 < heights.length; k++) {
    const a = temps[k];
    const b = temps[k + 1];
    if (a > t && b <= t) return heights[k] + ((a - t) / (a - b)) * (heights[k + 1] - heights[k]);
  }
  return NaN;
}

interface IdxLine {
  start: number;
  end: number;
  name: string;
}

/** Índice .idx del GFS: «n:offset:d=AAAAMMDDHH:VAR:nivel:pronóstico:». El final de cada campo es el inicio del siguiente. */
export function parseIdx(text: string): IdxLine[] {
  const rows = text
    .split('\n')
    .map((l) => l.split(':'))
    .filter((p) => p.length >= 5 && /^\d+$/.test(p[1]));
  return rows.map((p, k) => ({ start: Number(p[1]), end: k + 1 < rows.length ? Number(rows[k + 1][1]) - 1 : -1, name: `${p[3]}:${p[4]}` }));
}

/** Corridas a probar (más nueva primero) y el paso de pronóstico más cercano a `now` para cada una. */
export function candidates(now: number): { url: string; run: Date; fh: number }[] {
  const out: { url: string; run: Date; fh: number }[] = [];
  const base = Math.floor(now / (6 * 3600_000)) * 6 * 3600_000;
  for (let k = 0; k < 4; k++) {
    const run = new Date(base - k * 6 * 3600_000);
    const fh = Math.min(Math.round((now - run.getTime()) / (3 * 3600_000)) * 3, 24);
    const d = run.toISOString();
    const day = d.slice(0, 10).replaceAll('-', '');
    const hh = d.slice(11, 13);
    out.push({ url: `${GFS_BUCKET}/gfs.${day}/${hh}/atmos/gfs.t${hh}z.pgrb2.1p00.f${String(fh).padStart(3, '0')}`, run, fh });
  }
  return out;
}

export class GfsIsotherms {
  private up: GfsUpstream;
  private now: () => number;
  private grid: IsoGrid | null = null;
  private key = '';
  private checkedAt = -Infinity;
  private pending: Promise<void> | null = null;

  constructor(up: GfsUpstream = httpGfs(), now: () => number = Date.now) {
    this.up = up;
    this.now = now;
  }

  /** La grilla vigente (la baja o la renueva si hace falta); null si nunca se pudo bajar. */
  async get(): Promise<IsoGrid | null> {
    const wait = this.grid ? REFRESH_MS : RETRY_MS;
    if (this.now() - this.checkedAt >= wait && !this.pending) {
      this.pending = this.refresh()
        .catch(() => {})
        .finally(() => {
          this.checkedAt = this.now();
          this.pending = null;
        });
    }
    if (!this.grid && this.pending) await this.pending;
    return this.grid;
  }

  private async refresh() {
    for (const c of candidates(this.now())) {
      const idx = await this.up.text(c.url + '.idx');
      if (!idx) continue;
      const key = c.url;
      if (key === this.key && this.grid) return;
      this.grid = await this.load(c.url, parseIdx(idx), c.run, c.fh);
      this.key = key;
      return;
    }
    throw new Error('no hay corridas del GFS disponibles');
  }

  private async load(url: string, idx: IdxLine[], run: Date, fh: number): Promise<IsoGrid> {
    const want = ['HGT:0C isotherm', 'HGT:surface', ...LEVELS.flatMap((p) => [`HGT:${p} mb`, `TMP:${p} mb`])];
    const lines = want.map((n) => {
      const l = idx.find((x) => x.name === n);
      if (!l || l.end < 0) throw new Error(`falta ${n} en el GFS`);
      return { ...l, name: n };
    });
    // Juntar campos contiguos en un solo pedido.
    const sorted = [...lines].sort((a, b) => a.start - b.start);
    const ranges: { start: number; end: number }[] = [];
    for (const l of sorted) {
      const last = ranges[ranges.length - 1];
      if (last && l.start === last.end + 1) last.end = l.end;
      else ranges.push({ start: l.start, end: l.end });
    }
    const fields = new Map<string, GribField>();
    for (const r of ranges) {
      const bytes = await this.up.bytes(url, r.start, r.end);
      for (const l of sorted) {
        if (l.start < r.start || l.end > r.end) continue;
        fields.set(l.name, decodeGrib2(bytes.subarray(l.start - r.start, l.end - r.start + 1)));
      }
    }
    const ref = fields.get('HGT:0C isotherm')!;
    const step = ref.di;
    const ni = Math.round((BOX.east - BOX.west) / step) + 1;
    const nj = Math.round((BOX.north - BOX.south) / step) + 1;
    const pick = (f: GribField, lon: number, lat: number) => {
      const i = Math.round((((lon - f.lo1) % 360) + 360) % 360 / f.di);
      const j = Math.round((f.northToSouth ? f.la1 - lat : lat - f.la1) / f.dj);
      return f.values[j * f.ni + i];
    };
    const h0 = new Float32Array(ni * nj);
    const hm20 = new Float32Array(ni * nj);
    const ground = new Float32Array(ni * nj);
    const hgt = LEVELS.map((p) => fields.get(`HGT:${p} mb`)!);
    const tmp = LEVELS.map((p) => fields.get(`TMP:${p} mb`)!);
    for (let j = 0; j < nj; j++) {
      for (let i = 0; i < ni; i++) {
        const lon = BOX.west + i * step;
        const lat = BOX.north - j * step;
        const k = j * ni + i;
        const g = Math.max(0, pick(fields.get('HGT:surface')!, lon, lat));
        ground[k] = g;
        // Bajo el terreno la isoterma no existe: se usa el terreno (helada en superficie).
        h0[k] = Math.max(g, pick(ref, lon, lat));
        const hs = hgt.map((f) => pick(f, lon, lat));
        const ts = tmp.map((f) => pick(f, lon, lat) - 273.15);
        hm20[k] = Math.max(h0[k], crossing(hs, ts, -20));
      }
    }
    return {
      run: run.toISOString(),
      valid: new Date(run.getTime() + fh * 3600_000).toISOString(),
      west: BOX.west,
      north: BOX.north,
      step,
      ni,
      nj,
      h0,
      hm20,
      ground,
    };
  }
}
