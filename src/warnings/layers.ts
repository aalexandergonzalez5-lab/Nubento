import type { Map as MlMap, ExpressionSpecification, GeoJSONSource } from 'maplibre-gl';
import type { WarningFeature } from '../../shared/warnings.ts';
import type { Theme } from '../map/basemaps.ts';
import { dissolveByLevel, type LevelFill } from './disolver.ts';
import { LEVEL_ORDER, acpType } from './logic.ts';

const SRC = 'nb-warnings';
/** Relleno de las alertas fundido por nivel (sin superposiciones): ver dissolveByLevel. */
const SRC_FILL = 'nb-warnings-fill';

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

/**
 * ACP: colores propios, intensos y fuera de los de las alertas (amarillo/naranja/rojo apagado), para no confundirse
 * con ellas ni con el radar. Severas: violeta intenso. El resto (tormentas fuertes, lluvias…): rojo intenso.
 */
export const ACP_COLORS = { severas: '#a21cff', fuertes: '#ff1f3d' } as const;

const byAcp: ExpressionSpecification = ['match', ['get', 'acpType'], 'severas', ACP_COLORS.severas, ACP_COLORS.fuertes];

/** Transparencia del relleno de los ACP (0 = solo borde; el relleno invisible igual sirve para tocarlos). */
const acpFillOpacity = (relleno: boolean): ExpressionSpecification =>
  ['case', ['==', ['get', 'older'], true], relleno ? 0.08 : 0, relleno ? 0.22 : 0];

const sortKey: ExpressionSpecification = [
  'match', ['get', 'level'], 'rojo', LEVEL_ORDER.rojo, 'naranja', LEVEL_ORDER.naranja, 'amarillo', LEVEL_ORDER.amarillo, 0,
];

/** Capas para tocar un aviso: el relleno visible de las alertas está fundido y no sabe de qué aviso es. */
export const WARNING_FILL_LAYERS = ['nb-alert-hit', 'nb-acp-fill'];

/** Agrega fuente y capas. Se llama de nuevo tras cada cambio de estilo (tema). */
export function addWarningLayers(map: MlMap, beforeId: string | undefined, theme: Theme, acpRelleno = false) {
  const dark = theme === 'oscuro';
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0.5 });
  map.addSource(SRC_FILL, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0.5 });

  const isAcp: ExpressionSpecification = ['==', ['get', 'kind'], 'acp'];
  const isAlert: ExpressionSpecification = ['!=', ['get', 'kind'], 'acp'];

  // Relleno: una sola forma por nivel, sin superposiciones. Así cada nivel tiene siempre el mismo tono (antes, donde se
  // pisaban dos alertas naranjas los rellenos transparentes se sumaban y parecía rojo).
  map.addLayer(
    {
      id: 'nb-alert-fill',
      type: 'fill',
      source: SRC_FILL,
      paint: { 'fill-color': byLevel('fill'), 'fill-opacity': dark ? 0.4 : 0.34 },
    },
    beforeId,
  );
  // Invisible: solo para saber qué aviso se tocó.
  map.addLayer(
    {
      id: 'nb-alert-hit',
      type: 'fill',
      source: SRC,
      filter: isAlert,
      layout: { 'fill-sort-key': sortKey },
      paint: { 'fill-color': '#000', 'fill-opacity': 0 },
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
  // ACP: solo borde (el relleno es opcional), fino pero marcado: línea de color intenso con un contorno de contraste
  // (oscuro en el tema claro, claro en el oscuro) que la despega del radar y de las alertas.
  // Un ACP reemplazado por otro más nuevo va punteado y más fino.
  const older: ExpressionSpecification = ['==', ['get', 'older'], true];
  map.addLayer(
    {
      id: 'nb-acp-fill',
      type: 'fill',
      source: SRC,
      filter: isAcp,
      layout: { 'fill-sort-key': ['case', older, 0, 1] },
      paint: { 'fill-color': byAcp, 'fill-opacity': acpFillOpacity(acpRelleno) },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: 'nb-acp-halo',
      type: 'line',
      source: SRC,
      filter: ['all', isAcp, ['!', older]],
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': dark ? '#f8fafc' : '#111827',
        'line-opacity': 0.85,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 2.6, 9, 4.6],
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
      paint: { 'line-color': byAcp, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.4, 9, 2.6] },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: 'nb-acp-older-line',
      type: 'line',
      source: SRC,
      filter: ['all', isAcp, older],
      paint: { 'line-color': byAcp, 'line-opacity': 0.8, 'line-width': 1.2, 'line-dasharray': [2, 2] },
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

/** Prende o apaga el relleno de los ACP sin rehacer las capas. */
export function setAcpRelleno(map: MlMap, relleno: boolean) {
  if (map.getLayer('nb-acp-fill')) map.setPaintProperty('nb-acp-fill', 'fill-opacity', acpFillOpacity(relleno));
}

let fillKey = '';
let fillSeq = 0;
let fillData: LevelFill[] = [];
let worker: Worker | null | undefined;

function dissolveAsync(alerts: WarningFeature[]): Promise<LevelFill[]> {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./disolver.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
  }
  const w = worker;
  if (!w) return Promise.resolve(dissolveByLevel(alerts));
  return new Promise((resolve) => {
    const id = fillSeq;
    const done = (e: MessageEvent<{ id: number; out: LevelFill[] }>) => {
      if (e.data.id !== id) return;
      w.removeEventListener('message', done);
      resolve(e.data.out);
    };
    w.addEventListener('message', done);
    // Solo lo que hace falta para fundir (los textos de cada aviso no viajan).
    w.postMessage({ id, features: alerts.map((f) => ({ level: f.properties.level, geometry: f.geometry })) });
  });
}

export function setWarningData(map: MlMap, features: WarningFeature[], selectedKeys: Set<string>, olderAcp = new Set<string>()) {
  const src = map.getSource(SRC) as GeoJSONSource | undefined;
  if (!src) return;
  // Fundir cuesta (~0,1 s con todas las alertas en una compu, más en un celular): se hace en un worker y solo si
  // cambió qué alertas se ven (no al seleccionar una).
  const alerts = features.filter((f) => f.properties.kind !== 'acp' && f.geometry);
  const key = alerts.map((f) => f.properties.id).join('|');
  const put = () => (map.getSource(SRC_FILL) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: fillData as never });
  if (key === fillKey) return void put();
  fillKey = key;
  const seq = ++fillSeq;
  void dissolveAsync(alerts).then((out) => {
    if (seq !== fillSeq) return; // llegó otro pedido mientras tanto
    fillData = out;
    put();
  });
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
