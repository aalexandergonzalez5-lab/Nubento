/**
 * Isotermas de 0 °C y −20 °C del modelo GFS de NOAA (datos abiertos en el bucket público de AWS
 * `noaa-gfs-bdp-pds`, programa NOAA Open Data Dissemination). Sirven para estimar el granizo de cada tormenta
 * (POH y MESH necesitan saber dónde hace 0 °C y −20 °C).
 *
 * Se baja solo lo necesario con pedidos por rango (el índice .idx dice dónde está cada campo): la altura de la
 * isoterma de 0 °C, la del terreno, la temperatura de la tropopausa y altura + temperatura en 18 niveles de presión,
 * de la grilla de 1°. Unos 2 MB
 * cada 3 h, se recorta a Argentina y queda en memoria. Si falla, se sigue usando el último que se bajó.
 */

import { decodeGrib2, type GribField } from './grib2.ts';
import { ptypeAreas, type PtypeAreas } from '../../../shared/tipo-precip.ts';

export const GFS_BUCKET = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com';
const UA = 'Nubento/0.1 (isotermas para estimar granizo; caché propia, pocos pedidos)';
const TIMEOUT_MS = 20_000;
/** Niveles de presión (hPa) donde se busca la isoterma de −20 °C. */
const LEVELS = [850, 800, 750, 700, 650, 600, 550, 500, 450, 400, 350, 300, 250];
/** Niveles bajos: para el tipo de precipitación hace falta el perfil cerca del suelo. */
const LOW = [1000, 975, 950, 925, 900];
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
  /** Tipo de precipitación (shared/tipo-precip.ts): energías del perfil (J/kg) y temperatura más baja (K). */
  surfw: Float32Array;
  areape: Float32Array;
  areane: Float32Array;
  tlow: Float32Array;
  /** Temperatura de la tropopausa (K): para los topes que sobresalen (shared/topes.ts). */
  ttrop: Float32Array;
  /** Altura de la tropopausa (m sobre el mar): para la altura de los topes. NaN si falta. */
  htrop?: Float32Array;
  /** Viento en 250 hPa (m/s, hacia el este y hacia el norte): para buscar la U fría (shared/topes.ts). NaN si falta. */
  u250: Float32Array;
  v250: Float32Array;
}

/** Valor interpolado de un campo de la grilla; NaN fuera del recorte. */
function fieldAt(g: IsoGrid, a: Float32Array, lon: number, lat: number): number {
  const x = (lon - g.west) / g.step;
  const y = (g.north - lat) / g.step;
  if (!(x >= 0 && y >= 0 && x <= g.ni - 1 && y <= g.nj - 1)) return NaN;
  const i = Math.min(Math.floor(x), g.ni - 2), j = Math.min(Math.floor(y), g.nj - 2);
  const fx = x - i, fy = y - j, k = j * g.ni + i;
  return (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy) + (a[k + g.ni] * (1 - fx) + a[k + g.ni + 1] * fx) * fy;
}

/** Viento en 250 hPa (m/s) en un punto; null si no se sabe. */
export function wind250At(g: IsoGrid, lon: number, lat: number): { u: number; v: number } | null {
  if (!g.u250 || !g.v250) return null;
  const u = fieldAt(g, g.u250, lon, lat), v = fieldAt(g, g.v250, lon, lat);
  return Number.isFinite(u) && Number.isFinite(v) ? { u, v } : null;
}

/** Temperatura de la tropopausa (K) interpolada en un punto; NaN fuera del recorte. */
export function tropAt(g: IsoGrid, lon: number, lat: number): number {
  return fieldAt(g, g.ttrop, lon, lat);
}

/** Altura (m) y temperatura (K) de la tropopausa y altura de la isoterma de −20 °C; NaN lo que falte. */
export const nivelesAt = (g: IsoGrid, lon: number, lat: number) => ({ hTrop: g.htrop ? fieldAt(g, g.htrop, lon, lat) : NaN, tTrop: fieldAt(g, g.ttrop, lon, lat), h20: fieldAt(g, g.hm20, lon, lat) });

/** Energías del perfil interpoladas en un punto (para decidir el tipo de precipitación); null fuera del recorte. */
export function ptypeAt(g: IsoGrid, lon: number, lat: number): PtypeAreas | null {
  const x = (lon - g.west) / g.step;
  const y = (g.north - lat) / g.step;
  if (!(x >= 0 && y >= 0 && x <= g.ni - 1 && y <= g.nj - 1)) return null;
  const i = Math.min(Math.floor(x), g.ni - 2), j = Math.min(Math.floor(y), g.nj - 2);
  const fx = x - i, fy = y - j, k = j * g.ni + i;
  const bil = (a: Float32Array) => (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy) + (a[k + g.ni] * (1 - fx) + a[k + g.ni + 1] * fx) * fy;
  return { surfw: bil(g.surfw), areape: bil(g.areape), areane: bil(g.areane), tlow: bil(g.tlow) };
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

  /** La grilla que ya está en memoria, sin esperar (null si todavía no hay). */
  current(): IsoGrid | null {
    return this.grid;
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
    const want = ['HGT:0C isotherm', 'HGT:surface', 'TMP:2 m above ground', ...[...LOW, ...LEVELS].flatMap((p) => [`HGT:${p} mb`, `TMP:${p} mb`])];
    const lines = want.map((n) => {
      const l = idx.find((x) => x.name === n);
      if (!l || l.end < 0) throw new Error(`falta ${n} en el GFS`);
      return { ...l, name: n };
    });
    // La tropopausa (topes que sobresalen) es opcional: si falta, el granizo y el tipo de precipitación siguen.
    // El viento en 250 hPa (U fría) y la altura de la tropopausa también.
    for (const n of ['TMP:tropopause', 'HGT:tropopause', 'UGRD:250 mb', 'VGRD:250 mb']) {
      const l = idx.find((x) => x.name === n);
      if (l && l.end >= 0) lines.push({ ...l, name: n });
    }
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
    const all = [...LOW, ...LEVELS];
    const hgtAll = all.map((p) => fields.get(`HGT:${p} mb`)!);
    const tmpAll = all.map((p) => fields.get(`TMP:${p} mb`)!);
    const t2 = fields.get('TMP:2 m above ground')!;
    const trop = fields.get('TMP:tropopause');
    const htropF = fields.get('HGT:tropopause');
    const htrop = new Float32Array(ni * nj).fill(NaN);
    const ttrop = new Float32Array(ni * nj).fill(NaN);
    const uf = fields.get('UGRD:250 mb'), vf = fields.get('VGRD:250 mb');
    const u250 = new Float32Array(ni * nj).fill(NaN), v250 = new Float32Array(ni * nj).fill(NaN);
    const surfw = new Float32Array(ni * nj), areape = new Float32Array(ni * nj), areane = new Float32Array(ni * nj), tlow = new Float32Array(ni * nj);
    for (let j = 0; j < nj; j++) {
      for (let i = 0; i < ni; i++) {
        const lon = BOX.west + i * step;
        const lat = BOX.north - j * step;
        const k = j * ni + i;
        const g = Math.max(0, pick(fields.get('HGT:surface')!, lon, lat));
        ground[k] = g;
        if (trop) ttrop[k] = pick(trop, lon, lat);
        if (htropF) htrop[k] = pick(htropF, lon, lat);
        if (uf && vf) {
          u250[k] = pick(uf, lon, lat);
          v250[k] = pick(vf, lon, lat);
        }
        // Bajo el terreno la isoterma no existe: se usa el terreno (helada en superficie).
        h0[k] = Math.max(g, pick(ref, lon, lat));
        const hs = hgt.map((f) => pick(f, lon, lat));
        const ts = tmp.map((f) => pick(f, lon, lat) - 273.15);
        hm20[k] = Math.max(h0[k], crossing(hs, ts, -20));
        // Perfil para el tipo de precipitación: 2 m sobre el terreno y los niveles que quedan por encima.
        const zs = [g + 2], tk = [pick(t2, lon, lat)];
        hgtAll.forEach((f, n) => {
          const zz = pick(f, lon, lat);
          if (zz > zs[zs.length - 1]) {
            zs.push(zz);
            tk.push(pick(tmpAll[n], lon, lat));
          }
        });
        const a = ptypeAreas(zs, tk);
        surfw[k] = a.surfw;
        areape[k] = a.areape;
        areane[k] = a.areane;
        tlow[k] = a.tlow;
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
      surfw,
      areape,
      areane,
      tlow,
      ttrop,
      htrop,
      u250,
      v250,
    };
  }
}
