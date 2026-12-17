/**
 * Granizo por tormenta: el contorno de cada núcleo del OHMC, rayado con el color de la probabilidad de granizo
 * (POH) que estima el servidor con el núcleo, el tope (volumen completo, OHMC) y las isotermas del GFS. Sin
 * íconos: una zona sobre la tormenta. Al tocarla, el detalle (POH, MESH aproximado, tope, isoterma de 0 °C).
 * Se ve el volumen que coincide con el barrido que se está mirando (mismo radar y hora, ±90 s).
 */
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { RadarFrame, RadarTopsResponse, StormCore } from '../../shared/radar.ts';

const SRC = 'nb-poh';
const L_FILL = 'nb-poh-fill';
const L_HALO = 'nb-poh-halo';
const L_LINE = 'nb-poh-line';

export interface HailClass {
  min: number;
  color: string;
  label: string;
}

/** Clases de POH que se dibujan (debajo de 30 % no se marca nada). */
export const POH_CLASSES: HailClass[] = [
  { min: 0.3, color: '#facc15', label: '30' },
  { min: 0.5, color: '#f97316', label: '50' },
  { min: 0.7, color: '#dc2626', label: '70' },
  { min: 0.9, color: '#c026d3', label: '90 %' },
];

/**
 * Tamaños de granizo por diámetro (cm), con un objeto de referencia, como en los reportes de granizo (escalas
 * de NOAA y TORRO, con objetos conocidos acá). `min` en cm; debajo de 0,5 cm no se marca nada.
 */
export const HAIL_SIZES: (HailClass & { name: string; ref: string })[] = [
  { min: 0.5, color: '#22c55e', label: '0,5', name: 'chico', ref: 'una arveja' },
  { min: 1, color: '#facc15', label: '1', name: 'mediano', ref: 'una uva' },
  { min: 2, color: '#f97316', label: '2', name: 'grande', ref: 'una nuez' },
  { min: 3, color: '#dc2626', label: '3', name: 'muy grande', ref: 'una pelota de golf' },
  { min: 4.5, color: '#9f1239', label: '4,5', name: 'muy grande', ref: 'un huevo' },
  { min: 6, color: '#c026d3', label: '6', name: 'gigante', ref: 'una pelota de tenis' },
  { min: 8, color: '#6d28d9', label: '8 cm', name: 'gigante', ref: 'un pomelo' },
];

export type HailColorMode = 'poh' | 'mesh';

const classOf = (list: HailClass[], v: number) => list.reduce((k, c, i) => (v >= c.min ? i : k), -1);
const pohClass = (p: number) => classOf(POH_CLASSES, p);
/** Clase de tamaño de un MESH en mm (-1: menos de 0,5 cm). */
export const sizeClass = (mm: number) => classOf(HAIL_SIZES, mm / 10);

export function pohWord(p: number): string {
  return p >= 0.9 ? 'casi seguro' : p >= 0.7 ? 'muy probable' : p >= 0.5 ? 'probable' : p >= 0.3 ? 'posible' : 'poco probable';
}

/** MESH (mm) en palabras: redondeado a medio centímetro (nunca más preciso que eso) y con un objeto de referencia. */
export function meshText(mm: number): string {
  const k = sizeClass(mm);
  if (k < 0) return 'menudo o nada (menos de 0,5 cm)';
  const c = HAIL_SIZES[k];
  const cm = Math.max(0.5, Math.round(mm / 5) / 2).toLocaleString('es-AR');
  return `~${cm} cm · ${c.name}, como ${c.ref}`;
}

export const fmtKm = (m: number) => (m / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** Rayado diagonal del color de la clase (patrón de 12 px, se repite). */
function hatch(color: string): ImageData {
  const s = 24;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.strokeStyle = color;
  g.lineWidth = 4;
  g.globalAlpha = 0.85;
  g.lineCap = 'square';
  for (const o of [-s, 0, s]) {
    g.beginPath();
    g.moveTo(o, s);
    g.lineTo(o + s, 0);
    g.stroke();
  }
  return g.getImageData(0, 0, s, s);
}

type Shown = StormCore & { radar: string; time: string };

export class HailCores {
  private map: MlMap;
  private visible = false;
  private records: RadarTopsResponse['records'] = [];
  private shown: Shown[] = [];
  private query = '';
  private loadedAt = 0;
  private mode: HailColorMode = 'poh';
  gfs: RadarTopsResponse['gfs'] = undefined;

  constructor(map: MlMap) {
    this.map = map;
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson() });
    for (const id of [L_LINE, L_HALO, L_FILL]) if (this.map.getLayer(id)) this.map.removeLayer(id);
    for (const [name, list] of [['poh', POH_CLASSES], ['mesh', HAIL_SIZES]] as const)
      list.forEach((c, i) => {
        const id = `nb-${name}-${i}`;
        if (this.map.hasImage(id)) this.map.removeImage(id);
        this.map.addImage(id, hatch(c.color), { pixelRatio: 2 });
      });
    const vis = this.visible ? 'visible' : 'none';
    const color = ['get', 'c'] as never;
    this.map.addLayer({ id: L_FILL, type: 'fill', source: SRC, layout: { visibility: vis }, paint: { 'fill-pattern': ['get', 'img'] as never } }, beforeId);
    this.map.addLayer(
      { id: L_HALO, type: 'line', source: SRC, layout: { visibility: vis, 'line-join': 'round' }, paint: { 'line-color': dark ? '#0f172a' : '#ffffff', 'line-width': 4.5, 'line-opacity': 0.9 } },
      beforeId,
    );
    this.map.addLayer({ id: L_LINE, type: 'line', source: SRC, layout: { visibility: vis, 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 2 } }, beforeId);
  }

  /** Colorear por probabilidad (POH) o por tamaño (MESH). */
  setMode(mode: HailColorMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  setVisible(on: boolean) {
    this.visible = on;
    for (const id of [L_FILL, L_HALO, L_LINE]) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  /** Baja los núcleos de los radares de la vista (como mucho cada 60 s, o si cambian los radares). */
  async load(radars: string): Promise<boolean> {
    if (!radars) return false;
    if (radars === this.query && Date.now() - this.loadedAt < 60_000) return false;
    this.query = radars;
    this.loadedAt = Date.now();
    try {
      const r = await fetch(`/api/radar/topes?radares=${encodeURIComponent(radars)}`);
      if (!r.ok) return false;
      const j = (await r.json()) as RadarTopsResponse;
      if (radars !== this.query) return false;
      this.records = j.records;
      this.gfs = j.gfs;
      return true;
    } catch {
      return false;
    }
  }

  /** Los núcleos de los volúmenes que coinciden (radar y hora, ±90 s) con los barridos del cuadro. */
  show(frames: RadarFrame[]) {
    const out: Shown[] = [];
    for (const f of frames) {
      const t = Date.parse(f.time);
      const rec = this.records.find((r) => r.radar === f.radar && Math.abs(Date.parse(r.time) - t) <= 90_000);
      if (rec) for (const c of rec.cores) if (c.hail && c.ring) out.push({ ...c, radar: rec.radar, time: rec.time });
    }
    this.shown = out;
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  /** Cuántos núcleos con granizo probable (POH ≥ 30 %) se ven. */
  get count() {
    return this.shown.filter((c) => (c.hail?.poh ?? 0) >= POH_CLASSES[0].min).length;
  }

  private geojson() {
    const mesh = this.mode === 'mesh';
    const list = mesh ? HAIL_SIZES : POH_CLASSES;
    return {
      type: 'FeatureCollection' as const,
      features: this.shown
        .map((c) => ({ c, k: mesh ? sizeClass(c.hail!.mesh) : pohClass(c.hail!.poh) }))
        .filter((x) => x.k >= 0)
        // Las más probables (o más grandes) arriba.
        .sort((a, b) => a.k - b.k)
        .map(({ c, k }) => ({
          type: 'Feature' as const,
          properties: { img: `nb-${this.mode}-${k}`, c: list[k].color },
          geometry: { type: 'Polygon' as const, coordinates: [[...c.ring!, c.ring![0]]] },
        })),
    };
  }

  /** El núcleo en ese punto (dentro del contorno o a menos de `km` del centro), el de mayor POH. */
  at(lon: number, lat: number, km = 4): Shown | null {
    let best: Shown | null = null;
    for (const c of this.shown) {
      const d = Math.hypot((c.lon - lon) * 111 * Math.cos((lat * Math.PI) / 180), (c.lat - lat) * 111);
      if ((d <= km || inside(c.ring!, lon, lat)) && (!best || c.hail!.poh > best.hail!.poh)) best = c;
    }
    return best;
  }
}

function inside(ring: [number, number][], x: number, y: number): boolean {
  let o = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) o = !o;
  }
  return o;
}
