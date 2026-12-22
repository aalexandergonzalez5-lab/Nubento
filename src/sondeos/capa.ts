/** Los observatorios que sueltan globos, en el mapa: se ven mientras se mira la pestaña Sondeos. */
import type { GeoJSONSource, Map as MlMap, PointLike } from 'maplibre-gl';
import type { SondeosResponse } from '../../shared/sondeos.ts';
import type { Theme } from '../map/basemaps.ts';
import { capeColorSondeo } from './texto.ts';

const SRC = 'nb-sondeos', CAPA = 'nb-sondeos-punto';
/** Día en hora argentina (UTC−3). */
const dia = (t: number) => Math.floor((t - 3 * 3600_000) / 86_400_000);
const RECIENTE = 26 * 3600_000;

export function ponerSondeos(map: MlMap, es: SondeosResponse['estaciones'] | null, elegida: string | null, theme: Theme, now: number) {
  const data = {
    type: 'FeatureCollection' as const,
    features: (es ?? []).filter((e) => e.sondeos.length).map((e) => {
      const s = e.sondeos[0], nuevo = now - Date.parse(s.t) < RECIENTE;
      return { type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [e.lon, e.lat] }, properties: { id: e.id, c: nuevo ? capeColorSondeo(s.cape) : '#94a3b8', sel: e.id === elegida, tx: nuevo ? (s.cape !== null ? `CAPE ${s.cape}${dia(Date.parse(s.t)) === dia(now) ? '' : ' (ayer)'}` : 'Sondeo') : 'sin sondeo de hoy' } };
    }),
  };
  const src = map.getSource(SRC) as GeoJSONSource | undefined;
  if (src) return void src.setData(data);
  if (!es) return;
  const osc = theme === 'oscuro';
  map.addSource(SRC, { type: 'geojson', data });
  map.addLayer({ id: CAPA, type: 'circle', source: SRC, paint: { 'circle-color': ['get', 'c'], 'circle-radius': ['case', ['get', 'sel'], 12, 8], 'circle-stroke-color': ['case', ['get', 'sel'], osc ? '#ffffff' : '#0f172a', '#ffffff'], 'circle-stroke-width': ['case', ['get', 'sel'], 3, 2] } });
  map.addLayer({ id: 'nb-sondeos-texto', type: 'symbol', source: SRC, layout: { 'text-field': ['get', 'tx'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': osc ? '#f8fafc' : '#0f172a', 'text-halo-color': osc ? '#0f172a' : '#ffffff', 'text-halo-width': 1.6 } });
}

export function sondeoEn(map: MlMap, p: { x: number; y: number }): string | null {
  if (!map.getLayer(CAPA)) return null;
  const box: [PointLike, PointLike] = [[p.x - 12, p.y - 12], [p.x + 12, p.y + 12]];
  const f = map.queryRenderedFeatures(box, { layers: [CAPA] })[0];
  return f ? String(f.properties.id) : null;
}
