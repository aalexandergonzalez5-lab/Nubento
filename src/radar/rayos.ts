/**
 * Rayos sobre el mapa: lo que detectó el satélite GOES-19 (GLM, NOAA) en los últimos minutos, con símbolos chicos
 * para no tapar el radar. El servidor ya recortó y resumió los archivos: acá solo llegan puntos.
 *
 * El GLM ve el destello desde arriba: todos los rayos (entre nubes y a tierra) y sin polaridad. Ubicación aproximada
 * (~8-14 km sobre Argentina, por el tamaño del píxel del sensor).
 */
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { LightningResponse } from '../../shared/rayos.ts';

const SRC = 'nb-rayos';
const L_BOLT = 'nb-rayos-bolt';
const L_DOT = 'nb-rayos-dot';
const IMG = 'nb-rayo';

export type LightningSymbol = 'rayo' | 'punto';

/** Colores por antigüedad (minutos): blanco lo recién caído, después amarillo, naranja y gris. */
export const AGE_CLASSES = [
  { max: 2, color: '#ffffff', label: '< 2 min' },
  { max: 5, color: '#fde047', label: '2–5' },
  { max: 15, color: '#fb923c', label: '5–15' },
  { max: Infinity, color: '#a1a1aa', label: '+15' },
] as const;

const colorExpr = () =>
  ['step', ['get', 'm'], AGE_CLASSES[0].color, 2, AGE_CLASSES[1].color, 5, AGE_CLASSES[2].color, 15, AGE_CLASSES[3].color] as never;

export class LightningLayer {
  private map: MlMap;
  data: LightningResponse | null = null;
  /** Momento (ms) en que llegó `data`: la edad de cada rayo sigue corriendo hasta el próximo pedido. */
  private got = 0;
  private visible = false;
  private symbol: LightningSymbol = 'rayo';

  constructor(map: MlMap) {
    this.map = map;
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    const edge = dark ? '#020617' : '#111827';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson(), attribution: 'Rayos: NOAA GOES-19 (GLM)' });
    for (const id of [L_BOLT, L_DOT]) if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (!this.map.hasImage(IMG)) this.map.addImage(IMG, boltImage(), { pixelRatio: 2, sdf: true });
    this.map.addLayer(
      {
        id: L_BOLT,
        type: 'symbol',
        source: SRC,
        layout: {
          visibility: this.visible && this.symbol === 'rayo' ? 'visible' : 'none',
          'icon-image': IMG,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          // Chiquitos: ~7 px alejado, ~11 px de cerca.
          'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 9, 1] as never,
          // Los más nuevos arriba.
          'symbol-sort-key': ['-', 0, ['get', 'm']] as never,
        },
        paint: { 'icon-color': colorExpr(), 'icon-halo-color': edge, 'icon-halo-width': 1.1 },
      },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_DOT,
        type: 'circle',
        source: SRC,
        layout: { visibility: this.visible && this.symbol === 'punto' ? 'visible' : 'none', 'circle-sort-key': ['-', 0, ['get', 'm']] as never },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 1.4, 9, 2.6] as never,
          'circle-color': colorExpr(),
          'circle-stroke-color': edge,
          'circle-stroke-width': 0.8,
        },
      },
      beforeId,
    );
  }

  private applyVisibility() {
    if (!this.map.getLayer(L_BOLT)) return;
    this.map.setLayoutProperty(L_BOLT, 'visibility', this.visible && this.symbol === 'rayo' ? 'visible' : 'none');
    this.map.setLayoutProperty(L_DOT, 'visibility', this.visible && this.symbol === 'punto' ? 'visible' : 'none');
  }

  set(visible: boolean, symbol: LightningSymbol) {
    if (visible === this.visible && symbol === this.symbol) return;
    this.visible = visible;
    this.symbol = symbol;
    this.applyVisibility();
  }

  setData(d: LightningResponse | null) {
    this.data = d;
    this.got = Date.now();
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  /** Segundos que pasaron desde el último dato del satélite hasta ahora (para la edad de cada rayo). */
  private lag() {
    const d = this.data;
    return d?.latest ? Math.max(0, (this.got - Date.parse(d.latest)) / 1000) : 0;
  }

  private geojson() {
    const lag = this.lag();
    return {
      type: 'FeatureCollection' as const,
      features: (this.data?.flashes ?? []).map((f) => ({
        type: 'Feature' as const,
        // m = minutos desde el rayo hasta que llegó el dato a la web.
        properties: { m: Math.round(((f[2] + lag) / 60) * 10) / 10 },
        geometry: { type: 'Point' as const, coordinates: [f[0], f[1]] },
      })),
    };
  }

  /** Rayos a menos de `km` de un punto: cuántos y hace cuánto el más reciente (min, contado hasta ahora). */
  near(lng: number, lat: number, km = 10): { n: number; newestMin: number | null } {
    const d = this.data;
    if (!d) return { n: 0, newestMin: null };
    const c = Math.cos((lat * Math.PI) / 180);
    const now = (Date.now() - (d.latest ? Date.parse(d.latest) : Date.now())) / 1000;
    let n = 0;
    let newest = Infinity;
    for (const f of d.flashes) {
      if (Math.hypot((f[0] - lng) * c, f[1] - lat) * 111.2 > km) continue;
      n++;
      newest = Math.min(newest, f[2]);
    }
    return { n, newestMin: n ? (newest + now) / 60 : null };
  }
}

/** Rayo en zigzag (SDF: el color lo pone el mapa según la antigüedad). 2× para pantallas densas. */
function boltImage() {
  const W = 16, H = 22;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.moveTo(10, 1);
  g.lineTo(2, 12.5);
  g.lineTo(7.5, 12.5);
  g.lineTo(5, 21);
  g.lineTo(14, 8.5);
  g.lineTo(8.5, 8.5);
  g.closePath();
  g.fillStyle = '#000';
  g.fill();
  return g.getImageData(0, 0, W, H);
}

/** Ícono del rayo para la leyenda y el menú (SVG, mismo dibujo). */
export function boltSvg(color: string, size = 11) {
  return `<svg width="${Math.round((size * 16) / 22)}" height="${size}" viewBox="0 0 16 22" aria-hidden="true"><path d="M10 1L2 12.5h5.5L5 21l9-12.5H8.5z" fill="${color}" stroke="#111827" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
}
