/**
 * Mapas base. Para cambiar de proveedor (p. ej. teselas propias con PMTiles
 * o un servidor OpenFreeMap self-hosted) alcanza con agregar una entrada acá:
 * el resto de la app solo conoce `beforeId` (dónde insertar capas meteorológicas).
 */
import type { StyleSpecification, LayerSpecification } from 'maplibre-gl';

export type Theme = 'claro' | 'oscuro';

/** Mapas de fondo (todos de OpenFreeMap, datos de OpenStreetMap). 'auto' sigue al tema claro u oscuro. */
export type BaseId = 'auto' | 'positron' | 'dark' | 'liberty' | 'bright' | 'fiord';

interface Basemap {
  name: string;
  help: string;
  styleUrl: string;
  /** Colores de las líneas y nombres propios que mejor se leen encima. */
  tone: Theme;
  /** Muestra para el selector (fondo, agua, ruta). */
  swatch: [string, string, string];
}

export const BASEMAPS: Record<Exclude<BaseId, 'auto'>, Basemap> = {
  positron: { name: 'Claro', help: 'Gris claro, casi sin color: el radar y las alertas resaltan.', styleUrl: 'https://tiles.openfreemap.org/styles/positron', tone: 'claro', swatch: ['#f2f3f0', '#c9d5e0', '#ffffff'] },
  dark: { name: 'Oscuro', help: 'Gris oscuro: cansa menos de noche y los colores del radar brillan.', styleUrl: 'https://tiles.openfreemap.org/styles/dark', tone: 'oscuro', swatch: ['#1f2227', '#121417', '#3a3f47'] },
  liberty: { name: 'Calles', help: 'Rutas, ciudades, parques y relieve suave, a color. Para ubicarse en el terreno.', styleUrl: 'https://tiles.openfreemap.org/styles/liberty', tone: 'claro', swatch: ['#f8f4f0', '#a0c8f0', '#fcd34d'] },
  bright: { name: 'Vivo', help: 'Como Calles pero con colores más fuertes y más nombres.', styleUrl: 'https://tiles.openfreemap.org/styles/bright', tone: 'claro', swatch: ['#f8f4f0', '#7fb2e6', '#f59e0b'] },
  fiord: { name: 'Azul noche', help: 'Azul oscuro con rutas marcadas: de noche se ubica mejor que el Oscuro.', styleUrl: 'https://tiles.openfreemap.org/styles/fiord', tone: 'oscuro', swatch: ['#3a4a5c', '#2b3a4a', '#5f7a93'] },
};

/** Qué mapa usar: el elegido, o el claro/oscuro según el tema. */
export const resolveBase = (theme: Theme, base: BaseId): Exclude<BaseId, 'auto'> => (base === 'auto' ? (theme === 'oscuro' ? 'dark' : 'positron') : base);

export interface PreparedStyle {
  style: StyleSpecification;
  /** Id de la primera capa que debe quedar por encima de los datos meteorológicos. */
  beforeId: string | undefined;
}

const cache = new Map<string, Promise<StyleSpecification>>();

/**
 * `enhanced`: provincias y países con línea propia (visible desde zoom 3) y capitales y ciudades grandes
 * resaltadas. Apagado se ve el mapa base tal cual lo publica OpenFreeMap.
 */
export async function loadBasemap(theme: Theme, enhanced = true, base: BaseId = 'auto'): Promise<PreparedStyle> {
  const id = resolveBase(theme, base);
  const bm = BASEMAPS[id];
  if (!cache.has(id)) {
    const p = fetch(bm.styleUrl).then((r) => {
      if (!r.ok) throw new Error(`No se pudo cargar el mapa base (${r.status})`);
      return r.json();
    });
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  const style = structuredClone(await cache.get(id)!) as StyleSpecification;
  style.layers = style.layers.map(spanishLabels);
  // Los límites (provincias/países) y todas las etiquetas quedan arriba de los avisos.
  const before = style.layers.find((l) => l.id.startsWith('boundary') || l.type === 'symbol');
  if (enhanced) enhance(style, bm.tone);
  return { style, beforeId: before?.id };
}

// ---------------- límites y ciudades resaltados ----------------

/** Capas del mapa base que se reemplazan por las propias (en los dos estilos de OpenFreeMap). */
const REPLACED = [
  'boundary_3', 'boundary_2', 'boundary_state', 'boundary_country_z0-4', 'boundary_country_z5-',
  'label_town', 'label_state', 'label_city', 'label_city_capital',
  'place_town', 'place_city', 'place_city_large', 'place_state',
];

const COLORS: Record<Theme, { prov: string; country: string; depto: string; halo: string; text: string; city: string; state: string; dot: string }> = {
  claro: { prov: '#8a94a6', country: '#4b5563', depto: '#c4cad4', halo: 'rgba(255,255,255,0.85)', text: '#111827', city: '#374151', state: '#6b7280', dot: '#111827' },
  oscuro: { prov: '#7b8aa3', country: '#b6c2d4', depto: '#3b4658', halo: 'rgba(2,6,23,0.85)', text: '#f1f5f9', city: '#cbd5e1', state: '#8796ad', dot: '#f8fafc' },
};

const SRC = 'openmaptiles';
const isCapital = ['match', ['get', 'capital'], [2, 4], true, false];
/** Prioridad al chocar etiquetas: capital del país, capitales de provincia, después por tamaño (rank). */
const SORT = ['case', ['==', ['get', 'capital'], 2], 0, ['==', ['get', 'capital'], 4], 1, ['+', 2, ['coalesce', ['get', 'rank'], 10]]];

function enhance(style: StyleSpecification, theme: Theme) {
  const c = COLORS[theme];
  for (const l of style.layers) if (REPLACED.includes(l.id)) l.layout = { ...l.layout, visibility: 'none' };
  const land = ['!=', ['get', 'maritime'], 1];
  const lines: LayerSpecification[] = [
    {
      id: 'nb-depto', type: 'line', source: SRC, 'source-layer': 'boundary', minzoom: 8,
      filter: ['all', ['match', ['get', 'admin_level'], [5, 6], true, false], land] as never,
      paint: { 'line-color': c.depto, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 12, 1.4] as never, 'line-dasharray': [3, 2] },
    },
    {
      // Halo debajo de la línea de provincia: se distingue también encima del radar y de los avisos.
      id: 'nb-prov-halo', type: 'line', source: SRC, 'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 4], land] as never,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': c.halo, 'line-opacity': 0.6, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.6, 7, 3, 12, 5] as never },
    },
    {
      id: 'nb-prov', type: 'line', source: SRC, 'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 4], land] as never,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': c.prov, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 7, 1.4, 12, 2.4] as never },
    },
    {
      id: 'nb-country', type: 'line', source: SRC, 'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], land, ['!=', ['get', 'disputed'], 1]] as never,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': c.country, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1, 6, 1.8, 12, 3.2] as never },
    },
  ];
  // Las líneas van justo después de los límites del mapa base: por encima de avisos y radar, debajo de los nombres.
  const lastBoundary = style.layers.findLastIndex((l) => l.id.startsWith('boundary'));
  const at = lastBoundary >= 0 ? lastBoundary + 1 : style.layers.findIndex((l) => l.type === 'symbol');
  style.layers.splice(at < 0 ? style.layers.length : at, 0, ...lines);

  const text = (size: unknown, font: string) => ({
    'text-field': NAME_ES as never,
    'text-font': [font],
    'text-size': size as never,
    'text-max-width': 8,
    'symbol-sort-key': SORT as never,
  });
  const paint = (color: string, w = 1.4) => ({ 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': w, 'text-halo-blur': 0.5 });
  const point = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false];
  const near = { 'text-variable-anchor': ['left', 'right', 'top', 'bottom'] as ('left' | 'right' | 'top' | 'bottom')[], 'text-radial-offset': 0.55, 'text-justify': 'auto' as const };
  const dot = (id: string, minzoom: number, filter: unknown, r: number[]): LayerSpecification => ({
    id, type: 'circle', source: SRC, 'source-layer': 'place', minzoom, maxzoom: 10, filter: filter as never,
    paint: { 'circle-color': c.dot, 'circle-radius': ['interpolate', ['linear'], ['zoom'], ...r] as never, 'circle-stroke-color': c.halo, 'circle-stroke-width': 1.4 },
  });
  style.layers.push(
    {
      id: 'nb-state', type: 'symbol', source: SRC, 'source-layer': 'place', minzoom: 4, maxzoom: 8,
      filter: ['all', point, ['==', ['get', 'class'], 'state']] as never,
      layout: { ...text(['interpolate', ['linear'], ['zoom'], 4, 10, 7, 13], 'Noto Sans Italic'), 'text-transform': 'uppercase', 'text-letter-spacing': 0.18 },
      paint: { ...paint(c.state), 'text-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.8, 7.5, 0.55] as never },
    },
    {
      id: 'nb-town', type: 'symbol', source: SRC, 'source-layer': 'place', minzoom: 8,
      filter: ['all', point, ['==', ['get', 'class'], 'town']] as never,
      layout: text(['interpolate', ['linear'], ['zoom'], 8, 11, 12, 14], 'Noto Sans Regular'),
      paint: paint(c.city),
    },
    {
      id: 'nb-city', type: 'symbol', source: SRC, 'source-layer': 'place', minzoom: 5,
      filter: ['all', point, ['==', ['get', 'class'], 'city'], ['!', isCapital]] as never,
      layout: { ...text(['interpolate', ['linear'], ['zoom'], 5, 11, 10, 15], 'Noto Sans Regular'), ...near },
      paint: paint(c.city),
    },
    dot('nb-city-dot', 5, ['all', point, ['==', ['get', 'class'], 'city'], ['!', isCapital]], [5, 1.8, 9, 3]),
    // Las capitales tienen punto desde zoom 3; el resto de las ciudades desde el 5 (si no, el país se llena de puntos).
    dot('nb-capital-dot', 3, ['all', point, isCapital], [3, 2.6, 9, 4.2]),
    {
      // Capitales (del país y de provincia): en negrita, desde zoom 3, con prioridad sobre el resto.
      id: 'nb-capital', type: 'symbol', source: SRC, 'source-layer': 'place', minzoom: 3,
      filter: ['all', point, isCapital] as never,
      layout: {
        ...text(['interpolate', ['linear'], ['zoom'], 3, 11, 6, 13.5, 10, 17], 'Noto Sans Bold'),
        ...near,
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, ['case', ['==', ['get', 'capital'], 2], 12.5, 11], 10, ['case', ['==', ['get', 'capital'], 2], 19, 17]] as never,
      },
      paint: paint(c.text, 1.8),
    },
  );
}

/** Nombre en español si existe (p. ej. "Islas Malvinas"), si no, el latino/local. */
const NAME_ES = ['coalesce', ['get', 'name:es'], ['get', 'name:latin'], ['get', 'name']];

function spanishLabels(layer: LayerSpecification): LayerSpecification {
  if (layer.type !== 'symbol' || !layer.layout?.['text-field']) return layer;
  const tf = JSON.stringify(layer.layout['text-field']);
  if (!tf.includes('name')) return layer; // p. ej. números de ruta (ref)
  return { ...layer, layout: { ...layer.layout, 'text-field': NAME_ES as never } };
}
