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

/** Clases de POH que se dibujan (debajo de 30 % no se marca nada). */
export const POH_CLASSES: { min: number; color: string; label: string }[] = [
  { min: 0.3, color: '#facc15', label: '30' },
  { min: 0.5, color: '#f97316', label: '50' },
  { min: 0.7, color: '#dc2626', label: '70' },
  { min: 0.9, color: '#c026d3', label: '90 %' },
];
const pohClass = (p: number) => POH_CLASSES.reduce((k, c, i) => (p >= c.min ? i : k), -1);

export function pohWord(p: number): string {
  return p >= 0.9 ? 'casi seguro' : p >= 0.7 ? 'muy probable' : p >= 0.5 ? 'probable' : p >= 0.3 ? 'posible' : 'poco probable';
}

/** MESH (mm) en palabras: redondeado a medio centímetro, nunca más preciso que eso. */
export function meshText(mm: number): string {
  if (mm < 5) return 'piedras chicas o nada (menos de 0,5 cm)';
  const cm = Math.max(0.5, Math.round(mm / 5) / 2).toLocaleString('es-AR');
  return `~${cm} cm · ${mm >= 40 ? 'muy grande' : mm >= 20 ? 'grande' : 'chico'}`;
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
  gfs: RadarTopsResponse['gfs'] = undefined;

  constructor(map: MlMap) {
    this.map = map;
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson() });
    for (const id of [L_LINE, L_HALO, L_FILL]) if (this.map.getLayer(id)) this.map.removeLayer(id);
    POH_CLASSES.forEach((c, i) => {
      const id = `nb-poh-${i}`;
      if (this.map.hasImage(id)) this.map.removeImage(id);
      this.map.addImage(id, hatch(c.color), { pixelRatio: 2 });
    });
    const vis = this.visible ? 'visible' : 'none';
    const color = ['match', ['get', 'k'], ...POH_CLASSES.flatMap((c, i) => [i, c.color]), '#000'] as never;
    this.map.addLayer({ id: L_FILL, type: 'fill', source: SRC, layout: { visibility: vis }, paint: { 'fill-pattern': ['concat', 'nb-poh-', ['to-string', ['get', 'k']]] as never } }, beforeId);
    this.map.addLayer(
      { id: L_HALO, type: 'line', source: SRC, layout: { visibility: vis, 'line-join': 'round' }, paint: { 'line-color': dark ? '#0f172a' : '#ffffff', 'line-width': 4.5, 'line-opacity': 0.9 } },
      beforeId,
    );
    this.map.addLayer({ id: L_LINE, type: 'line', source: SRC, layout: { visibility: vis, 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 2 } }, beforeId);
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
    return {
      type: 'FeatureCollection' as const,
      features: this.shown
        .map((c) => ({ c, k: pohClass(c.hail!.poh) }))
        .filter((x) => x.k >= 0)
        // Las más probables arriba.
        .sort((a, b) => a.k - b.k)
        .map(({ c, k }) => ({
          type: 'Feature' as const,
          properties: { k },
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
