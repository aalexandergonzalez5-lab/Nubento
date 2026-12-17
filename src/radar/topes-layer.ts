/**
 * Topes de las tormentas: en cada tormenta (núcleos del OHMC agrupados, ver nucleos.ts) un punto del color de la
 * altura del tope del eco y, al acercar, la altura en km. Observado por el OHMC con el volumen completo del radar
 * (todas las elevaciones). Se ve sobre cualquier producto. Las etiquetas no se pisan: si no entran, gana la más
 * alta.
 */
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { RadarFrame, RadarTopsResponse } from '../../shared/radar.ts';
import { coresForFrames, groupCores, type CoreGroup } from './nucleos.ts';

const SRC = 'nb-topes';
const L_DOT = 'nb-topes-dot';
const L_TXT = 'nb-topes-txt';

/** Clases de tope (km). Debajo de 3 km no se marca. */
export const TOP_CLASSES = [
  { min: 3, color: '#60a5fa', label: '3' },
  { min: 6, color: '#22c55e', label: '6' },
  { min: 9, color: '#facc15', label: '9' },
  { min: 12, color: '#f97316', label: '12' },
  { min: 15, color: '#c026d3', label: '15 km' },
];

export const topClass = (km: number) => TOP_CLASSES.reduce((k, c, i) => (km >= c.min ? i : k), -1);

/** Zoom 5 → 9: de a hasta b. */
const zs = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 5, a, 9, b] as never;

export class TopsLayer {
  private map: MlMap;
  private visible = false;
  private groups: CoreGroup[] = [];

  constructor(map: MlMap) {
    this.map = map;
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson() });
    for (const id of [L_TXT, L_DOT]) if (this.map.getLayer(id)) this.map.removeLayer(id);
    const vis = this.visible ? 'visible' : 'none';
    this.map.addLayer(
      {
        id: L_DOT,
        type: 'circle',
        source: SRC,
        layout: { visibility: vis, 'circle-sort-key': ['get', 'top'] as never },
        paint: { 'circle-color': ['get', 'c'] as never, 'circle-radius': zs(3, 6), 'circle-stroke-color': dark ? '#0f172a' : '#ffffff', 'circle-stroke-width': zs(1.2, 2) },
      },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_TXT,
        type: 'symbol',
        source: SRC,
        minzoom: 6,
        layout: {
          visibility: vis,
          'text-field': ['get', 'label'] as never,
          'text-font': ['Noto Sans Bold'],
          'text-size': zs(10, 13),
          'text-anchor': 'left',
          'text-offset': [0.7, 0],
          'text-allow-overlap': false,
          'text-optional': true,
          // Las más altas primero (ganan si no entran todas).
          'symbol-sort-key': ['-', 0, ['get', 'top']] as never,
        },
        paint: { 'text-color': dark ? '#f8fafc' : '#0f172a', 'text-halo-color': dark ? '#0f172a' : '#ffffff', 'text-halo-width': 1.6 },
      },
      beforeId,
    );
  }

  setVisible(on: boolean) {
    this.visible = on;
    for (const id of [L_DOT, L_TXT]) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  /** Las tormentas del cuadro. `latest`: si no hay volumen a esa hora, el más reciente (hasta 20 min antes). */
  show(tops: RadarTopsResponse | null, frames: RadarFrame[], latest: boolean) {
    this.groups = tops ? groupCores(coresForFrames(tops.records, frames, latest)) : [];
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  /** Cuántas tormentas con tope de 3 km o más se ven, y el más alto (km). */
  stats(): { n: number; maxKm: number | null } {
    const tops = this.groups.map((g) => (g.topM ?? 0) / 1000).filter((km) => topClass(km) >= 0);
    return { n: tops.length, maxKm: tops.length ? Math.max(...tops) : null };
  }

  private geojson() {
    return {
      type: 'FeatureCollection' as const,
      features: this.groups.flatMap((g) => {
        const km = Math.round((g.topM ?? 0) / 100) / 10;
        const k = topClass(km);
        if (k < 0) return [];
        return [
          {
            type: 'Feature' as const,
            properties: { top: km, c: TOP_CLASSES[k].color, label: `${km.toLocaleString('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km` },
            geometry: { type: 'Point' as const, coordinates: [g.lon, g.lat] },
          },
        ];
      }),
    };
  }
}
