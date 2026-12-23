/**
 * Estaciones en el mapa. Completas, como en las cartas de superficie (modelo.ts); o solo el número del dato elegido, sin
 * colores, para que se vea lo de abajo. Con el viento, una flechita señala hacia dónde va.
 */
import type { ExpressionSpecification, GeoJSONSource, Map as MlMap, PointLike } from 'maplibre-gl';
import { VIEJA_MS, type EstacionMeteo } from '../../shared/estaciones.ts';
import { corto, type Vista } from './ver.ts';
import { cielo, datosModelo, desdeZoom, LADO, pluma, TIEMPO, TINTA, type Tiempo } from './modelo.ts';

const SRC = 'nb-est';
const CAPA = 'nb-est';

const FLECHA = 'nb-est-flecha';
/** La flechita, a 3x y corrida del centro: al girarla da la vuelta alrededor del número. */
function flecha(): ImageData {
  const n = 132, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!, m = n / 2;
  g.beginPath();
  g.moveTo(m, 6);
  g.lineTo(m + 12, 30);
  g.lineTo(m, 24);
  g.lineTo(m - 12, 30);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 8;
  g.strokeStyle = '#0f172a';
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fill();
  return g.getImageData(0, 0, n, n);
}

const MOD = 'nb-esm', CIELO = 'nb-esm-c';
const VACIO = { type: 'FeatureCollection' as const, features: [] };

/** Un dibujo a 3x, con borde para que se lea sobre cualquier fondo. */
function dibujo(lado: number, tinta: string, halo: string, linea: string, lleno: string): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = lado * 3;
  const g = c.getContext('2d')!, l = new Path2D(linea), f = new Path2D(lleno);
  g.scale(3, 3);
  g.translate(lado / 2, lado / 2);
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = halo;
  g.lineWidth = 4.6;
  g.stroke(l);
  if (lleno) g.stroke(f);
  g.strokeStyle = g.fillStyle = tinta;
  g.lineWidth = 1.7;
  g.fill(f);
  g.stroke(l);
  return g.getImageData(0, 0, c.width, c.height);
}

/** El modelo de estación: cada cosa en su lugar alrededor del círculo. */
function ponerModelos(map: MlMap, es: EstacionMeteo[]) {
  const T = TINTA[document.documentElement.dataset.theme === 'claro' ? 'claro' : 'oscuro'], now = Date.now();
  const im = (id: string, hacer: () => ImageData) => (map.hasImage(id) || map.addImage(id, hacer(), { pixelRatio: 3 }), id);
  const xs = es.map((e) => ({ e, d: datosModelo(e) }));
  const zs = desdeZoom(xs.map(({ e, d }) => ({ lon: e.lon, lat: e.lat, puntos: (d.temp ? 2 : 0) + (d.rocio ? 1 : 0) + (d.pres ? 1 : 0) + (d.kt !== null ? 2 : 0) + (d.oct !== null ? 1 : 0) + (d.tp ? 2 : 0) + (d.raf ? 1 : 0) })));
  const data = {
    type: 'FeatureCollection' as const,
    features: xs.map(({ e, d }, i) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [e.lon, e.lat] },
      properties: {
        id: e.id, z: zs[i], op: now - Date.parse(e.t) > VIEJA_MS ? 0.55 : 1,
        pl: d.kt === null ? '' : e.viento === 0 ? im('nb-esm-p-calma', () => dibujo(LADO, T.tinta, T.halo, cielo('calma').linea, '')) : im(`nb-esm-p${d.kt}`, () => dibujo(LADO, T.tinta, T.halo, pluma(d.kt!), d.kt! >= 50 ? pluma(d.kt!) : '')),
        g: e.viento && e.dir !== null ? e.dir : 0,
        c: im(`nb-esm-c${d.oct}`, () => {
          const k = cielo(d.oct);
          return dibujo(20, T.tinta, T.halo, k.linea, k.lleno);
        }),
        tp: d.tp ? im(`nb-esm-t-${d.tp}`, () => dibujo(24, T.tinta, T.halo, TIEMPO[d.tp as Tiempo].linea ?? '', TIEMPO[d.tp as Tiempo].lleno ?? '')) : '',
        tt: d.temp, r: d.rocio, h: d.pres, d: d.tend, f: d.raf,
      },
    })),
  };
  const src = map.getSource(MOD) as GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
    return;
  }
  map.addSource(MOD, { type: 'geojson', data });
  const filter: ExpressionSpecification = ['<=', ['get', 'z'], ['zoom']], libre = { 'icon-allow-overlap': true, 'icon-ignore-placement': true } as const, pisa = { 'icon-allow-overlap': true, 'icon-padding': 0 } as const, op = { 'icon-opacity': ['get', 'op'] as ExpressionSpecification };
  map.addLayer({ id: 'nb-esm-p', type: 'symbol', source: MOD, filter, layout: { 'icon-image': ['get', 'pl'], 'icon-rotate': ['get', 'g'], 'icon-rotation-alignment': 'map', ...libre }, paint: op });
  map.addLayer({ id: CIELO, type: 'symbol', source: MOD, filter, layout: { 'icon-image': ['get', 'c'], ...pisa }, paint: op });
  map.addLayer({ id: 'nb-esm-t', type: 'symbol', source: MOD, filter, layout: { 'icon-image': ['get', 'tp'], 'icon-offset': [-19, 0], ...pisa }, paint: op });
  // Lo escrito reserva su lugar: los nombres y carteles de otras capas se corren.
  const texto = (k: string, color: string, ancla: 'bottom-right' | 'top-right' | 'bottom-left' | 'top-left', x: number, y: number, tam = 13, minzoom = 0) =>
    map.addLayer({ id: `nb-esm-${k}`, type: 'symbol', source: MOD, filter, minzoom, layout: { 'text-field': ['get', k], 'text-font': ['Noto Sans Bold'], 'text-size': tam, 'text-anchor': ancla, 'text-offset': [x / tam, y / tam], 'text-allow-overlap': true, 'text-padding': 0 }, paint: { 'text-color': color, 'text-halo-color': T.halo, 'text-halo-width': 1.7, 'text-opacity': ['get', 'op'] } });
  texto('tt', T.temp, 'bottom-right', -8, -2);
  texto('r', T.rocio, 'top-right', -8, 2);
  texto('h', T.tinta, 'bottom-left', 8, 0, 11.5);
  texto('d', T.tinta, 'top-left', 9, 0, 10, 6);
  texto('f', T.raf, 'top-left', 9, 11, 11);
}

/** Los carteles de las tormentas que se seguían dibujando encima: con estaciones completas dejan su lugar libre. */
const CARTELES = 'nb-nowcast-badge';
function despejar(map: MlMap, si: boolean) {
  if (!map.getLayer(CARTELES)) return;
  map.setLayoutProperty(CARTELES, 'text-allow-overlap', !si);
  // Se ubica primero lo que está más arriba.
  if (si) for (const l of map.getLayersOrder().filter((x) => x.startsWith('nb-esm'))) map.moveLayer(l);
}

export function ponerEstaciones(map: MlMap, todas: EstacionMeteo[] | null, vista: Vista) {
  const completas = vista.id === 'completa';
  if (todas && completas) ponerModelos(map, todas);
  else (map.getSource(MOD) as GeoJSONSource | undefined)?.setData(VACIO);
  despejar(map, !!todas && completas);
  const es = completas ? null : todas;
  const src = map.getSource(SRC) as GeoJSONSource | undefined;
  if (!es && !src) return;
  const now = Date.now();
  // Al cambiar el mapa base se pierden las imágenes: se repone acá.
  if (!map.hasImage(FLECHA)) map.addImage(FLECHA, flecha(), { pixelRatio: 3 });
  const data = {
    type: 'FeatureCollection' as const,
    features: (es ?? [])
      // Las que no tienen ese dato no se dibujan.
      .map((e) => ({ e, x: vista.de(e) }))
      .filter((p): p is { e: EstacionMeteo; x: { v: number; t: number } } => p.x !== null)
      .map(({ e, x: { v } }) => {
        const punta = !!vista.punta && e.dir !== null && !!e.viento;
        return {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [e.lon, e.lat] },
          properties: {
            id: e.id,
            icono: punta ? FLECHA : '',
            giro: punta ? (e.dir! + 180) % 360 : 0,
            tx: `${corto(v, vista)}${vista.un === '°C' ? '°' : ''}`,
            op: !vista.periodo && now - Date.parse(e.t) > VIEJA_MS ? 0.5 : 1,
            // Si se pisan gana el valor más extremo (ráfagas, lluvia…). En lo demás, las que tienen dato nuevo.
            o: vista.gana === 0 ? -Math.abs(v) : vista.gana ? -v * vista.gana : (e.red === 'INA' ? 1 : 0) + (now - Date.parse(e.t) > VIEJA_MS ? 2 : 0),
          },
        };
      }),
  };
  if (src) {
    src.setData(data);
    return;
  }
  map.addSource(SRC, { type: 'geojson', data });
  map.addLayer({
    id: CAPA,
    type: 'symbol',
    source: SRC,
    layout: {
      'icon-image': ['get', 'icono'],
      'icon-rotate': ['get', 'giro'],
      'icon-rotation-alignment': 'viewport',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.72, 7, 1],
      'icon-padding': 0,
      'text-field': ['get', 'tx'],
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 7, 15],
      'text-padding': 3,
      'symbol-sort-key': ['get', 'o'],
    },
    paint: { 'text-color': '#ffffff', 'text-halo-color': '#0f172a', 'text-halo-width': 1.6, 'icon-opacity': ['get', 'op'], 'text-opacity': ['get', 'op'] },
  });
}

/** Estación tocada (con margen para el dedo), o null. */
export function estacionEn(map: MlMap, p: { x: number; y: number }): string | null {
  const layers = [CAPA, CIELO].filter((l) => map.getLayer(l));
  if (!layers.length) return null;
  const box: [PointLike, PointLike] = [[p.x - 14, p.y - 14], [p.x + 14, p.y + 14]];
  let best: { id: string; d: number } | null = null;
  for (const f of map.queryRenderedFeatures(box, { layers })) {
    const q = map.project((f.geometry as unknown as { coordinates: [number, number] }).coordinates);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < 24 && (!best || d < best.d)) best = { id: String(f.properties.id), d };
  }
  return best?.id ?? null;
}
