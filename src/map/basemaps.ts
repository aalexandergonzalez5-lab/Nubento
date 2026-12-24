/**
 * Mapas base. Para cambiar de proveedor (p. ej. teselas propias con PMTiles
 * o un servidor OpenFreeMap self-hosted) alcanza con agregar una entrada acá:
 * el resto de la app solo conoce `beforeId` (dónde insertar capas meteorológicas).
 */
import limitesUrl from './limites.json?url';
import type { StyleSpecification, LayerSpecification } from 'maplibre-gl';

export type Theme = 'claro' | 'oscuro';

/** Mapas de fondo (calles de OpenFreeMap, con datos de OpenStreetMap). 'auto' sigue al tema claro u oscuro. */
export type BaseId = 'auto' | 'positron' | 'dark' | 'liberty' | 'bright' | 'fiord' | 'topo' | 'relieve' | 'relieveNoche' | 'foto';

/** Cuántas localidades se nombran: pocas (solo ciudades), normal (también pueblos) o muchas (también parajes chicos). */
export type Pueblos = 'pocos' | 'normal' | 'muchos';
/** Desde qué zoom aparece cada clase de localidad según `Pueblos` (99 = nunca). */
const PLACE_ZOOM: Record<Pueblos, { city: number; town: number; village: number }> = {
  pocos: { city: 5, town: 8, village: 99 },
  normal: { city: 4.5, town: 6.5, village: 9 },
  muchos: { city: 4.5, town: 6, village: 7.5 },
};

interface Basemap {
  name: string;
  help: string;
  styleUrl: string;
  /** Colores de las líneas y nombres propios que mejor se leen encima. */
  tone: Theme;
  /** Muestra para el selector (fondo, agua, ruta). */
  swatch: [string, string, string];
  /** Altura del terreno: 'sombra' (solo las montañas) o 'topo' (además colores por altura y curvas de nivel). */
  terreno?: 'sombra' | 'topo';
  /** Foto satelital de fondo: del estilo quedan solo los límites y los nombres. */
  foto?: boolean;
}

export const BASEMAPS: Record<Exclude<BaseId, 'auto'>, Basemap> = {
  positron: { name: 'Claro', help: 'Gris claro, casi sin color: la lluvia y las alertas resaltan.', styleUrl: 'https://tiles.openfreemap.org/styles/positron', tone: 'claro', swatch: ['#f2f3f0', '#c9d5e0', '#ffffff'] },
  dark: { name: 'Oscuro', help: 'Gris oscuro: cansa menos de noche y los colores de la lluvia brillan.', styleUrl: 'https://tiles.openfreemap.org/styles/dark', tone: 'oscuro', swatch: ['#1f2227', '#121417', '#3a3f47'] },
  liberty: { name: 'Calles', help: 'Rutas, ciudades, parques y relieve suave, a color. Para ubicarse en el terreno.', styleUrl: 'https://tiles.openfreemap.org/styles/liberty', tone: 'claro', swatch: ['#f8f4f0', '#a0c8f0', '#fcd34d'] },
  bright: { name: 'Vivo', help: 'Como Calles pero con colores más fuertes y más nombres.', styleUrl: 'https://tiles.openfreemap.org/styles/bright', tone: 'claro', swatch: ['#f8f4f0', '#7fb2e6', '#f59e0b'] },
  fiord: { name: 'Azul noche', help: 'Azul oscuro con rutas marcadas: de noche se ubica mejor que el Oscuro.', styleUrl: 'https://tiles.openfreemap.org/styles/fiord', tone: 'oscuro', swatch: ['#3a4a5c', '#2b3a4a', '#5f7a93'] },
  topo: { name: 'Topográfico', help: 'Colores según la altura, sierras y montañas con sombra y curvas de nivel en metros al acercarse. Verde: bajo; marrón: alto.', styleUrl: 'https://tiles.openfreemap.org/styles/liberty', tone: 'claro', swatch: ['#a9c98f', '#d9b98a', '#a77b57'], terreno: 'topo' },
  relieve: { name: 'Relieve', help: 'El mapa claro con la sombra de sierras y montañas: se ve el terreno sin tapar los colores de la lluvia.', styleUrl: 'https://tiles.openfreemap.org/styles/positron', tone: 'claro', swatch: ['#f2f3f0', '#b9bdc4', '#8c929c'], terreno: 'sombra' },
  relieveNoche: { name: 'Relieve noche', help: 'Lo mismo sobre el mapa oscuro.', styleUrl: 'https://tiles.openfreemap.org/styles/dark', tone: 'oscuro', swatch: ['#1f2227', '#4a515c', '#0b0d10'], terreno: 'sombra' },
  foto: { name: 'Foto satelital', help: 'Campos, sierras, ríos y ciudades vistos desde el satélite, con nombres encima. Son fotos sin nubes de 2016: no muestran el tiempo de ahora.', styleUrl: 'https://tiles.openfreemap.org/styles/dark', tone: 'oscuro', swatch: ['#4d5b38', '#1d3444', '#8a7a55'], foto: true },
};

/** Sentinel-2 sin nubes. 2016 es CC BY 4.0 (2017 también, pero no cubre Sudamérica); de 2018 en adelante no permiten uso comercial. */
function ponerFoto(style: StyleSpecification) {
  style.sources['nb-foto'] = {
    type: 'raster', tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'], tileSize: 256, maxzoom: 14,
    attribution: '<a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> por <a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> (contiene datos Copernicus Sentinel 2016 modificados), <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>',
  };
  style.layers = [{ id: 'nb-foto-fondo', type: 'background', paint: { 'background-color': '#26352c' } }, { id: 'nb-foto', type: 'raster', source: 'nb-foto' }, ...style.layers.filter((l) => l.type === 'symbol' || l.id.startsWith('boundary'))];
}

/** Qué mapa usar: el elegido, o el claro/oscuro según el tema. */
export const resolveBase = (theme: Theme, base: BaseId): Exclude<BaseId, 'auto'> => (base === 'auto' ? (theme === 'oscuro' ? 'dark' : 'positron') : base);

export interface PreparedStyle {
  style: StyleSpecification;
  /** Id de la primera capa que debe quedar por encima de los datos meteorológicos. */
  beforeId: string | undefined;
}

/** Capa vacía que marca el lugar de los datos: lo de abajo es el terreno y lo de arriba, límites y nombres. Está en todos los fondos. */
export const ANCLA = 'nb-ancla';

const cache = new Map<string, Promise<StyleSpecification>>();

/**
 * `enhanced`: provincias y países con línea propia (visible desde zoom 3) y capitales y ciudades grandes
 * resaltadas. Apagado se ve el mapa base tal cual lo publica OpenFreeMap.
 */
export async function loadBasemap(theme: Theme, enhanced = true, base: BaseId = 'auto', pueblos: Pueblos = 'normal'): Promise<PreparedStyle> {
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
  // Los límites (provincias/países) y todas las etiquetas quedan arriba de las nubes y de los avisos; las rutas, abajo (en
  // el mapa oscuro son líneas negras y rayaban los colores del satélite).
  const arriba = (l: LayerSpecification) => l.id.startsWith('boundary') || l.type === 'symbol';
  style.layers = [...style.layers.filter((l) => !arriba(l)), ...style.layers.filter(arriba)];
  if (bm.foto) ponerFoto(style);
  if (bm.terreno) await (await import('./terreno.ts')).ponerTerreno(style, bm.terreno, bm.tone);
  if (enhanced) enhance(style, bm.tone, pueblos);
  const i = style.layers.findIndex(arriba);
  style.layers.splice(i < 0 ? style.layers.length : i, 0, { id: ANCLA, type: 'background', layout: { visibility: 'none' } });
  return { style, beforeId: ANCLA };
}

// ---------------- límites y ciudades resaltados ----------------

/** Capas del mapa base que se reemplazan por las propias (en los dos estilos de OpenFreeMap). */
const REPLACED = [
  'boundary_3', 'boundary_2', 'boundary_state', 'boundary_country_z0-4', 'boundary_country_z5-',
  'label_town', 'label_state', 'label_city', 'label_city_capital',
  'place_town', 'place_city', 'place_city_large', 'place_state',
];

const COLORS: Record<Theme, { prov: string; country: string; depto: string; halo: string; text: string; city: string; town: string; state: string; dot: string }> = {
  claro: { prov: '#1f2937', country: '#0b1220', depto: '#1e293b', halo: 'rgba(255,255,255,0.9)', text: '#111827', city: '#1f2937', town: '#374151', state: '#475569', dot: '#111827' },
  oscuro: { prov: '#e2e8f0', country: '#ffffff', depto: '#f8fafc', halo: 'rgba(2,6,23,0.9)', text: '#f8fafc', city: '#e2e8f0', town: '#cbd5e1', state: '#e2e8f0', dot: '#f8fafc' },
};

const SRC = 'openmaptiles';
const LIMITES = 'nb-limites';
/** Dirección completa: el mapa lo pide desde otro hilo. El nombre cambia con cada versión, así que se baja una sola vez. */
export const limites = () => new URL(limitesUrl, location.href).href;
const isCapital = ['match', ['get', 'capital'], [2, 4], true, false];
/** Prioridad al chocar etiquetas: capital del país, capitales de provincia, después por tamaño (rank). */
const SORT = ['case', ['==', ['get', 'capital'], 2], 0, ['==', ['get', 'capital'], 4], 1, ['+', 2, ['coalesce', ['get', 'rank'], 10]]];

function enhance(style: StyleSpecification, theme: Theme, pueblos: Pueblos) {
  const c = COLORS[theme];
  const pz = PLACE_ZOOM[pueblos];
  for (const l of style.layers) if (REPLACED.includes(l.id)) l.layout = { ...l.layout, visibility: 'none' };
  const land = ['!=', ['get', 'maritime'], 1];
  // Provincias y departamentos salen de un archivo nuestro que queda guardado en el equipo (scripts/build-limites.mjs): están desde el
  // primer momento y a cualquier distancia. De cerca, donde hace falta más detalle, siguen los del mapa de fondo.
  style.sources[LIMITES] = { type: 'geojson', data: limites(), tolerance: 0.6, buffer: 16, attribution: 'Municipios de Brasil: IBGE' };
  const zoom = (...xs: number[]) => ['interpolate', ['linear'], ['zoom'], ...xs] as never;
  const nuestros = (...p: string[]) => ({ source: LIMITES, filter: ['match', ['get', 'p'], p, true, false] as never });
  const delFondo = (...n: number[]) => ({ source: SRC, 'source-layer': 'boundary', filter: ['all', ['match', ['get', 'admin_level'], n, true, false], land] as never });
  /** Línea oscura con borde claro (de noche, al revés): se distingue sobre cualquier color de nube, del gris al bordó. El borde va recién de cerca. */
  const doble = (id: string, de: ReturnType<typeof nuestros> | ReturnType<typeof delFondo>, color: string, [z0, z1]: [number, number], borde: [number, number], ancho: number[], ver: number[]): LayerSpecification[] => {
    const base = { type: 'line' as const, ...de, maxzoom: z1, layout: { 'line-join': 'round' as const } }, mas = (d: number) => zoom(...ancho.map((v, k) => (k % 2 ? v + d : v)));
    const [desde, o] = borde;
    return [
      { ...base, id: `${id}-halo`, minzoom: Math.max(z0, desde), paint: { 'line-color': c.halo, 'line-width': mas(2.1), 'line-opacity': zoom(desde, 0, desde + 1, o) } },
      { ...base, id, minzoom: z0, paint: { 'line-color': color, 'line-width': mas(0), 'line-opacity': zoom(...ver) } },
    ] as LayerSpecification[];
  };
  const W_DEPTO = [2, 0.35, 4, 0.5, 5, 0.75, 7, 1.2, 9, 1.5, 12, 1.9], W_PROV = [2, 0.6, 4, 1.1, 7, 2, 12, 3];
  const lines: LayerSpecification[] = [
    // Los municipios de Brasil son mucho más chicos: de lejos van más suaves, para que no tapen las nubes.
    ...doble('nb-depto-br', nuestros('br'), c.depto, [2, 24], [5.6, 0.65], W_DEPTO, [2, 0.05, 4, 0.22, 5, 0.4, 6.2, 1]),
    ...doble('nb-depto-lejos', nuestros('ar', 'cl'), c.depto, [2, 9], [4.8, 0.65], W_DEPTO, [2, 0.3, 4, 0.5, 5.2, 1]),
    // Departamentos/partidos: ayudan a ubicarse (y los avisos del SMN van por departamento).
    ...doble('nb-depto', delFondo(5, 6), c.depto, [9, 24], [4.8, 0.65], W_DEPTO, [9, 1]),
    ...doble('nb-prov-lejos', nuestros('pr'), c.prov, [2, 7], [3, 0.75], W_PROV, [2, 0.8, 4, 1]),
    ...doble('nb-prov', delFondo(4), c.prov, [7, 24], [3, 0.75], W_PROV, [7, 1]),
    {
      id: 'nb-country', type: 'line', source: SRC, 'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], land, ['!=', ['get', 'disputed'], 1]] as never,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': c.country, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.1, 6, 2.4, 12, 3.8] as never },
    },
  ];
  // Las líneas van justo después de los límites del mapa base: por encima de avisos y lluvia, debajo de los nombres.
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
  const dot = (id: string, minzoom: number, filter: unknown, r: number[], color = c.dot): LayerSpecification => ({
    id, type: 'circle', source: SRC, 'source-layer': 'place', minzoom, maxzoom: 11, filter: filter as never,
    paint: { 'circle-color': color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], ...r] as never, 'circle-stroke-color': c.halo, 'circle-stroke-width': 1.2 },
  });
  const isTown = ['==', ['get', 'class'], 'town'];
  const isVillage = ['==', ['get', 'class'], 'village'];
  style.layers.push(
    {
      id: 'nb-state', type: 'symbol', source: SRC, 'source-layer': 'place', minzoom: 4, maxzoom: 8,
      filter: ['all', point, ['==', ['get', 'class'], 'state']] as never,
      layout: { ...text(['interpolate', ['linear'], ['zoom'], 4, 10, 7, 13], 'Noto Sans Italic'), 'text-transform': 'uppercase', 'text-letter-spacing': 0.18 },
      paint: { ...paint(c.state), 'text-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 7.5, 0.75] as never },
    },
    // Parajes y pueblos chicos: los más tenues, solo si se pidieron.
    ...(pz.village < 99
      ? [
          dot('nb-village-dot', pz.village, ['all', point, isVillage], [pz.village, 1.2, 11, 2.4], c.town),
          {
            id: 'nb-village', type: 'symbol', source: SRC, 'source-layer': 'place', minzoom: pz.village,
            filter: ['all', point, isVillage] as never,
            layout: { ...text(['interpolate', ['linear'], ['zoom'], pz.village, 9.5, 12, 12.5], 'Noto Sans Regular'), ...near },
            paint: paint(c.town, 1.5),
          } as LayerSpecification,
        ]
      : []),
    // Pueblos con punto y nombre: lo que más ayuda a ubicar una tormenta.
    dot('nb-town-dot', pz.town, ['all', point, isTown], [pz.town, 1.6, 10, 3]),
    {
      id: 'nb-town', type: 'symbol', source: SRC, 'source-layer': 'place', minzoom: pz.town,
      filter: ['all', point, isTown] as never,
      layout: { ...text(['interpolate', ['linear'], ['zoom'], pz.town, 10.5, 9, 13, 12, 15.5], 'Noto Sans Bold'), ...near },
      paint: paint(c.city, 2),
    },
    {
      id: 'nb-city', type: 'symbol', source: SRC, 'source-layer': 'place', minzoom: pz.city,
      filter: ['all', point, ['==', ['get', 'class'], 'city'], ['!', isCapital]] as never,
      layout: { ...text(['interpolate', ['linear'], ['zoom'], 5, 11.5, 10, 16], 'Noto Sans Bold'), ...near },
      paint: paint(c.city, 2.1),
    },
    dot('nb-city-dot', pz.city, ['all', point, ['==', ['get', 'class'], 'city'], ['!', isCapital]], [5, 2, 9, 3.4]),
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
