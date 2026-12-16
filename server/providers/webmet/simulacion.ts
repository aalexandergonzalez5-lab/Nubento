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
const load = (f: string) => JSON.parse(readFileSync(join(FX, f), 'utf8'));
const radarsJson = load('radars-pegado.json');
const RADARS: { code: string; center_lat: number; center_long: number }[] = radarsJson.radars;
/** Paletas reales de WebMet (las mismas que pide Nubento para cada producto). */
const COLORMAPS: Record<string, unknown> = {
  OHMC_dBZ: load('colormap-COLMAX-OHMC_dBZ-real.json'),
  OHMC_VRAD: load('colormap-VRADo-OHMC_VRAD-real.json'),
  grc_zdr: load('colormap-ZDR-grc_zdr-real.json'),
  grc_th: load('colormap-info-DBZH-grc_th-pegado.json'),
  grc_rain: load('colormap-COLMAX-grc_rain-real.json'),
  grc_vrad: load('colormap-VRADo-grc_vrad-real.json'),
};
const rgb = (c: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
const PALETTES = new Map(Object.entries(COLORMAPS).map(([k, v]) => [k, ((v as { colors: string[] }).colors).map(rgb)]));

/** Claves de WebMet simuladas; el índice va dentro del id del barrido. */
const KEYS = ['COLMAX', 'COLMAXo', 'DBZH', 'DBZHo', 'VRADo', 'ZDR', 'ZDRo'];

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

/** id = (producto · 100 + radar + 1) · 10^7 + minuto desde 2026: no hace falta guardar estado. */
const cogId = (k: number, idx: number, t: number) => (k * 100 + idx + 1) * 10_000_000 + Math.round((t - EPOCH) / 60_000);
const decodeId = (id: number) => {
  const head = Math.floor(id / 10_000_000);
  return { key: KEYS[Math.floor(head / 100)], idx: (head % 100) - 1, t: EPOCH + (id % 10_000_000) * 60_000 };
};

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

/** Viento simulado (m/s hacia el este y el norte): lleva las tormentas hacia el noreste. */
const WIND = { u: 14, v: 6 };
const rangeKm = (key: string) => (key.startsWith('VRAD') ? 116.58 : COVERAGE_KM);

/**
 * Valor simulado de un producto en un punto, o null si no hay eco. Imita lo básico de cada variable:
 * velocidad = viento proyectado sobre el haz (positivo se aleja); ZDR crece con la lluvia y baja con granizo.
 * Las versiones "sin filtrar" (clave terminada en "o") suman ecos débiles y ruido cerca del radar.
 */
export function simulatedValue(key: string, lat: number, lon: number, t: number, r: { center_lat: number; center_long: number }): number | null {
  const raw = key.endsWith('o');
  const base = raw ? key.slice(0, -1) : key;
  let dbz = simulatedDbz(lat, lon, t) + (base === 'COLMAX' ? 3 : 0);
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const dx = (lon - r.center_long) * kx;
  const dy = (lat - r.center_lat) * 111.32;
  const d = Math.hypot(dx, dy) || 1;
  if (raw && d < 60 && noise(dx * 3 + 7, dy * 3) > 0.9) dbz = Math.max(dbz, 5 + noise(dx, dy * 2) * 30); // ecos de terreno
  if (dbz < (raw ? MIN_DBZ - 12 : MIN_DBZ)) return null;
  if (base === 'VRAD') return (WIND.u * dx + WIND.v * dy) / d + (noise(dx * 2, dy * 2) - 0.5) * 3;
  if (base === 'ZDR') {
    if (dbz > 56) return 0.3 + noise(dx, dy) * 0.6; // granizo: casi esférico
    return Math.min(4.5, Math.max(0, (dbz - 15) / 9)) + (noise(dx * 2, dy) - 0.5) * (raw ? 2.5 : 0.8);
  }
  return dbz;
}

function cogsFor(code: string, key: string, start: number, end: number) {
  const idx = radarIndex(code);
  const k = KEYS.indexOf(key);
  if (idx < 0 || k < 0) return [];
  const r = RADARS[idx];
  const off = offsetMin(code) * 60_000;
  const step = SCAN_MIN * 60_000;
  const last = Math.floor((end - DELAY_MIN * 60_000 - off) / step) * step + off;
  const out = [];
  for (let t = last; t >= start; t -= step) {
    // Mínimo y máximo aproximados dentro del alcance (muestreo grueso, como dato informativo).
    let max = -Infinity;
    let min = Infinity;
    const R = rangeKm(key);
    for (let dy = -R; dy <= R; dy += R / 11)
      for (let dx = -R; dx <= R; dx += R / 11) {
        const lat = r.center_lat + dy / 111.32;
        const lon = r.center_long + dx / (111.32 * Math.cos((r.center_lat * Math.PI) / 180));
        const v = simulatedValue(key, lat, lon, t, r);
        if (v === null) continue;
        max = Math.max(max, v);
        min = Math.min(min, v);
      }
    // Caja que envuelve el círculo de alcance completo (en el sur el círculo se ensancha en longitud).
    const ring = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * 2 * Math.PI;
      const lat = r.center_lat + (R * Math.cos(a)) / 111.32;
      return [r.center_long + (R * Math.sin(a)) / (111.32 * Math.cos((lat * Math.PI) / 180)), lat];
    });
    const [w, s, e, n] = [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))];
    out.push({
      id: cogId(k, idx, t),
      radar_code: code,
      product_key: key,
      observation_time: new Date(t).toISOString(),
      data_min: Number.isFinite(min) ? Math.round(min * 10) / 10 : null,
      data_max: Number.isFinite(max) ? Math.round(max * 10) / 10 : null,
      bbox: { min_lon: w, min_lat: s, max_lon: e, max_lat: n },
      cog_cmap: 'grc_th',
      cog_vmin: -20,
      cog_vmax: 70,
      strategy: '0315',
      vol_nr: key.startsWith('VRAD') ? '02' : '01',
      radar_coverage_m: R * 1000,
    });
  }
  return out;
}

function renderTile(id: number, z: number, x: number, y: number, style: CogStyle): Buffer | null {
  const { key, idx, t } = decodeId(id);
  const r = RADARS[idx];
  const palette = PALETTES.get(style.colormap);
  if (!r || !key || !palette) return null;
  const R = rangeKm(key);
  const size = 256;
  const px = new Uint8Array(size * size * 4);
  const n = 2 ** z;
  for (let j = 0; j < size; j++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (j + 0.5) / size)) / n))) * 180) / Math.PI;
    for (let i = 0; i < size; i++) {
      const lon = ((x + (i + 0.5) / size) / n) * 360 - 180;
      if (distKm(lat, lon, r.center_lat, r.center_long) > R) continue;
      const v = simulatedValue(key, lat, lon, t, r);
      // Como en las teselas reales: por debajo de vmin no se pinta.
      if (v === null || v < style.vmin) continue;
      const f = Math.min(1, (v - style.vmin) / (style.vmax - style.vmin));
      const [cr, cg, cb] = palette[Math.round(f * (palette.length - 1))];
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
      if (u.pathname.startsWith('/colormap/info/')) {
        const c = COLORMAPS[u.searchParams.get('colormap') ?? ''];
        if (!c) throw new Error('simulación: paleta no simulada');
        return c;
      }
      if (u.pathname === '/cogs') {
        const end = Date.parse(u.searchParams.get('end_time') ?? '') || now();
        const start = Date.parse(u.searchParams.get('start_time') ?? '') || end - 100 * 60_000;
        // Solo responde a la estrategia de los RMA: igual que WebMet, los AR no tienen barridos con 0315.
        const code = u.searchParams.get('radar_code') ?? '';
        const strategy = u.searchParams.get('strategy');
        const own = code.startsWith('AR') ? '1000' : '0315';
        if (strategy && strategy !== own) return { cogs: [], count: 0 };
        const key = u.searchParams.get('product_key') ?? 'DBZH';
        if (code.startsWith('AR') && key.startsWith('ZDR')) return { cogs: [], count: 0 }; // los AR no publican ZDR
        return { cogs: cogsFor(code, key, start, end), count: 0 };
      }
      throw new Error(`simulación: ruta no simulada ${u.pathname}`);
    },
    async tile(id, z, x, y, style) {
      const body = renderTile(id, z, x, y, style);
      return body ? { status: 200, body } : { status: 404, body: null };
    },
  };
}
