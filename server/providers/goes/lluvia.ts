/**
 * Lluvia estimada por satélite (ver shared/lluvia-sat.ts): cada 20 min se compara la imagen infrarroja con la
 * lluvia de todos los radares a la misma hora, y con las comparaciones de la última hora se arma la curva
 * temperatura → mm/h. Se pinta solo donde no llega ningún radar (donde hay radar, manda el radar), salvo que el radar
 * esté apagado: ahí se pinta en todos lados (`todo=1`).
 *
 * Se calcula a pedido (si nadie mira la capa, no se le pide nada a WebMet) y con teselas de radar de poco detalle.
 */
import type { GridSpec } from '../../../shared/satelite.ts';
import { SAT_GRID, satCode, satTemp } from '../../../shared/satelite.ts';
import { addPairs, emptyHist, mergeHists, pmmCurve, wetCells, type RainHist, type SatRainInfo } from '../../../shared/lluvia-sat.ts';
import { NUBENTO_PALETTES } from '../../../src/radar/paletas.ts';
import { PTYPE_STOPS, ptypeOf, type PrecipType } from '../../../shared/tipo-precip.ts';
import { ptypeAt, type IsoGrid } from '../gfs/index.ts';
import { encodePngIndexed } from '../webmet/png.ts';
import { bilinear, sample, type GoesSat } from './index.ts';

export interface RainSource {
  rainGrid(t: number, g: GridSpec): Promise<{ grid: Float32Array; radars: string[]; cover: Uint8Array }>;
}

/** Cada cuánto se compara con los radares (minutos de imagen). */
const EVERY_MIN = 20;
/** Comparaciones que se juntan: la última hora. */
const WINDOW_MIN = 65;
/** El disco completo se barre de norte a sur en 10 min: Argentina pasa ~6–9 min después del inicio. */
const SCAN_OFFSET_MS = 7.5 * 60_000;
/** Atraso con que WebMet publica los barridos (más el barrido del satélite sobre Argentina). */
const RADAR_LAG_MS = 20 * 60_000;
/** Lluvia mínima sobre los radares para calibrar: ~1500 celdas (~10 000 km²) con 1 mm/h o más. */
const MIN_WET = 1500;
/** Lo mínimo que se pinta. */
export const MIN_MM = 0.5;
const MAX_TILE_BYTES = 8 * 1024 * 1024;

/**
 * Paleta del PNG: 0 transparente; después los escalones de cada tipo (lluvia: «Nubento · Lluvia», como la leyenda;
 * nieve, aguanieve y hielo: shared/tipo-precip.ts).
 */
const hexRgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const RAIN: [number, number[]][] = NUBENTO_PALETTES.find((p) => p.id === 'nb-lluvia')!.stops.map((s) => [s.v, [s.c[0], s.c[1], s.c[2]]]);
const BY_TYPE: Record<PrecipType, [number, number[]][]> = {
  lluvia: RAIN,
  ...(Object.fromEntries(Object.entries(PTYPE_STOPS).map(([k, v]) => [k, v.map(([mm, h]) => [mm, hexRgb(h)])])) as Record<Exclude<PrecipType, 'lluvia'>, [number, number[]][]>),
};
const OFFSET = {} as Record<PrecipType, number>;
const colors: number[][] = [[0, 0, 0, 0]];
for (const t of Object.keys(BY_TYPE) as PrecipType[]) {
  OFFSET[t] = colors.length;
  for (const [, c] of BY_TYPE[t]) colors.push([...c, 230]);
}
const PNG_PALETTE = new Uint8Array(colors.flat());
/** Índice en la paleta del PNG para una intensidad y un tipo. */
function rrIndex(r: number, t: PrecipType): number {
  const st = BY_TYPE[t];
  let i = 0;
  for (let k = 0; k < st.length; k++) if (r >= st[k][0]) i = k;
  return OFFSET[t] + i;
}

interface Snap {
  frameTime: number;
  hist: RainHist;
  radars: string[];
  cover: Uint8Array;
}

/** Rayos recientes (GLM), para afinar la lluvia estimada. */
export interface FlashSource {
  latest(): number;
  flashesBetween(from: number, to: number): { lon: number; lat: number }[] | null;
}

/**
 * Sin rayos cerca, el satélite no distingue bien el yunque (nube fría que casi no llueve) del núcleo de la tormenta:
 * ahí la lluvia estimada se limita a NO_FLASH_CAP_MM. Con rayos se deja la curva calibrada con los radares.
 * «Cerca»: algún rayo en los últimos FLASH_WINDOW_MIN min dentro de ~FLASH_BIN_DEG (y las celdas vecinas).
 * Criterio de Nubento (la actividad eléctrica marca dónde está la convección profunda).
 */
export const NO_FLASH_CAP_MM = 8;
const FLASH_WINDOW_MIN = 20;
const FLASH_BIN_DEG = 0.15;

export class SatRain {
  private flashes: FlashSource | null = null;
  private flashCache = new Map<number, { set: Set<number>; partial: boolean; at: number }>();
  private sat: GoesSat;
  private radar: RainSource;
  private snaps = new Map<string, Snap>();
  /** Imágenes para las que no hubo radar: no se reintentan. */
  private failed = new Set<string>();
  private curve: Float32Array | null = null;
  private version = 0;
  private running: Promise<void> | null = null;
  private tiles = new Map<string, Buffer>();
  private tileBytes = 0;
  info: SatRainInfo = { ok: false, reason: 'calibrando con los radares…', calibratedAt: null, radars: [], wetCells: 0, minMm: MIN_MM, onsetC: null, points: [] };

  /** Perfil de temperatura del GFS (tipo de precipitación); null mientras no se bajó: todo como lluvia. */
  private gfs: () => IsoGrid | null;

  constructor(sat: GoesSat, radar: RainSource, gfs: () => IsoGrid | null = () => null, flashes: FlashSource | null = null) {
    this.flashes = flashes;
    this.sat = sat;
    this.radar = radar;
    this.gfs = gfs;
  }

  /** Compara la imagen más nueva con los radares, si pasaron 20 min desde la última comparación. */
  update(now = Date.now()): Promise<void> {
    if (this.running) return this.running;
    // WebMet publica los barridos con ~10–15 min de atraso: se compara la imagen más nueva cuyo momento sobre
    // Argentina ya tenga radar (empezada hace 20 min o más) y que no haya fallado antes.
    const last = Math.max(-Infinity, ...[...this.snaps.values()].map((s) => s.frameTime));
    const cand = this.sat
      .frames()
      .frames.map((x) => x.id)
      .reverse()
      .find((k) => {
        const t = this.sat.irFrame(k)?.time ?? Infinity;
        return t <= now - RADAR_LAG_MS && !this.failed.has(k);
      });
    const id = cand ?? null;
    const f = id ? this.sat.irFrame(id) : null;
    if (!id || !f) return Promise.resolve();
    if (f.time - last < EVERY_MIN * 60_000 - 1000) return Promise.resolve();
    this.running = (async () => {
      try {
        const { grid, radars, cover } = await this.radar.rainGrid(f.time + SCAN_OFFSET_MS, SAT_GRID);
        if (!radars.length) {
          this.failed.add(id);
          throw new Error('ningún radar tiene un barrido a esa hora');
        }
        const hist = emptyHist();
        addPairs(hist, f.ir, grid);
        this.snaps.set(id, { frameTime: f.time, hist, radars, cover });
        for (const [k, s] of this.snaps) if (f.time - s.frameTime > WINDOW_MIN * 60_000) this.snaps.delete(k);
        this.recompute(f.time);
      } catch (e) {
        if (!this.curve) this.info = { ...this.info, ok: false, reason: `no se pudo comparar con los radares (${(e as Error).message})` };
      }
    })().finally(() => (this.running = null));
    return this.running;
  }

  private recompute(at: number) {
    const snaps = [...this.snaps.values()].sort((a, b) => a.frameTime - b.frameTime);
    const h = mergeHists(snaps.map((s) => s.hist));
    const wet = wetCells(h, 1);
    const radars = snaps[snaps.length - 1].radars;
    if (wet < MIN_WET) {
      this.curve = null;
      this.info = { ok: false, reason: 'casi no llueve donde miran los radares: no hay con qué calibrar', calibratedAt: new Date(at).toISOString(), radars, wetCells: wet, minMm: MIN_MM, onsetC: null, points: [] };
      return;
    }
    const curve = pmmCurve(h);
    let onset: number | null = null;
    for (let c = 255; c >= 1; c--)
      if (curve[c] >= MIN_MM) {
        onset = Math.round(satTemp(c) - 273.15);
        break;
      }
    this.curve = curve;
    this.version++;
    this.tiles.clear();
    this.tileBytes = 0;
    this.info = { ok: true, reason: null, calibratedAt: new Date(at).toISOString(), radars, wetCells: wet, minMm: MIN_MM, onsetC: onset, points: [-30, -40, -50, -60, -70].map((c) => [c, Math.round(curve[satCode(c + 273.15)] * 10) / 10] as [number, number]) };
  }

  private rateAt(code: number): number {
    const c = this.curve!;
    if (!(code > 0)) return 0;
    const i = Math.floor(code), f = code - i;
    return i >= 255 ? c[255] : c[i] * (1 - f) + c[i + 1] * f;
  }

  private cover(): Uint8Array | null {
    let best: Snap | null = null;
    for (const s of this.snaps.values()) if (!best || s.frameTime > best.frameTime) best = s;
    return best?.cover ?? null;
  }

  /**
   * Celdas (FLASH_BIN_DEG) con rayos alrededor de la hora de la imagen (de FLASH_WINDOW_MIN antes hasta 10 min
   * después: lo que tarda el barrido), ensanchadas una celda a cada lado. `partial`: todavía faltan rayos de esa
   * ventana. null: sin datos de rayos.
   */
  private flashCells(t: number): { set: Set<number>; partial: boolean; at: number } | null {
    const f = this.flashes;
    const latest = f?.latest() ?? 0;
    if (!f || !latest) return null;
    const end = Math.min(latest, t + 10 * 60_000);
    const hit = this.flashCache.get(t);
    if (hit && hit.at === end) return hit;
    const fl = f.flashesBetween(t - FLASH_WINDOW_MIN * 60_000, end);
    if (!fl) return null;
    const set = new Set<number>();
    for (const x of fl) {
      const i = Math.floor(x.lon / FLASH_BIN_DEG), j = Math.floor(x.lat / FLASH_BIN_DEG);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) set.add((i + di) * 100_000 + (j + dj));
    }
    const out = { set, partial: end < t + 10 * 60_000, at: end };
    this.flashCache.set(t, out);
    if (this.flashCache.size > 30) this.flashCache.delete(this.flashCache.keys().next().value!);
    return out;
  }

  /** La lluvia de la curva, limitada donde no hay rayos cerca (ver NO_FLASH_CAP_MM). */
  private withFlashes(r: number, lon: number, lat: number, cells: { set: Set<number> } | null): number {
    if (!cells || r <= NO_FLASH_CAP_MM) return r;
    return cells.set.has(Math.floor(lon / FLASH_BIN_DEG) * 100_000 + Math.floor(lat / FLASH_BIN_DEG)) ? r : NO_FLASH_CAP_MM;
  }

  /** mm/h estimados en un punto (null: sin estimación, o hay radar ahí). */
  value(id: string, lon: number, lat: number, everywhere = false): number | null {
    const f = this.sat.irFrame(id);
    if (!f || !this.curve) return null;
    const g = SAT_GRID;
    const i = Math.floor((lon - g.w) / g.step), j = Math.floor((g.n - lat) / g.step);
    if (i < 0 || j < 0 || i >= g.W || j >= g.H) return null;
    if (!everywhere && this.cover()?.[j * g.W + i]) return null;
    const r = this.withFlashes(this.rateAt(sample(f.ir, g, lon, lat)), lon, lat, this.flashCells(f.time));
    return Math.round(r * 10) / 10;
  }

  /** Tipo de precipitación en un punto según el perfil del GFS (null: todavía sin GFS o fuera de la zona). */
  typeAt(lon: number, lat: number): PrecipType | null {
    const g = this.gfs();
    const a = g ? ptypeAt(g, lon, lat) : null;
    return a ? ptypeOf(a) : null;
  }

  /** Tesela PNG (256 px) de la lluvia estimada. 404: no hay imagen o calibración; 204: fuera de la zona. */
  tile(id: string, z: number, x: number, y: number, everywhere = false): { status: number; body: Buffer | null; partial?: boolean } {
    const f = this.sat.irFrame(id);
    if (!f || !this.curve) return { status: 404, body: null };
    const gfs = this.gfs();
    const cells = this.flashCells(f.time);
    const key = `${this.version}/${cells?.at ?? 0}/${gfs?.run ?? '-'}${gfs?.valid ?? ''}/${id}/${z}/${x}/${y}${everywhere ? '/t' : ''}`;
    const hit = this.tiles.get(key);
    if (hit) return { status: 200, body: hit, partial: !cells || cells.partial };
    const S = 256, n = 2 ** z, R = SAT_GRID;
    const lon0 = (x / n) * 360 - 180, lon1 = ((x + 1) / n) * 360 - 180;
    const latOf = (py: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / S)) / n))) * 180) / Math.PI;
    if (lon1 < R.w || lon0 > R.e || latOf(S) > R.n || latOf(0) < R.s) return { status: 204, body: null };
    const cover = everywhere ? null : this.cover();
    const out = new Uint8Array(S * S);
    for (let py = 0; py < S; py++) {
      const lat = latOf(py + 0.5);
      if (lat > R.n || lat < R.s) continue;
      const j = Math.floor((R.n - lat) / R.step);
      for (let px = 0; px < S; px++) {
        const lon = lon0 + ((px + 0.5) / S) * (lon1 - lon0);
        if (lon < R.w || lon > R.e) continue;
        if (cover?.[j * R.W + Math.floor((lon - R.w) / R.step)]) continue;
        const r = this.withFlashes(this.rateAt(bilinear(f.ir, R, lon, lat)), lon, lat, cells);
        if (r < MIN_MM) continue;
        const a = gfs ? ptypeAt(gfs, lon, lat) : null;
        out[py * S + px] = rrIndex(r, a ? ptypeOf(a) : 'lluvia');
      }
    }
    const body = encodePngIndexed(S, S, out, PNG_PALETTE);
    this.tiles.set(key, body);
    this.tileBytes += body.length;
    for (const [k, v] of this.tiles) {
      if (this.tileBytes <= MAX_TILE_BYTES) break;
      this.tiles.delete(k);
      this.tileBytes -= v.length;
    }
    return { status: 200, body, partial: !cells || cells.partial };
  }

  /** Versión de la curva: va en la dirección de las teselas para que el navegador no use una vieja. */
  get curveVersion() {
    return this.version;
  }
}
