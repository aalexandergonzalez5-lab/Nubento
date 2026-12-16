/**
 * Mapas base. Para cambiar de proveedor (p. ej. teselas propias con PMTiles
 * o un servidor OpenFreeMap self-hosted) alcanza con agregar una entrada acá:
 * el resto de la app solo conoce `beforeId` (dónde insertar capas meteorológicas).
 */
import type { StyleSpecification, LayerSpecification } from 'maplibre-gl';

export type Theme = 'claro' | 'oscuro';

interface Basemap {
  styleUrl: string;
}

const BASEMAPS: Record<Theme, Basemap> = {
  claro: { styleUrl: 'https://tiles.openfreemap.org/styles/positron' },
  oscuro: { styleUrl: 'https://tiles.openfreemap.org/styles/dark' },
};

export interface PreparedStyle {
  style: StyleSpecification;
  /** Id de la primera capa que debe quedar por encima de los datos meteorológicos. */
  beforeId: string | undefined;
}

const cache = new Map<Theme, Promise<StyleSpecification>>();

export async function loadBasemap(theme: Theme): Promise<PreparedStyle> {
  if (!cache.has(theme)) {
    cache.set(
      theme,
      fetch(BASEMAPS[theme].styleUrl).then((r) => {
        if (!r.ok) throw new Error(`No se pudo cargar el mapa base (${r.status})`);
        return r.json();
      }),
    );
  }
  const style = structuredClone(await cache.get(theme)!) as StyleSpecification;
  style.layers = style.layers.map(spanishLabels);
  // Los límites (provincias/países) y todas las etiquetas quedan arriba de los avisos.
  const before = style.layers.find((l) => l.id.startsWith('boundary') || l.type === 'symbol');
  return { style, beforeId: before?.id };
}

/** Nombre en español si existe (p. ej. "Islas Malvinas"), si no, el latino/local. */
const NAME_ES = ['coalesce', ['get', 'name:es'], ['get', 'name:latin'], ['get', 'name']];

function spanishLabels(layer: LayerSpecification): LayerSpecification {
  if (layer.type !== 'symbol' || !layer.layout?.['text-field']) return layer;
  const tf = JSON.stringify(layer.layout['text-field']);
  if (!tf.includes('name')) return layer; // p. ej. números de ruta (ref)
  return { ...layer, layout: { ...layer.layout, 'text-field': NAME_ES as never } };
}
