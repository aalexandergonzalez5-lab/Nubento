/**
 * Índices de estabilidad del GOES-19 (shared/inestabilidad.ts): producto ABI-L2-DSIF de NOAA (~3 MB cada 10 min).
 * Se baja solo mientras alguien lo mira y se guarda la imagen más nueva. Se lee en el proceso aparte (abi-proc.ts).
 */
import { CAPE_STOPS, capeColor, type DsiInfo } from '../../../shared/inestabilidad.ts';
import type { SourceStatus } from '../../../shared/warnings.ts';
import { DSI_GRID } from './abi.ts';
import { ABI_BUCKET, frameId, type AbiReader } from './index.ts';
import { encodePngIndexed } from '../webmet/png.ts';
import { errorText, fileTimes, listKeys, type GlmUpstream } from '../glm/index.ts';

const PRODUCT = 'ABI-L2-DSIF';
const MIN_REFRESH_MS = 60_000;
const MAX_TILE_BYTES = 4 * 1024 * 1024;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function dsiPrefix(ms: number): string {
  const d = new Date(ms);
  const doy = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
  return `${PRODUCT}/${d.getUTCFullYear()}/${pad(doy, 3)}/${pad(d.getUTCHours())}/OR_${PRODUCT}-M6`;
}

/** Paleta: índice 0 transparente; 1–64 el CAPE de 100 a 4000+ J/kg. */
const STEPS = 64;
const CAPE_TOP = CAPE_STOPS[CAPE_STOPS.length - 1][0];
const PAL = (() => {
  const p = new Uint8Array((STEPS + 1) * 4);
  for (let i = 1; i <= STEPS; i++) p.set(capeColor(CAPE_STOPS[0][0] + ((i - 1) / (STEPS - 1)) * (CAPE_TOP - CAPE_STOPS[0][0])), i * 4);
  return p;
})();

export class SatDsi {
  private up: GlmUpstream;
  private read: AbiReader;
  private id: string | null = null;
  private time = 0;
  private cape: Float32Array | null = null;
  private li: Float32Array | null = null;
  private lastRefresh = 0;
  private inflight: Promise<void> | null = null;
  private tiles = new Map<string, Buffer>();
  private tileBytes = 0;
  status: SourceStatus = {
    id: 'goes-dsi',
    label: 'NOAA GOES-19 · Índices de estabilidad (DSI)',
    url: `${ABI_BUCKET}/index.html#${PRODUCT}/`,
    ok: false,
    lastSuccess: null,
    lastAttempt: null,
    error: null,
    items: 0,
    note: 'Solo con cielo despejado',
  };

  constructor(up: GlmUpstream, read: AbiReader) {
    this.up = up;
    this.read = read;
  }

  /** Busca un archivo nuevo (como mucho cada 60 s) y lo baja si cambió. */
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
      const prefixes = [...new Set([0, 1].map((h) => dsiPrefix(now - h * 3600_000)))];
      const lists = await Promise.all(prefixes.map((p) => this.up.text(`${ABI_BUCKET}/?list-type=2&prefix=${p}`)));
      const keys = [...new Set(lists.flatMap(listKeys))].filter((k) => fileTimes(k)).sort((a, b) => fileTimes(b)!.start - fileTimes(a)!.start);
      if (!keys.length) throw new Error('NOAA no publicó índices de estabilidad en las últimas 2 h');
      const id = frameId(keys[0]);
      if (id !== this.id) {
        const b = await this.read(`${ABI_BUCKET}/${keys[0]}`, fileTimes(keys[0])!.start);
        const f = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
        const n = DSI_GRID.W * DSI_GRID.H;
        if (f.length !== 2 * n) throw new Error('archivo de estabilidad con otro tamaño');
        this.cape = f.slice(0, n);
        this.li = f.slice(n);
        this.id = id;
        this.time = fileTimes(keys[0])!.start;
        this.tiles.clear();
        this.tileBytes = 0;
      }
      this.status.ok = true;
      this.status.error = null;
      this.status.items = 1;
      this.status.lastSuccess = new Date().toISOString();
    } catch (e) {
      this.status.ok = false;
      this.status.error = errorText(e);
    }
  }

  info(): DsiInfo {
    return { generatedAt: new Date().toISOString(), id: this.id, time: this.id ? new Date(this.time).toISOString() : null, status: this.status };
  }

  /** CAPE (J/kg) y LI (K) en un punto; null sin dato (nubes) o fuera de la zona. */
  value(lon: number, lat: number): { cape: number; li: number; id: string; time: string } | null {
    if (!this.cape || !this.li || !this.id) return null;
    const g = DSI_GRID;
    const i = Math.floor((lon - g.w) / g.step), j = Math.floor((g.n - lat) / g.step);
    if (i < 0 || j < 0 || i >= g.W || j >= g.H) return null;
    const k = j * g.W + i;
    if (!Number.isFinite(this.cape[k]) || !Number.isFinite(this.li[k])) return null;
    return { cape: Math.round(this.cape[k]), li: Math.round(this.li[k] * 10) / 10, id: this.id, time: new Date(this.time).toISOString() };
  }

  /** Tesela PNG del CAPE (celdas de 10 km tal cual, sin suavizar). 404: no es la imagen guardada; 204: fuera. */
  tile(id: string, z: number, x: number, y: number): { status: number; body: Buffer | null } {
    if (!this.cape || id !== this.id) return { status: 404, body: null };
    const key = `${z}/${x}/${y}`;
    const hit = this.tiles.get(key);
    if (hit) return { status: 200, body: hit };
    const S = 256, n = 2 ** z, g = DSI_GRID;
    const lon0 = (x / n) * 360 - 180, lon1 = ((x + 1) / n) * 360 - 180;
    const latOf = (py: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / S)) / n))) * 180) / Math.PI;
    if (lon1 < g.w || lon0 > g.e || latOf(S) > g.n || latOf(0) < g.s) return { status: 204, body: null };
    const out = new Uint8Array(S * S);
    for (let py = 0; py < S; py++) {
      const j = Math.floor((g.n - latOf(py + 0.5)) / g.step);
      if (j < 0 || j >= g.H) continue;
      for (let px = 0; px < S; px++) {
        const i = Math.floor((lon0 + ((px + 0.5) / S) * (lon1 - lon0) - g.w) / g.step);
        if (i < 0 || i >= g.W) continue;
        const c = this.cape[j * g.W + i];
        if (!(c >= CAPE_STOPS[0][0])) continue;
        out[py * S + px] = 1 + Math.round(Math.min(1, (c - CAPE_STOPS[0][0]) / (CAPE_TOP - CAPE_STOPS[0][0])) * (STEPS - 1));
      }
    }
    const body = encodePngIndexed(S, S, out, PAL);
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
