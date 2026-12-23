/**
 * Cambia el mapa de fondo sin rearmar el mapa: saca las capas del fondo viejo y pone las del nuevo. Las nubes, los
 * rayos y los avisos no se tocan (con `setStyle` había que bajarlos y dibujarlos de nuevo, y se trababa todo).
 */
import type { Map as MlMap } from 'maplibre-gl';
import { ANCLA, type PreparedStyle } from './basemaps.ts';

/** Devuelve false si no se puede (otra tipografía o el estilo todavía no cargó): ahí hay que usar `setStyle`. */
export function cambiarFondo(map: MlMap, viejo: PreparedStyle, nuevo: PreparedStyle): boolean {
  const a = viejo.style, b = nuevo.style;
  if (!map.getLayer(ANCLA) || a.glyphs !== b.glyphs) return false;
  for (const l of a.layers) if (l.id !== ANCLA && map.getLayer(l.id)) map.removeLayer(l.id);
  const igual = (id: string) => JSON.stringify(a.sources[id]) === JSON.stringify(b.sources[id]);
  for (const id of Object.keys(a.sources)) if (!igual(id) && map.getSource(id)) map.removeSource(id);
  for (const [id, s] of Object.entries(b.sources)) if (!map.getSource(id)) map.addSource(id, s);
  if (JSON.stringify(a.sprite) !== JSON.stringify(b.sprite)) map.setSprite((b.sprite as string | undefined) ?? null);
  // Lo que quedó es lo nuestro: [nubes, avisos…, ancla, rótulos…]. El fondo va abajo de todo y sus nombres, justo arriba del ancla.
  const orden = map.getLayersOrder(), abajo = orden[0], arriba = orden[orden.indexOf(ANCLA) + 1];
  let antes: string | undefined = abajo;
  for (const l of b.layers) {
    if (l.id === ANCLA) antes = arriba;
    else map.addLayer(l, antes);
  }
  return true;
}
