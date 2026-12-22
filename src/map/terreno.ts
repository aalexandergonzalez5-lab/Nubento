/**
 * Altura del terreno para los mapas de fondo: sombra de las montañas, colores por altura y curvas de nivel.
 * Datos: Terrain Tiles (Registry of Open Data de AWS), hechos con SRTM y GMTED2010 del USGS y ETOPO1 de la NOAA, de
 * dominio público; piden que se los nombre. Se carga solo si se elige uno de estos mapas.
 */
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Theme } from './basemaps.ts';

const TESELAS = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const CREDITO = 'Relieve: <a href="https://registry.opendata.aws/terrain-tiles" target="_blank" rel="noopener">Terrain Tiles</a> (USGS, NOAA)';
/** El SRTM tiene unos 30 m de detalle: más allá de este zoom no hay más información. */
const ZOOM_MAX = 12;

/** Metros → color. Tramos finos abajo (la llanura) y más anchos en la cordillera. */
export const ALTURAS: [number, string][] = [
  [-100, '#8fbf9a'], [0, '#a5cf9f'], [100, '#bfdba6'], [250, '#d8e4ae'], [500, '#ecdfa8'], [1000, '#e2c48b'],
  [1800, '#cfa273'], [2800, '#b5835f'], [4000, '#a58377'], [5000, '#d3cac6'], [6200, '#ffffff'],
];

let curvas: Promise<string> | null = null;
/** Curvas de nivel, calculadas en el navegador con las mismas alturas. Devuelve la dirección de sus teselas. */
function urlCurvas(): Promise<string> {
  curvas ??= Promise.all([import('maplibre-gl'), import('maplibre-contour')]).then(([ml, mc]) => {
    const dem = new mc.default.DemSource({ url: TESELAS, encoding: 'terrarium', maxzoom: ZOOM_MAX, worker: true });
    dem.setupMaplibre(ml);
    // Cada cuántos metros: [fina, gruesa con número].
    return dem.contourProtocolUrl({ thresholds: { 8: [250, 1000], 9: [100, 500], 11: [50, 250], 12: [20, 100], 14: [10, 50] }, overzoom: 1, contourLayer: 'curvas', elevationKey: 'm', levelKey: 'nivel' });
  });
  curvas.catch(() => (curvas = null));
  return curvas;
}

export async function ponerTerreno(style: StyleSpecification, modo: 'sombra' | 'topo', tone: Theme) {
  style.sources['nb-altura'] = { type: 'raster-dem', tiles: [TESELAS], encoding: 'terrarium', tileSize: 256, maxzoom: ZOOM_MAX, attribution: CREDITO };
  const topo = modo === 'topo';
  const claro = tone === 'claro';
  const capas: LayerSpecification[] = [];
  if (topo) {
    capas.push({
      id: 'nb-altura-color', type: 'color-relief', source: 'nb-altura',
      paint: { 'color-relief-color': ['interpolate', ['linear'], ['elevation'], ...ALTURAS.flat()] as never, 'color-relief-opacity': 0.9 },
    });
  }
  capas.push({
    id: 'nb-sombra', type: 'hillshade', source: 'nb-altura',
    paint: {
      'hillshade-exaggeration': topo ? 0.45 : 0.55,
      'hillshade-shadow-color': claro ? '#4b5160' : '#000000',
      'hillshade-highlight-color': claro ? '#ffffff' : '#7a8597',
      'hillshade-accent-color': claro ? '#6b7280' : '#10141b',
    },
  });
  if (topo) {
    // Sin las curvas el mapa sirve igual.
    const url = await urlCurvas().catch(() => null);
    if (url) {
      style.sources['nb-curvas'] = { type: 'vector', tiles: [url], maxzoom: 15 };
      const filtro = ['>', ['get', 'm'], 0] as never;
      capas.push({
        id: 'nb-curvas', type: 'line', source: 'nb-curvas', 'source-layer': 'curvas', minzoom: 8, filter: filtro,
        paint: { 'line-color': '#7a4f2e', 'line-opacity': ['match', ['get', 'nivel'], 1, 0.75, 0.4] as never, 'line-width': ['match', ['get', 'nivel'], 1, 1.1, 0.6] as never },
      });
      const texto: LayerSpecification = {
        id: 'nb-curvas-m', type: 'symbol', source: 'nb-curvas', 'source-layer': 'curvas', minzoom: 9,
        filter: ['all', ['>', ['get', 'm'], 0], ['==', ['get', 'nivel'], 1]] as never,
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 160, 'text-max-angle': 90, 'text-padding': 1, 'text-field': ['concat', ['to-string', ['get', 'm']], ' m'] as never, 'text-font': ['Noto Sans Regular'], 'text-size': 10 },
        paint: { 'text-color': '#6b4423', 'text-halo-color': 'rgba(255,255,255,0.85)', 'text-halo-width': 1.3 },
      };
      const i = style.layers.findIndex((l) => l.type === 'symbol');
      style.layers.splice(i < 0 ? style.layers.length : i, 0, texto);
    }
    // El sombreado de baja resolución del estilo y las manchas de bosque y pasto tapan los colores de altura.
    style.layers = style.layers.filter((l) => l.id !== 'natural_earth' && !/^(landcover_(wood|grass|sand)|park)/.test(l.id));
  }
  // Debajo del agua y de las rutas.
  const agua = style.layers.findIndex((l) => /^water/.test(l.id));
  style.layers.splice(agua < 0 ? 1 : agua, 0, ...capas);
}
