import type { Map as MlMap, ExpressionSpecification, GeoJSONSource } from 'maplibre-gl';
import type { WarningFeature } from '../../shared/warnings.ts';
import type { Theme } from '../map/basemaps.ts';
import type { LevelFill } from './disolver.ts';
import { LEVEL_ORDER, acpType } from './logic.ts';
import { CHICOS, ICONOS, type Icono } from './iconos.ts';
import { insignias, type Insignia } from './insignias.ts';

const SRC = 'nb-warnings';
/** Relleno de las alertas fundido por nivel (sin superposiciones): ver dissolveByLevel. */
const SRC_FILL = 'nb-warnings-fill';
/** Ícono de cada alerta: el fenómeno y, más chico, qué más puede traer. */
const SRC_ICO = 'nb-warnings-ico';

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
 * con ellas ni con la lluvia. Severas: violeta intenso. El resto (tormentas fuertes, lluvias…): rojo intenso.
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
export function addWarningLayers(map: MlMap, beforeId: string | undefined, theme: Theme, acpRelleno = false, simbolos = false) {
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
  // Con la carta sinóptica encima del satélite, las nubes tapan el relleno: el contorno de cada nivel se ve igual.
  for (const [id, color, ancho] of [['nb-alert-borde0', dark ? '#0b1220' : '#ffffff', 4.2], ['nb-alert-borde', byLevel('fill'), 2.2]] as const)
    map.addLayer({ id, type: 'line', source: SRC_FILL, layout: { visibility: 'none', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': ancho, 'line-opacity': id === 'nb-alert-borde' ? 1 : 0.8 } }, beforeId);
  // ACP: solo borde (el relleno es opcional), fino pero marcado: línea de color intenso con un contorno de contraste
  // (oscuro en el tema claro, claro en el oscuro) que la despega de la lluvia y de las alertas.
  // Un ACP reemplazado por otro más nuevo va punteado y más fino.
  map.addSource(SRC_ICO, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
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
  // Arriba de todo. Si dos se pisan, queda el nivel más alto; al acercar el mapa aparecen los demás.
  map.addLayer({
    id: 'nb-alert-ico',
    type: 'symbol',
    source: SRC_ICO,
    layout: {
      visibility: simbolos ? 'visible' : 'none',
      'icon-image': ['get', 'img'],
      'icon-offset': ['get', 'off'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.62, 5, 0.82, 7, 1],
      'icon-padding': 5,
      'symbol-sort-key': ['get', 'orden'],
    },
  });
}

const TINTA = '#101a33';
/** Color de cada ícono chico, sobre blanco. */
const CHICO: Partial<Record<Icono, string>> = { lluvia: '#1657c4', granizo: '#0e7490', viento: '#4b5a7a', nieve: '#0284c7', tormenta: '#6d28d9' };
const FONDO = (c: Insignia['color']) => (c === 'acp-severas' ? ACP_COLORS.severas : c === 'acp-fuertes' ? ACP_COLORS.fuertes : LEVEL_COLORS[c].fill);

/** Dibuja el ícono a 3x: un círculo del color del nivel y, a la derecha, una tira blanca con lo que puede traer. */
function dibujar(i: Pick<Insignia, 'icono' | 'trae' | 'color'>): ImageData {
  const D = 30, CH = 17, B = 2;
  const w = D + B * 2 + (i.trae.length ? i.trae.length * CH + 6 : 0), h = D + B * 2;
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * 3);
  c.height = h * 3;
  const g = c.getContext('2d')!;
  g.scale(3, 3);
  g.lineCap = g.lineJoin = 'round';
  const pinta = (ico: Icono, x: number, y: number, l: number, tinta: string, fondo: string, chico = false) => {
    g.save();
    g.translate(x, y);
    g.scale(l / 24, l / 24);
    g.strokeStyle = g.fillStyle = tinta;
    for (const [m, d] of (chico && CHICOS[ico]) || ICONOS[ico]) {
      const p = new Path2D(d);
      if (m === 'h') {
        g.strokeStyle = fondo;
        g.lineWidth = 3.4;
        g.stroke(p);
        g.strokeStyle = tinta;
      }
      g.lineWidth = 2.3;
      if (m === 's') g.stroke(p);
      else g.fill(p);
    }
    g.restore();
  };
  const m = h / 2;
  if (i.trae.length) {
    g.beginPath();
    g.roundRect(m, m - 11, w - m - 1, 22, 11);
    g.fillStyle = '#fff';
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = 'rgb(16 26 51 / .35)';
    g.stroke();
    i.trae.forEach((x, n) => pinta(x, D + B * 2 + n * CH, m - 7.5, 15, CHICO[x] ?? TINTA, '#fff', true));
  }
  g.beginPath();
  g.arc(m, m, D / 2, 0, Math.PI * 2);
  g.fillStyle = FONDO(i.color);
  g.fill();
  g.lineWidth = B;
  g.strokeStyle = '#fff';
  g.stroke();
  pinta(i.icono, m - 10.5, m - 10.5, 21, i.color === 'rojo' || i.color.startsWith('acp') ? '#fff' : TINTA, FONDO(i.color));
  return g.getImageData(0, 0, c.width, c.height);
}

function ponerIconos(map: MlMap, fs: WarningFeature[], viejos: Set<string>) {
  const src = map.getSource(SRC_ICO) as GeoJSONSource | undefined;
  if (!src) return;
  src.setData({
    type: 'FeatureCollection',
    features: insignias(fs, viejos).map((i) => {
      const img = `nb-al-${i.icono}-${i.color}-${i.trae.join('.')}`;
      // Al cambiar el mapa base se pierden las imágenes: se reponen acá.
      if (!map.hasImage(img)) map.addImage(img, dibujar(i), { pixelRatio: 3 });
      return { type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: i.en }, properties: { img, orden: -i.orden, off: [0, i.fila * 34] } };
    }),
  });
}

/** Contorno marcado de las alertas, para verlas arriba de las nubes. */
export function setBordeAlertas(map: MlMap, on: boolean) {
  for (const id of ['nb-alert-borde0', 'nb-alert-borde']) if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') !== 'none') !== on) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}

/** Prende o apaga los símbolos sobre las zonas con aviso. */
export function setSimbolos(map: MlMap, on: boolean) {
  if (map.getLayer('nb-alert-ico')) map.setLayoutProperty('nb-alert-ico', 'visibility', on ? 'visible' : 'none');
}

/** Prende o apaga el relleno de los ACP sin rehacer las capas. */
export function setAcpRelleno(map: MlMap, relleno: boolean) {
  if (map.getLayer('nb-acp-fill')) map.setPaintProperty('nb-acp-fill', 'fill-opacity', acpFillOpacity(relleno));
}

/** Fundidos ya hechos: al animar, las mismas alertas vuelven en cada vuelta. */
const hechos = new Map<string, LevelFill[]>();
const HECHOS = 40;
let enCurso: Promise<void> = Promise.resolve();
/** Termina cuando el relleno que corresponde está en el mapa (para las capturas). */
export const avisosListos = () => enCurso;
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
  if (!w) return import('./disolver.ts').then((m) => m.dissolveByLevel(alerts));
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
  // Los avisos van siempre: los ACP y el elegido cambian aunque las alertas sean las mismas.
  ponerAvisos(map, src, features, selectedKeys, olderAcp);
  const put = () => (map.getSource(SRC_FILL) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: fillData as never });
  if (key === fillKey) return void put();
  fillKey = key;
  const seq = ++fillSeq, ya = hechos.get(key);
  if (ya) {
    fillData = ya;
    enCurso = Promise.resolve();
    return void put();
  }
  enCurso = dissolveAsync(alerts).then((out) => {
    hechos.set(key, out);
    if (hechos.size > HECHOS) hechos.delete(hechos.keys().next().value!);
    if (seq !== fillSeq) return; // llegó otro pedido mientras tanto
    fillData = out;
    put();
  });
}

function ponerAvisos(map: MlMap, src: GeoJSONSource, features: WarningFeature[], selectedKeys: Set<string>, olderAcp: Set<string>) {
  ponerIconos(map, features, olderAcp);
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
