/**
 * Interpretación de las respuestas de la API de WebMet (OHMC). Funciones puras, probadas con
 * respuestas reales en server/test/fixtures/webmet/. Ver docs/fuentes-webmet.md.
 */
import type { RadarFrame, RadarLegend, RadarSite } from '../../../shared/radar.ts';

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
