/**
 * Capas de radar en MapLibre: una fuente raster por barrido (teselas servidas por Nubento) y una capa
 * de alcance de los radares. Para animar no se recargan teselas: todos los cuadros quedan cargados y
 * se cambia la opacidad.
 */
import type { Map as MlMap, GeoJSONSource } from 'maplibre-gl';
import type { RadarFrame, RadarInfoResponse, RadarProduct } from '../../shared/radar.ts';
import type { RadarOptions } from './options.ts';
import { circle } from './logic.ts';
import { SCHEME } from './protocolo.ts';

const COV_SRC = 'nb-radar-cov';
const COV_FILL = 'nb-radar-cov-fill';
const COV_LINE = 'nb-radar-cov-line';
/** Las capas de radar van debajo de los bordes de los avisos y de los nombres del mapa. */
const ABOVE = ['nb-alert-line'];

const srcId = (id: number) => `nb-radar-${id}`;

export class RadarLayers {
  private map: MlMap;
  private info: RadarInfoResponse;
  private shown = new Set<number>();
  private beforeId: string | undefined;
  private variant = '';
  private coverageKm = 0;

  constructor(map: MlMap, info: RadarInfoResponse) {
    this.map = map;
    this.info = info;
  }

  /** Después de cargar o cambiar el estilo del mapa (las capas se pierden con setStyle). */
  attach(fallbackBeforeId: string | undefined) {
    this.shown.clear();
    this.beforeId = ABOVE.find((l) => this.map.getLayer(l)) ?? fallbackBeforeId;
    if (!this.map.getSource(COV_SRC)) this.map.addSource(COV_SRC, { type: 'geojson', data: this.coverageData(this.coverageKm) });
    if (!this.map.getLayer(COV_FILL))
      this.map.addLayer(
        { id: COV_FILL, type: 'fill', source: COV_SRC, layout: { visibility: 'none' }, paint: { 'fill-color': '#0369a1', 'fill-opacity': 0.05 } },
        this.beforeId,
      );
    if (!this.map.getLayer(COV_LINE))
      this.map.addLayer(
        {
          id: COV_LINE,
          type: 'line',
          source: COV_SRC,
          layout: { visibility: 'none' },
          paint: { 'line-color': '#0369a1', 'line-opacity': 0.55, 'line-width': 1.2, 'line-dasharray': [3, 2] },
        },
        this.beforeId,
      );
  }

  /** Círculos de alcance; `km` 0 usa el alcance nominal de cada radar. */
  private coverageData(km: number) {
    const features = this.info.radars.map((r) => ({
      type: 'Feature' as const,
      properties: { code: r.code, name: r.name },
      geometry: { type: 'Polygon' as const, coordinates: [circle(r.lat, r.lon, km ? Math.min(km, r.rangeKm) : r.rangeKm)] },
    }));
    return { type: 'FeatureCollection' as const, features };
  }

  /** Muestra u oculta el alcance; `km` es el del producto elegido (la velocidad Doppler llega menos lejos). */
  setCoverage(visible: boolean, km: number) {
    if (km !== this.coverageKm) {
      this.coverageKm = km;
      (this.map.getSource(COV_SRC) as GeoJSONSource | undefined)?.setData(this.coverageData(km));
    }
    for (const l of [COV_FILL, COV_LINE]) if (this.map.getLayer(l)) this.map.setLayoutProperty(l, 'visibility', visible ? 'visible' : 'none');
  }

  private add(f: RadarFrame, p: RadarProduct, o: RadarOptions) {
    // Protocolo propio (protocolo.ts): lee el valor de cada píxel y lo pinta con la paleta elegida.
    // La versión en la dirección hace que un cambio de paleta o de Hi-Res no reutilice teselas viejas.
    const tiles = [`${SCHEME}://${p.id}/${f.id}/{z}/{x}/{y}?v=${encodeURIComponent(this.variant)}`];
    this.map.addSource(srcId(f.id), {
      type: 'raster',
      tiles,
      // Teselas de 256 px del zoom nativo dibujadas a 512: ~1 km de dato por píxel de pantalla en zoom 8.
      // Más zoom no agrega detalle (la grilla de WebMet es de ~1,2 km), así que no se pide.
      tileSize: 512,
      bounds: f.bbox,
      maxzoom: this.info.nativeZoom,
      attribution: this.info.attribution,
    });
    this.map.addLayer(
      {
        id: srcId(f.id),
        type: 'raster',
        source: srcId(f.id),
        paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': o.smooth ? 'linear' : 'nearest' },
      },
      this.beforeId,
    );
    this.shown.add(f.id);
  }

  private remove(id: number) {
    if (this.map.getLayer(srcId(id))) this.map.removeLayer(srcId(id));
    if (this.map.getSource(srcId(id))) this.map.removeSource(srcId(id));
    this.shown.delete(id);
  }

  /**
   * Deja en el mapa exactamente los barridos `keep` (cargados, para animar sin esperas)
   * y hace visibles solo los de `visible`.
   */
  /** `variant` identifica producto + paleta + Hi-Res: si cambia, se rehacen las fuentes. */
  sync(keep: RadarFrame[], visible: Set<number>, o: RadarOptions, p: RadarProduct, variant: string) {
    if (variant !== this.variant) {
      for (const id of [...this.shown]) this.remove(id);
      this.variant = variant;
    }
    const want = new Set(keep.map((f) => f.id));
    for (const id of [...this.shown]) if (!want.has(id)) this.remove(id);
    for (const f of keep) if (!this.shown.has(f.id)) this.add(f, p, o);
    for (const id of this.shown) {
      this.map.setPaintProperty(srcId(id), 'raster-opacity', o.enabled && visible.has(id) ? o.opacity : 0);
      this.map.setPaintProperty(srcId(id), 'raster-resampling', o.smooth ? 'linear' : 'nearest');
    }
  }

  clear() {
    for (const id of [...this.shown]) this.remove(id);
  }
}
