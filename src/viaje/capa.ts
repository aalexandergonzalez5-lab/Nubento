/** El viaje en el mapa: el recorrido y, con color, las partes donde hay algo. */
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { sePinta, type RutaViaje, type ViajeResponse } from '../../shared/viaje.ts';
import { recorte } from './linea.ts';

const SRC = 'nb-viaje';
export const NIVEL_COLOR = ['#1657c4', '#facc15', '#f97316', '#dc2626'] as const;

export function ponerViaje(map: MlMap, v: { r: ViajeResponse; ruta: RutaViaje } | null) {
  const f = (geometry: object, properties: object) => ({ type: 'Feature' as const, geometry, properties });
  const linea = (c: [number, number][], n: number) => f({ type: 'LineString', coordinates: c }, { n, c: NIVEL_COLOR[n] });
  const data = {
    type: 'FeatureCollection' as const,
    features: v
      ? [
          linea(v.ruta.linea, 0),
          ...v.ruta.tramos.filter(sePinta).sort((a, b) => a.nivel - b.nivel).map((t) => linea(recorte(v.ruta.linea, t.desde, t.hasta), t.nivel)).filter((x) => (x.geometry as { coordinates: unknown[] }).coordinates.length > 1),
          f({ type: 'Point', coordinates: v.ruta.linea[0] }, { tx: `Salida\n${v.r.de.nombre.split(',')[0]}` }),
          f({ type: 'Point', coordinates: v.ruta.linea[v.ruta.linea.length - 1] }, { tx: `Llegada\n${v.r.a.nombre.split(',')[0]}` }),
        ]
      : [],
  };
  const src = map.getSource(SRC) as GeoJSONSource | undefined;
  if (src) return void src.setData(data as never);
  if (!v) return;
  map.addSource(SRC, { type: 'geojson', data: data as never });
  const deLinea = ['==', ['geometry-type'], 'LineString'] as never;
  const dePunto = ['==', ['geometry-type'], 'Point'] as never;
  const ancho = (x: number) => ['interpolate', ['linear'], ['zoom'], 5, x, 10, x * 1.7] as never;
  const layout = { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'n'] } as never;
  map.addLayer({ id: 'nb-viaje-borde', type: 'line', source: SRC, filter: deLinea, layout, paint: { 'line-color': '#fff', 'line-width': ancho(7.5) } });
  map.addLayer({ id: 'nb-viaje-linea', type: 'line', source: SRC, filter: deLinea, layout, paint: { 'line-color': ['get', 'c'], 'line-width': ancho(4.5) } });
  map.addLayer({ id: 'nb-viaje-punta', type: 'circle', source: SRC, filter: dePunto, paint: { 'circle-radius': 7, 'circle-color': '#fff', 'circle-stroke-color': '#0a1838', 'circle-stroke-width': 3.5 } });
  map.addLayer({
    id: 'nb-viaje-texto', type: 'symbol', source: SRC, filter: dePunto,
    layout: { 'text-field': ['get', 'tx'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-allow-overlap': true },
    paint: { 'text-color': '#0a1838', 'text-halo-color': '#fff', 'text-halo-width': 2 },
  });
}
