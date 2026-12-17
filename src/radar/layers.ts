/**
 * Capas de radar en MapLibre: una fuente raster por cuadro de la animación, con el mosaico de todos los radares
 * de ese momento (lo arma protocolo.ts), y una capa de alcance de los radares. Para animar no se recargan
 * teselas: todos los cuadros quedan cargados y se cambia la opacidad.
 */
import type { Map as MlMap, GeoJSONSource } from 'maplibre-gl';
import type { RadarInfoResponse, RadarProduct } from '../../shared/radar.ts';
import type { RadarOptions } from './options.ts';
import { circle, type Slot } from './logic.ts';
import { SCHEME } from './protocolo.ts';

const COV_SRC = 'nb-radar-cov';
const COV_FILL = 'nb-radar-cov-fill';
const COV_LINE = 'nb-radar-cov-line';
/** Las capas de radar van debajo de los bordes de los avisos y de los nombres del mapa. */
const ABOVE = ['nb-alert-line'];

const srcId = (key: string) => `nb-radar-${key}`;
/** Identifica un cuadro por sus barridos: si cambia algún barrido, es otro cuadro. */
export const slotKey = (s: Slot) => s.frames.map((f) => f.id).sort((a, b) => a - b).join('-');

export class RadarLayers {
  private map: MlMap;
  private info: RadarInfoResponse;
  private shown = new Set<string>();
  /** Cuadro a la vista (para la animación: cambiar solo dos capas por paso). */
  private visibleKey: string | null = null;
  private smooth: boolean | null = null;
  private opacity = -1;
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
    this.visibleKey = null;
    this.smooth = null;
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
      geometry: { type: 'Polygon' as const, coordinates: [circle(r.lat, r.lon, km > 300 ? km : km ? Math.min(km, r.rangeKm) : r.rangeKm)] },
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

  private add(slot: Slot, p: RadarProduct, o: RadarOptions) {
    const key = slotKey(slot);
    // Protocolo propio (protocolo.ts): mosaico de los radares y paleta elegida.
    // La versión en la dirección hace que un cambio de paleta, Hi-Res o mosaico no reutilice teselas viejas.
    const tiles = [`${SCHEME}://${p.id}/${key}/{z}/{x}/{y}?v=${encodeURIComponent(this.variant)}`];
    const bb = slot.frames.map((f) => f.bbox);
    const bounds: [number, number, number, number] = [
      Math.min(...bb.map((b) => b[0])), Math.min(...bb.map((b) => b[1])), Math.max(...bb.map((b) => b[2])), Math.max(...bb.map((b) => b[3])),
    ];
    this.map.addSource(srcId(key), {
      type: 'raster',
      tiles,
      // Teselas de 256 px del zoom nativo dibujadas a 512: ~1 km de dato por píxel de pantalla en zoom 8.
      // Más zoom no agrega detalle (la grilla de WebMet es de ~1,2 km), así que no se pide.
      tileSize: 512,
      bounds,
      maxzoom: this.info.nativeZoom,
      attribution: this.info.attribution,
    });
    this.map.addLayer(
      {
        id: srcId(key),
        type: 'raster',
        source: srcId(key),
        paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': o.smooth ? 'linear' : 'nearest' },
      },
      this.beforeId,
    );
    this.shown.add(key);
  }

  private remove(key: string) {
    if (key === this.visibleKey) this.visibleKey = null;
    if (this.map.getLayer(srcId(key))) this.map.removeLayer(srcId(key));
    if (this.map.getSource(srcId(key))) this.map.removeSource(srcId(key));
    this.shown.delete(key);
  }

  /**
   * Deja en el mapa exactamente los cuadros `keep` (cargados, para animar sin esperas) y hace visible solo
   * `visible`. `variant` identifica producto + paleta + Hi-Res + mosaico: si cambia, se rehacen las fuentes.
   */
  sync(keep: Slot[], visible: string | null, o: RadarOptions, p: RadarProduct, variant: string) {
    if (variant !== this.variant) {
      for (const k of [...this.shown]) this.remove(k);
      this.variant = variant;
    }
    const want = new Map(keep.filter((s) => s.frames.length).map((s) => [slotKey(s), s]));
    for (const k of [...this.shown]) if (!want.has(k)) this.remove(k);
    for (const [k, s] of want) if (!this.shown.has(k)) this.add(s, p, o);
    // Solo se tocan las propiedades que cambiaron: cada cambio obliga a MapLibre a recalcular el estilo.
    const all = o.smooth !== this.smooth || o.opacity !== this.opacity;
    this.smooth = o.smooth;
    this.opacity = o.opacity;
    for (const k of this.shown) {
      if (all || k === visible || k === this.visibleKey || this.map.getPaintProperty(srcId(k), 'raster-opacity') !== 0)
        this.map.setPaintProperty(srcId(k), 'raster-opacity', o.enabled && k === visible ? o.opacity : 0);
      if (all) this.map.setPaintProperty(srcId(k), 'raster-resampling', o.smooth ? 'linear' : 'nearest');
    }
    this.visibleKey = visible;
  }

  /** Paso de la animación: muestra un cuadro ya cargado tocando solo dos capas. */
  show(key: string, o: RadarOptions) {
    if (key === this.visibleKey) return;
    if (this.visibleKey && this.shown.has(this.visibleKey)) this.map.setPaintProperty(srcId(this.visibleKey), 'raster-opacity', 0);
    if (this.shown.has(key)) this.map.setPaintProperty(srcId(key), 'raster-opacity', o.enabled ? o.opacity : 0);
    this.visibleKey = key;
  }

  /** Si todas las teselas a la vista de ese cuadro ya están (para no mostrar un cuadro a medio cargar). */
  isLoaded(key: string) {
    return !this.shown.has(key) || this.map.isSourceLoaded(srcId(key));
  }

  clear() {
    for (const id of [...this.shown]) this.remove(id);
  }
}
