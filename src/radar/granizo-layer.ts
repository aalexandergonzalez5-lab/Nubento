/**
 * Íconos de granizo: uno por núcleo con señal (HDR > 0), con su intensidad. Al alejar el mapa los píxeles de la
 * señal se pierden (son de pocos km); el ícono la mantiene a la vista, como las marcas de granizo de las apps de
 * radar. Se calcula en el navegador con los mismos valores del mosaico (protocolo.ts → mosaicValues).
 *
 * Estimado: el ícono marca dónde el radar ve la firma del granizo en el barrido más bajo; no es probabilidad
 * ni tamaño (ver derivados.ts).
 */
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { RadarFrame } from '../../shared/radar.ts';
import type { Bounds } from './logic.ts';
import { dropNear, findCells, type Grid } from './nowcast.ts';
import { mosaicValues } from './protocolo.ts';
import { tileOf } from './recolor.ts';

const SRC = 'nb-hail';
const L_ICON = 'nb-hail-icon';
const LAYERS = [L_ICON];
const MAX_TILES = 16;

export type HailClass = 'debil' | 'moderada' | 'fuerte';
export const HAIL_CLASS: Record<HailClass, { color: string; label: string; min: number }> = {
  debil: { color: '#84cc16', label: 'débil', min: 0 },
  moderada: { color: '#f97316', label: 'moderada', min: 10 },
  fuerte: { color: '#c026d3', label: 'fuerte', min: 21 },
};
export const hailClass = (h: number): HailClass => (h >= 21 ? 'fuerte' : h >= 10 ? 'moderada' : 'debil');

export interface HailMark {
  lon: number;
  lat: number;
  /** HDR máximo del núcleo (dB). */
  max: number;
  /** Superficie con señal (km², aproximada). */
  km2: number;
}

/** Ícono: piedra de granizo (círculo del color de la clase con borde blanco y tres «piedritas»). */
function hailIcon(color: string, size: number): ImageData {
  const s = size * 2;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const r = s / 2 - 3;
  g.beginPath();
  g.arc(s / 2, s / 2, r, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = '#ffffff';
  g.stroke();
  g.fillStyle = '#ffffff';
  for (const [dx, dy, k] of [[-0.3, 0.12, 0.22], [0.28, 0.18, 0.18], [0, -0.28, 0.2]])
    g.beginPath(), g.arc(s / 2 + dx * r, s / 2 + dy * r, k * r, 0, Math.PI * 2), g.fill();
  return g.getImageData(0, 0, s, s);
}

/** Píxel global (a zoom z, teselas de `ts` px) → lon/lat. */
function lonLat(px: number, py: number, z: number, ts: number): [number, number] {
  const n = ts * 2 ** z;
  return [(px / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / n))) * 180) / Math.PI];
}

export class HailMarks {
  private map: MlMap;
  private key = '';
  private run = 0;
  private visible = false;
  marks: HailMark[] = [];

  constructor(map: MlMap) {
    this.map = map;
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson() });
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    for (const [k, v] of Object.entries(HAIL_CLASS)) {
      const id = `nb-hail-${k}`;
      if (this.map.hasImage(id)) this.map.removeImage(id);
      this.map.addImage(id, hailIcon(v.color, 22), { pixelRatio: 2 });
    }
    this.map.addLayer(
      {
        id: L_ICON,
        type: 'symbol',
        source: SRC,
        layout: {
          visibility: this.visible ? 'visible' : 'none',
          'icon-image': ['concat', 'nb-hail-', ['get', 'c']] as never,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 4, ['match', ['get', 'c'], 'fuerte', 0.85, 'moderada', 0.72, 0.6], 8, ['match', ['get', 'c'], 'fuerte', 1.15, 'moderada', 1, 0.85]] as never,
          'icon-allow-overlap': true,
          'symbol-sort-key': ['-', 0, ['get', 'max']] as never,
          'text-field': ['step', ['zoom'], '', 6, ['get', 't']] as never,
          'text-size': 11,
          'text-offset': [0, 1.35],
          'text-anchor': 'top',
          'text-font': ['Noto Sans Bold'],
          'text-optional': true,
        },
        paint: { 'text-color': dark ? '#f8fafc' : '#111827', 'text-halo-color': dark ? '#0f172a' : '#ffffff', 'text-halo-width': 1.5 },
      },
      beforeId,
    );
  }

  setVisible(on: boolean) {
    this.visible = on;
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  private geojson() {
    return {
      type: 'FeatureCollection' as const,
      features: this.marks.map((m) => ({
        type: 'Feature' as const,
        properties: { c: hailClass(m.max), max: m.max, t: `+${Math.round(m.max)} dB` },
        geometry: { type: 'Point' as const, coordinates: [m.lon, m.lat] },
      })),
    };
  }

  clear() {
    this.marks = [];
    this.key = '';
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  /** Núcleo con señal más cercano a un punto (a menos de ~`km`), para la lectura del punto. */
  near(lon: number, lat: number, km = 15): HailMark | null {
    let best: HailMark | null = null;
    let bd = km;
    for (const m of this.marks) {
      const d = Math.hypot((m.lon - lon) * 111 * Math.cos((lat * Math.PI) / 180), (m.lat - lat) * 111);
      if (d < bd) (bd = d), (best = m);
    }
    return best;
  }

  /** Busca los núcleos en la vista para los barridos `frames` (granizo). Devuelve true si cambió algo. */
  async update(product: string, frames: RadarFrame[], view: Bounds, mapZoom: number): Promise<boolean> {
    if (!frames.length) {
      const had = this.marks.length > 0;
      this.clear();
      return had;
    }
    const bb = frames.map((f) => f.bbox);
    const area: Bounds = [
      Math.max(view[0], Math.min(...bb.map((b) => b[0]))), Math.max(view[1], Math.min(...bb.map((b) => b[1]))),
      Math.min(view[2], Math.max(...bb.map((b) => b[2]))), Math.min(view[3], Math.max(...bb.map((b) => b[3]))),
    ];
    if (area[0] >= area[2] || area[1] >= area[3]) {
      const had = this.marks.length > 0;
      this.clear();
      return had;
    }
    // Grilla lo más fina posible (los núcleos son de pocos km) sin pasar de 16 teselas.
    let z = Math.max(4, Math.min(7, Math.floor(mapZoom)));
    let t0 = tileOf(area[0], area[3], z), t1 = tileOf(area[2], area[1], z);
    while (z > 4 && (t1.x - t0.x + 1) * (t1.y - t0.y + 1) > MAX_TILES) {
      z--;
      t0 = tileOf(area[0], area[3], z);
      t1 = tileOf(area[2], area[1], z);
    }
    const ids = frames.map((f) => f.id);
    const key = `${product}|${ids.join(',')}|${z}|${t0.x},${t0.y},${t1.x},${t1.y}`;
    if (key === this.key) return false;
    const run = ++this.run;
    const nx = t1.x - t0.x + 1, ny = t1.y - t0.y + 1;
    const tiles: [number, number][] = [];
    for (let y = t0.y; y <= t1.y; y++) for (let x = t0.x; x <= t1.x; x++) tiles.push([x, y]);
    const parts = await Promise.all(tiles.map(([x, y]) => mosaicValues(product, ids, z, x, y)));
    if (run !== this.run) return false;
    const ts = parts.find((t) => t)?.w;
    this.key = key;
    if (!ts) {
      this.clear();
      this.key = key;
      return true;
    }
    const w = nx * ts, h = ny * ts;
    const g: Grid = { v: new Float32Array(w * h).fill(NaN), w, h };
    parts.forEach((p, i) => {
      if (!p || p.w !== ts || p.h !== ts) return;
      const ox = (i % nx) * ts, oy = Math.floor(i / nx) * ts;
      for (let y = 0; y < ts; y++) g.v.set(p.v.subarray(y * ts, (y + 1) * ts), (oy + y) * w + ox);
    });
    const midLat = (area[1] + area[3]) / 2;
    const kmPx = (40075 * Math.cos((midLat * Math.PI) / 180)) / (ts * 2 ** z);
    // Señal de al menos ~2 km² (un píxel suelto suele ser ruido de ZDR); al menos un píxel si la grilla es gruesa.
    // Un píxel suelto con señal débil casi siempre es ruido del ZDR: se pide más de un píxel o señal moderada.
    const minPx = Math.max(1, Math.round(2 / kmPx ** 2));
    const found = findCells(g, 0, minPx).filter((c) => c.area > minPx || c.max >= 10);
    // Uno por tormenta: a menos de ~15 km (o 18 px de grilla al alejar) se quedan con el más intenso.
    const cells = dropNear(found, Math.max(15 / kmPx, 18)).slice(0, 40);
    this.marks = cells.map((c) => {
      const [lon, lat] = lonLat(t0.x * ts + c.cx + 0.5, t0.y * ts + c.cy + 0.5, z, ts);
      return { lon, lat, max: c.max, km2: c.area * kmPx * kmPx };
    });
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
    return true;
  }
}
