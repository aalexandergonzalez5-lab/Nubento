import type { Map as MlMap, ExpressionSpecification, GeoJSONSource } from 'maplibre-gl';
import type { WarningFeature } from '../../shared/warnings.ts';
import type { Theme } from '../map/basemaps.ts';
import { LEVEL_ORDER, acpType } from './logic.ts';

const SRC = 'nb-warnings';

export const LEVEL_COLORS = {
  amarillo: { fill: '#facc15', line: '#a16207' },
  naranja: { fill: '#f97316', line: '#9a3412' },
  rojo: { fill: '#dc2626', line: '#7f1d1d' },
  desconocido: { fill: '#94a3b8', line: '#475569' },
} as const;

const byLevel = (k: 'fill' | 'line'): ExpressionSpecification => [
  'match',
  ['get', 'level'],
  'amarillo', LEVEL_COLORS.amarillo[k],
  'naranja', LEVEL_COLORS.naranja[k],
  'rojo', LEVEL_COLORS.rojo[k],
  LEVEL_COLORS.desconocido[k],
];

const byAcp = (k: 'fill' | 'line'): ExpressionSpecification => [
  'match', ['get', 'acpType'], 'severas', LEVEL_COLORS.rojo[k], LEVEL_COLORS.naranja[k],
];

const sortKey: ExpressionSpecification = [
  'match', ['get', 'level'], 'rojo', LEVEL_ORDER.rojo, 'naranja', LEVEL_ORDER.naranja, 'amarillo', LEVEL_ORDER.amarillo, 0,
];

export const WARNING_FILL_LAYERS = ['nb-alert-fill', 'nb-acp-fill'];

/** Agrega fuente y capas. Se llama de nuevo tras cada cambio de estilo (tema). */
export function addWarningLayers(map: MlMap, beforeId: string | undefined, theme: Theme) {
  const dark = theme === 'oscuro';
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0.5 });

  const isAcp: ExpressionSpecification = ['==', ['get', 'kind'], 'acp'];
  const isAlert: ExpressionSpecification = ['!=', ['get', 'kind'], 'acp'];

  map.addLayer(
    {
      id: 'nb-alert-fill',
      type: 'fill',
      source: SRC,
      filter: isAlert,
      layout: { 'fill-sort-key': sortKey },
      paint: { 'fill-color': byLevel('fill'), 'fill-opacity': dark ? 0.4 : 0.34 },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: 'nb-alert-line',
      type: 'line',
      source: SRC,
      filter: isAlert,
      layout: { 'line-join': 'round', 'line-sort-key': sortKey },
      paint: {
        'line-color': byLevel(dark ? 'fill' : 'line'),
        'line-opacity': 0.65,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 7, 1, 10, 1.6],
      },
    },
    beforeId,
  );
  // ACP: más opacos, con borde grueso y halo para que se distingan de las alertas. Color por tipo:
  // tormentas fuertes naranja, tormentas severas rojo. Un ACP tapado por otro más nuevo va tenue y punteado.
  const older: ExpressionSpecification = ['==', ['get', 'older'], true];
  map.addLayer(
    {
      id: 'nb-acp-fill',
      type: 'fill',
      source: SRC,
      filter: isAcp,
      layout: { 'fill-sort-key': ['case', older, 0, 1] },
      paint: { 'fill-color': byAcp('fill'), 'fill-opacity': ['case', older, 0.14, 0.5] },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: 'nb-acp-halo',
      type: 'line',
      source: SRC,
      filter: isAcp,
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': dark ? '#0b1220' : '#ffffff',
        'line-opacity': ['case', older, 0, 1],
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 3.5, 9, 6.5],
      },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: 'nb-acp-line',
      type: 'line',
      source: SRC,
      filter: ['all', isAcp, ['!', older]],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': byAcp('line'), 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.8, 9, 3.5] },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: 'nb-acp-older-line',
      type: 'line',
      source: SRC,
      filter: ['all', isAcp, older],
      paint: { 'line-color': byAcp('line'), 'line-width': 1.6, 'line-dasharray': [2, 2] },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: 'nb-selected',
      type: 'line',
      source: SRC,
      filter: ['==', ['get', 'selected'], true],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': dark ? '#f8fafc' : '#0f172a', 'line-width': 2.4 },
    },
    beforeId,
  );
}

export function setWarningData(map: MlMap, features: WarningFeature[], selectedKeys: Set<string>, olderAcp = new Set<string>()) {
  const src = map.getSource(SRC) as GeoJSONSource | undefined;
  if (!src) return;
  src.setData({
    type: 'FeatureCollection',
    features: features
      .filter((f) => f.geometry)
      .map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          selected: selectedKeys.has(f.properties.id),
          older: olderAcp.has(f.properties.id),
          acpType: f.properties.kind === 'acp' ? acpType(f.properties.event) : null,
        },
      })) as never,
  });
}
