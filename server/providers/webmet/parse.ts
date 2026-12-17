/**
 * Interpretación de las respuestas de la API de WebMet (OHMC). Funciones puras, probadas con
 * respuestas reales en server/test/fixtures/webmet/. Ver docs/fuentes-webmet.md.
 */
import type { RadarFrame, RadarLegend, RadarSite, StormCore } from '../../../shared/radar.ts';

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

/** Las listas de la API pueden venir como arreglo o envueltas ({radars}, {items}…): no sabemos todas las formas. */
export function asList(json: unknown, ...keys: string[]): any[] {
  if (Array.isArray(json)) return json;
  if (json && typeof json === 'object') {
    for (const k of [...keys, 'items', 'results', 'data']) {
      const v = (json as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v;
    }
  }
  return [];
}

/** GET /radars?active_only=true → radares. Se descartan los que no traen ubicación válida. */
export function parseRadars(json: unknown): RadarSite[] {
  const out: RadarSite[] = [];
  for (const r of asList(json, 'radars')) {
    const code = str(r?.code);
    const lat = num(r?.center_lat);
    const lon = num(r?.center_long);
    if (!code || lat === null || lon === null || r?.is_active === false) continue;
    const rangeKm = num(r?.img_radio) ?? 240;
    const e = r?.extent ?? {};
    const ext = [num(e.lon_min), num(e.lat_min), num(e.lon_max), num(e.lat_max)];
    out.push({
      code,
      name: str(r?.title)?.trim() ?? code,
      lat,
      lon,
      rangeKm,
      extent: ext.every((v) => v !== null) ? (ext as [number, number, number, number]) : boxAround(lat, lon, rangeKm),
    });
  }
  return out;
}

/** Caja lat/lon simple de ±km alrededor de un punto (igual que el `extent` de WebMet). */
export function boxAround(lat: number, lon: number, km: number): [number, number, number, number] {
  const dLat = km / 111.32;
  const dLon = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

/** Más allá de esto, un barrido es de vigilancia (largo alcance, poco detalle) y no se usa. Hipótesis: ver el doc. */
export const MAX_COVERAGE_M = 300_000;

/** Parámetros de color con que el proveedor pinta el barrido (para pedir teselas y armar la leyenda). */
export interface CogStyle {
  colormap: string;
  vmin: number;
  vmax: number;
}

export interface ParsedCog {
  frame: RadarFrame;
  style: CogStyle | null;
}

/**
 * Un registro de /cogs o /cogs/latest → barrido normalizado. null si le falta algo indispensable.
 * `long`: se pidieron barridos de largo alcance (vigilancia); si no, los de más de MAX_COVERAGE_M se descartan.
 */
export function parseCog(c: any, long = false): ParsedCog | null {
  const id = num(c?.id);
  const radar = str(c?.radar_code);
  const t = Date.parse(str(c?.observation_time) ?? '');
  const b = c?.bbox ?? {};
  const bbox = [num(b.min_lon), num(b.min_lat), num(b.max_lon), num(b.max_lat)];
  if (id === null || !radar || !Number.isFinite(t) || bbox.some((v) => v === null)) return null;
  const cov = num(c?.radar_coverage_m);
  if (cov !== null && (long ? cov <= MAX_COVERAGE_M : cov > MAX_COVERAGE_M)) return null;
  const colormap = str(c?.cog_cmap);
  const vmin = num(c?.cog_vmin);
  const vmax = num(c?.cog_vmax);
  return {
    frame: {
      id,
      radar,
      time: new Date(t).toISOString(),
      bbox: bbox as [number, number, number, number],
      min: num(c?.data_min),
      max: num(c?.data_max),
      vol: str(c?.vol_nr),
      rangeKm: cov !== null ? Math.round(cov / 100) / 10 : null,
    },
    style: colormap && vmin !== null && vmax !== null && vmax > vmin ? { colormap, vmin, vmax } : null,
  };
}

/** GET /cogs?… (lista) o /cogs/latest (un objeto). */
export function parseCogs(json: unknown, long = false): ParsedCog[] {
  const list = json && !Array.isArray(json) && typeof json === 'object' && 'id' in json ? [json] : asList(json, 'cogs', 'frames');
  return list.map((c) => parseCog(c, long)).filter((c): c is ParsedCog => c !== null);
}

/** GET /colormap/info/{producto}?colormap=… → tabla de colores. */
export function parseColormap(json: any, style: CogStyle): RadarLegend | null {
  const colors = Array.isArray(json?.colors) ? json.colors.map((c: unknown) => String(c).trim().toLowerCase()) : [];
  if (colors.length < 2 || !colors.every((c: string) => /^#[0-9a-f]{6}$/.test(c))) return null;
  // Los colores se reparten sobre la escala con que Nubento pide las teselas (`style`, explícita en cada pedido),
  // que puede no ser la de esta respuesta: así la leyenda y las teselas coinciden siempre.
  return { colormap: style.colormap, vmin: style.vmin, vmax: style.vmax, colors };
}

/** Plantilla de teselas del proveedor para un barrido, con su paleta explícita. */
export function upstreamTileUrl(base: string, id: number, z: number, x: number, y: number, style: CogStyle): string {
  const q = new URLSearchParams({ colormap: style.colormap, vmin: String(style.vmin), vmax: String(style.vmax) });
  return `${base}/tiles/${id}/${z}/${x}/${y}.png?${q}`;
}

/** GET /tops-cores?time_from&time_to&radar_codes → registros disponibles (id, radar, hora). */
export function parseTopsList(json: unknown): { id: number; radar: string; time: string; strategy: string | null; vol: string | null }[] {
  const out: { id: number; radar: string; time: string; strategy: string | null; vol: string | null }[] = [];
  for (const r of asList(json, 'records', 'tops_cores')) {
    const id = num(r?.id);
    const radar = str(r?.radar_code);
    const t = str(r?.observation_time);
    if (id === null || !radar || !t || Number.isNaN(Date.parse(t))) continue;
    if (r?.status && r.status !== 'available') continue;
    out.push({ id, radar, time: new Date(Date.parse(t)).toISOString(), strategy: str(r?.strategy), vol: str(r?.vol_nr) });
  }
  return out;
}

/**
 * GET /tops-cores/{id}/features → núcleos con su tope. El GeoJSON trae puntos «core» (intensity_dbz), polígonos
 * «blob» (max_dbz; su primer vértice es el punto del núcleo) y puntos «top» (altitude_m, dbz, parent_core_dbz).
 * Cada tope se asigna a un núcleo: el más cercano entre los de la misma intensidad (parent_core_dbz), y si no
 * hay, el más cercano (como el visor de WebMet). Cada tope se usa una sola vez.
 */
/** Punto dentro de un polígono (regla par-impar). */
function inside(ring: [number, number][], [x, y]: [number, number]): boolean {
  let o = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) o = !o;
  }
  return o;
}

export function parseTopsFeatures(json: unknown): StormCore[] {
  const fs = asList(json, 'features');
  const pt = (f: any): [number, number] | null => {
    const c = f?.geometry?.coordinates;
    return Array.isArray(c) && num(c[0]) !== null && num(c[1]) !== null ? [Number(c[0]), Number(c[1])] : null;
  };
  const cores: StormCore[] = [];
  const blobs: { p: [number, number]; max: number | null; ring: [number, number][]; used: boolean }[] = [];
  const tops: { p: [number, number]; alt: number | null; dbz: number | null; parent: number | null; used: boolean }[] = [];
  for (const f of fs) {
    const t = f?.properties?.type;
    if (t === 'core') {
      const p = pt(f);
      const dbz = num(f.properties.intensity_dbz);
      if (p && dbz !== null) cores.push({ lon: p[0], lat: p[1], dbz, maxDbz: null, topM: null, topDbz: null });
    } else if (t === 'blob') {
      const ring = f?.geometry?.coordinates?.[0];
      if (Array.isArray(ring) && Array.isArray(ring[0])) {
        const pts = ring
          .filter((c: unknown) => Array.isArray(c) && num(c[0]) !== null && num(c[1]) !== null)
          .slice(0, 200)
          .map((c: number[]): [number, number] => [Math.round(Number(c[0]) * 1e4) / 1e4, Math.round(Number(c[1]) * 1e4) / 1e4]);
        blobs.push({ p: [Number(ring[0][0]), Number(ring[0][1])], max: num(f.properties.max_dbz), ring: pts, used: false });
      }
    } else if (t === 'top') {
      const p = pt(f);
      if (p) tops.push({ p, alt: num(f.properties.altitude_m), dbz: num(f.properties.dbz), parent: num(f.properties.parent_core_dbz), used: false });
    }
  }
  const d2 = (a: [number, number], b: [number, number]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  for (const c of cores) {
    const here: [number, number] = [c.lon, c.lat];
    // Su contorno: el que lo tiene como vértice o lo contiene (el primer vértice no siempre es el núcleo).
    const blob =
      blobs.find((b) => !b.used && b.ring.some((v) => d2(v, here) < 1e-8)) ??
      blobs.find((b) => !b.used && inside(b.ring, here)) ??
      // Sobre el borde: el contorno con un vértice a menos de ~2 km.
      blobs
        .filter((b) => !b.used)
        .map((b) => ({ b, d: Math.min(...b.ring.map((v) => d2(v, here))) }))
        .filter((x) => x.d < 4e-4)
        .sort((a, b) => a.d - b.d)[0]?.b;
    if (blob) {
      blob.used = true;
      c.maxDbz = blob.max;
      if (blob.ring.length >= 3) c.ring = blob.ring;
    }
    const pick = (ok: (t: (typeof tops)[number]) => boolean) =>
      tops.filter((t) => !t.used && ok(t)).reduce<(typeof tops)[number] | null>((b, t) => (!b || d2(t.p, here) < d2(b.p, here) ? t : b), null);
    // Un tope a más de ~30 km no es de este núcleo.
    const top = pick((t) => t.parent === c.dbz && d2(t.p, here) < 0.08) ?? pick((t) => d2(t.p, here) < 0.08);
    if (top) {
      top.used = true;
      c.topM = top.alt;
      c.topDbz = top.dbz;
    }
  }
  return cores;
}
