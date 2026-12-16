/**
 * SIMULACIÓN de radar para desarrollo (NUBENTO_RADAR=simulacion). Imita las respuestas de WebMet con
 * tormentas INVENTADAS que se desplazan, para probar la interfaz sin acceso a la API real.
 * La UI lo indica siempre; nunca activarlo en producción.
 *
 * Usa la lista real de radares y la paleta real (fixtures copiadas de WebMet).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Upstream } from './index.ts';
import type { CogStyle } from './parse.ts';
import { encodePngRgba } from './png.ts';

const FX = join(import.meta.dirname, '../../test/fixtures/webmet');
const radarsJson = JSON.parse(readFileSync(join(FX, 'radars-pegado.json'), 'utf8'));
const colormapJson = JSON.parse(readFileSync(join(FX, 'colormap-info-DBZH-grc_th-pegado.json'), 'utf8'));
const RADARS: { code: string; center_lat: number; center_long: number }[] = radarsJson.radars;
const PALETTE: [number, number, number][] = (colormapJson.colors as string[]).map((c) => [
  parseInt(c.slice(1, 3), 16),
  parseInt(c.slice(3, 5), 16),
  parseInt(c.slice(5, 7), 16),
]);

const COVERAGE_KM = 236.16;
const SCAN_MIN = 10;
const DELAY_MIN = 6; // demora simulada entre la observación y la publicación
const EPOCH = Date.UTC(2026, 0, 1);
const CYCLE_MS = 3 * 3600_000; // las tormentas recorren su camino y vuelven a empezar cada 3 h
const MIN_DBZ = 11; // como en los barridos reales: por debajo no hay dato

/** Celdas de tormenta inventadas (posición al inicio del ciclo, velocidad en km/h hacia el este y el norte). */
const CELLS = [
  { lat: -37.2, lon: -66.2, ve: 42, vn: 18, r: 22, peak: 61 }, // celda fuerte, La Pampa
  { lat: -37.0, lon: -65.6, ve: 42, vn: 18, r: 45, peak: 38 }, // lluvia que la acompaña
  { lat: -38.4, lon: -63.6, ve: 38, vn: 14, r: 16, peak: 52 },
  { lat: -36.3, lon: -63.9, ve: 45, vn: 20, r: 30, peak: 44 },
  { lat: -38.9, lon: -64.8, ve: 30, vn: 22, r: 70, peak: 28 }, // banda débil
];

const radarIndex = (code: string) => RADARS.findIndex((r) => r.code === code);
const offsetMin = (code: string) => [...code].reduce((a, c) => a + c.charCodeAt(0), 0) % SCAN_MIN;

/** id = índice de radar · 10^7 + minuto desde 2026: no hace falta guardar estado. */
const cogId = (idx: number, t: number) => (idx + 1) * 10_000_000 + Math.round((t - EPOCH) / 60_000);
const decodeId = (id: number) => ({ idx: Math.floor(id / 10_000_000) - 1, t: EPOCH + (id % 10_000_000) * 60_000 });

/** Ruido determinístico en una grilla de ~1 km: imita el aspecto granulado del radar. */
function noise(xKm: number, yKm: number): number {
  const h = Math.sin(Math.floor(xKm) * 12.9898 + Math.floor(yKm) * 78.233) * 43758.5453;
  return h - Math.floor(h);
}

export function simulatedDbz(lat: number, lon: number, t: number): number {
  const phaseH = (((t - EPOCH) % CYCLE_MS) + CYCLE_MS) % CYCLE_MS / 3600_000;
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  let best = -Infinity;
  for (const c of CELLS) {
    const clat = c.lat + (c.vn * phaseH) / 111.32;
    const clon = c.lon + (c.ve * phaseH) / kx;
    const dx = (lon - clon) * kx;
    const dy = (lat - clat) * 111.32;
    // Algo alargada en la dirección de avance, como muchas tormentas reales.
    const d2 = (dx * dx) / (c.r * 1.3) ** 2 + (dy * dy) / c.r ** 2;
    const v = c.peak * Math.exp(-d2);
    if (v > best) best = v;
  }
  const xKm = lon * kx;
  const yKm = lat * 111.32;
  return best + (noise(xKm, yKm) - 0.5) * 7;
}

function distKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

function cogsFor(code: string, start: number, end: number) {
  const idx = radarIndex(code);
  if (idx < 0) return [];
  const r = RADARS[idx];
  const off = offsetMin(code) * 60_000;
  const step = SCAN_MIN * 60_000;
  const last = Math.floor((end - DELAY_MIN * 60_000 - off) / step) * step + off;
  const out = [];
  for (let t = last; t >= start; t -= step) {
    // dBZ máximo aproximado dentro del alcance (muestreo grueso, como dato informativo).
    let max = -Infinity;
    for (let dy = -220; dy <= 220; dy += 20)
      for (let dx = -220; dx <= 220; dx += 20) {
        const lat = r.center_lat + dy / 111.32;
        const lon = r.center_long + dx / (111.32 * Math.cos((r.center_lat * Math.PI) / 180));
        max = Math.max(max, simulatedDbz(lat, lon, t));
      }
    // Caja que envuelve el círculo de alcance completo (en el sur el círculo se ensancha en longitud).
    const ring = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * 2 * Math.PI;
      const lat = r.center_lat + (COVERAGE_KM * Math.cos(a)) / 111.32;
      return [r.center_long + (COVERAGE_KM * Math.sin(a)) / (111.32 * Math.cos((lat * Math.PI) / 180)), lat];
    });
    const [w, s, e, n] = [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))];
    out.push({
      id: cogId(idx, t),
      radar_code: code,
      product_key: 'DBZH',
      observation_time: new Date(t).toISOString(),
      data_min: MIN_DBZ,
      data_max: max >= MIN_DBZ ? Math.round(max * 10) / 10 : null,
      bbox: { min_lon: w, min_lat: s, max_lon: e, max_lat: n },
      cog_cmap: 'grc_th',
      cog_vmin: -20,
      cog_vmax: 70,
      strategy: '0315',
      vol_nr: '01',
      radar_coverage_m: COVERAGE_KM * 1000,
    });
  }
  return out;
}

function renderTile(id: number, z: number, x: number, y: number, style: CogStyle): Buffer | null {
  const { idx, t } = decodeId(id);
  const r = RADARS[idx];
  if (!r) return null;
  const size = 256;
  const px = new Uint8Array(size * size * 4);
  const n = 2 ** z;
  for (let j = 0; j < size; j++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (j + 0.5) / size)) / n))) * 180) / Math.PI;
    for (let i = 0; i < size; i++) {
      const lon = ((x + (i + 0.5) / size) / n) * 360 - 180;
      if (distKm(lat, lon, r.center_lat, r.center_long) > COVERAGE_KM) continue;
      const dbz = simulatedDbz(lat, lon, t);
      if (dbz < MIN_DBZ) continue;
      const f = Math.min(1, Math.max(0, (dbz - style.vmin) / (style.vmax - style.vmin)));
      const [cr, cg, cb] = PALETTE[Math.round(f * (PALETTE.length - 1))];
      const o = (j * size + i) * 4;
      px[o] = cr;
      px[o + 1] = cg;
      px[o + 2] = cb;
      px[o + 3] = 255;
    }
  }
  return encodePngRgba(size, size, px);
}

export function simulatedUpstream(now: () => number = Date.now): Upstream {
  return {
    simulation: true,
    async json(path) {
      const u = new URL(path, 'http://sim');
      if (u.pathname === '/radars') return radarsJson;
      if (u.pathname.startsWith('/colormap/info/')) return colormapJson;
      if (u.pathname === '/cogs') {
        const end = Date.parse(u.searchParams.get('end_time') ?? '') || now();
        const start = Date.parse(u.searchParams.get('start_time') ?? '') || end - 100 * 60_000;
        return { items: cogsFor(u.searchParams.get('radar_code') ?? '', start, end) };
      }
      throw new Error(`simulación: ruta no simulada ${u.pathname}`);
    },
    async tile(id, z, x, y, style) {
      const body = renderTile(id, z, x, y, style);
      return body ? { status: 200, body } : { status: 404, body: null };
    },
  };
}
