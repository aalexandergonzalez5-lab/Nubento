/** Estaciones de río en el mapa: un punto por estación, con el color de su estado y la altura al acercarse. */
import type { GeoJSONSource, Map as MlMap, PointLike } from 'maplibre-gl';
import type { EstacionRio } from '../../shared/rios.ts';
import type { Theme } from '../map/basemaps.ts';

export const RIO_COLORES = { normal: '#2f8fd8', atencion: '#facc15', alerta: '#f97316', evacuacion: '#dc2626', sin: '#94a3b8' } as const;
export const rioColor = (e: EstacionRio['estado']) => (e === null ? RIO_COLORES.sin : [RIO_COLORES.normal, RIO_COLORES.atencion, RIO_COLORES.alerta, RIO_COLORES.evacuacion][e]);

const SRC = 'nb-rios';
const CAPAS = ['nb-rios-base', 'nb-rios-alto'];

export function ponerRios(map: MlMap, es: EstacionRio[] | null, elegida: string | null, theme: Theme) {
  const data = {
    type: 'FeatureCollection' as const,
    features: (es ?? [])
      .filter((e) => e.lon !== null && e.lat !== null)
      .map((e) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [e.lon!, e.lat!] },
        properties: {
          id: e.id,
          e: e.estado ?? -1,
          c: rioColor(e.estado),
          sel: e.id === elegida,
          tx: `${e.nombre}${e.h !== null ? `\n${e.h.toFixed(2).replace('.', ',')} m${e.d24 === null || Math.abs(e.d24) < 0.01 ? '' : e.d24 > 0 ? ' ▲' : ' ▼'}` : ''}`,
        },
      })),
  };
  const src = map.getSource(SRC) as GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
    return;
  }
  if (!es) return;
  map.addSource(SRC, { type: 'geojson', data });
  const alto = ['>=', ['get', 'e'], 2] as const;
  const circulo = (id: string, filter: unknown, minzoom: number, r: number) =>
    map.addLayer({
      id,
      type: 'circle',
      source: SRC,
      minzoom,
      filter: filter as never,
      layout: { 'circle-sort-key': ['get', 'e'] },
      paint: {
        'circle-color': ['get', 'c'],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['case', ['get', 'sel'], r + 2, r * 0.7], 9, ['case', ['get', 'sel'], r + 5, r + 1.5]],
        'circle-stroke-color': ['case', ['get', 'sel'], theme === 'oscuro' ? '#ffffff' : '#0f172a', '#ffffff'],
        'circle-stroke-width': ['case', ['get', 'sel'], 3, 1.5],
      },
    });
  // Las normales y las que no tienen nivel de referencia aparecen al acercarse; las altas, siempre.
  circulo('nb-rios-base', ['!', alto], 5.5, 5);
  circulo('nb-rios-alto', alto, 0, 6.5);
  map.addLayer({
    id: 'nb-rios-texto',
    type: 'symbol',
    source: SRC,
    minzoom: 7,
    layout: {
      'text-field': ['get', 'tx'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 11.5,
      'text-offset': [0, 1],
      'text-anchor': 'top',
      'symbol-sort-key': ['-', 0, ['get', 'e']],
    },
    paint: { 'text-color': theme === 'oscuro' ? '#f8fafc' : '#0f172a', 'text-halo-color': theme === 'oscuro' ? '#0f172a' : '#ffffff', 'text-halo-width': 1.6 },
  });
}

/** Estación tocada (con margen para el dedo), o null. */
export function rioEn(map: MlMap, p: { x: number; y: number }): string | null {
  const ls = CAPAS.filter((l) => map.getLayer(l));
  if (!ls.length) return null;
  const box: [PointLike, PointLike] = [[p.x - 9, p.y - 9], [p.x + 9, p.y + 9]];
  let best: { id: string; d: number } | null = null;
  for (const f of map.queryRenderedFeatures(box, { layers: ls })) {
    const q = map.project((f.geometry as unknown as { coordinates: [number, number] }).coordinates);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (!best || d < best.d) best = { id: String(f.properties.id), d };
  }
  return best?.id ?? null;
}
