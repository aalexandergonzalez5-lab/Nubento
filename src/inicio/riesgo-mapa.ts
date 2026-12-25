/**
 * El mapa de fondo del riesgo: OpenStreetMap (teselas de OpenFreeMap) con MapLibre, que lo mueve la placa gráfica. Estilo
 * propio, siempre de noche y con lo mínimo: costa, ríos grandes, países, provincias y ciudades. El mar va encima de las
 * manchas: así quedan recortadas en la costa.
 */
import { limites } from '../map/basemaps.ts';
import * as ml from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { CAJA, latDe, lonDe } from '../../shared/riesgo.ts';

/** Tormenta común y los seis niveles. */
export const COL = ['#4a80e8', '#fbf0b4', '#f5c828', '#f68220', '#dc1e3e', '#96104a', '#7a2be0', '#a9c8f5', '#5b93e8', '#1f56c4'];
/** El corredor y los tornados que ya pasaron: ningún nivel de riesgo usa este color. */
const VIOLETA = '#c8a8ff';
const FILO = ['#7aa5f5', '#fffbe0', '#fff0a8', '#ffd0a0', '#ffb0ba', '#f08ab4', '#d9bcff', '#d6e5fb', '#a5c4f4', '#7aa5f5'];
const TIERRA = '#1b2850', AGUA = '#081230', HALO = 'rgba(7,16,41,.88)';
const VACIO: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const porC = (cs: string[]) => ['match', ['get', 'c'], ...cs.slice(0, -1).flatMap((x, i) => [i, x]), cs.at(-1)] as unknown as ExpressionSpecification;
const zoom = (...x: unknown[]) => ['interpolate', ['linear'], ['zoom'], ...x] as unknown as ExpressionSpecification;
/** Las dos mitades del fundido: mientras una se va, la otra aparece. */
const LADOS = ['a', 'b'] as const;
const OPACO = { relleno: 0.86, filo: 0.9 };

function estilo(fundido: number): StyleSpecification {
  const src = { source: 'osm' } as const, tierra = ['!=', ['get', 'maritime'], 1], cap = ['match', ['get', 'capital'], [2, 4], true, false];
  const linea = (id: string, filtro: unknown[], color: string, ancho: ExpressionSpecification, minzoom = 0): LayerSpecification => ({
    id, type: 'line', ...src, 'source-layer': 'boundary', minzoom, filter: ['all', ...filtro, tierra] as unknown as FilterSpecification, layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': ancho },
  });
  const nombre = (id: string, filtro: unknown[], minzoom: number, letra: ExpressionSpecification): LayerSpecification[] => {
    const filter = ['all', ...filtro] as unknown as FilterSpecification;
    return [
      { id: `${id}-p`, type: 'circle', ...src, 'source-layer': 'place', minzoom, filter, paint: { 'circle-color': '#fff', 'circle-radius': zoom(3, 1.8, 7, 3), 'circle-stroke-color': HALO, 'circle-stroke-width': 1 } },
      {
        id, type: 'symbol', ...src, 'source-layer': 'place', minzoom, filter,
        layout: {
          'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name:latin'], ['get', 'name']], 'text-font': ['Noto Sans Bold'], 'text-size': letra, 'text-max-width': 8, 'text-padding': 4,
          'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.5, 'text-justify': 'auto', 'symbol-sort-key': ['coalesce', ['get', 'rank'], 20],
        },
        paint: { 'text-color': '#fff', 'text-halo-color': HALO, 'text-halo-width': 1.5 },
      },
    ];
  };
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      limites: { type: 'geojson', data: limites(), tolerance: 0.6, buffer: 16 },
      a: { type: 'geojson', data: VACIO, tolerance: 0.2 }, b: { type: 'geojson', data: VACIO, tolerance: 0.2 }, puntos: { type: 'geojson', data: VACIO }, corredor: { type: 'geojson', data: VACIO }, reales: { type: 'geojson', data: VACIO },
    },
    layers: [
      { id: 'tierra', type: 'background', paint: { 'background-color': TIERRA } },
      ...LADOS.flatMap((l): LayerSpecification[] => [
        { id: `${l}-r`, type: 'fill', source: l, paint: { 'fill-color': porC(COL), 'fill-opacity': 0, 'fill-opacity-transition': { duration: fundido }, 'fill-antialias': false } },
        { id: `${l}-f`, type: 'line', source: l, filter: ['>', ['get', 'c'], 0], layout: { 'line-join': 'round' }, paint: { 'line-color': porC(FILO), 'line-width': zoom(3, 0.9, 7, 1.8), 'line-opacity': 0, 'line-opacity-transition': { duration: fundido } } },
      ]),
      { id: 'cor', type: 'fill', source: 'corredor', filter: ['==', ['get', 'n'], 0], paint: { 'fill-color': VIOLETA, 'fill-opacity': 0.1 } },
      { id: 'cor-l', type: 'line', source: 'corredor', layout: { 'line-join': 'round' }, paint: { 'line-color': VIOLETA, 'line-width': ['match', ['get', 'n'], 0, 2, 1.2], 'line-dasharray': [3, 2], 'line-opacity': ['match', ['get', 'n'], 0, 0.95, 0.6] } },
      { id: 'agua', type: 'fill', ...src, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': AGUA } },
      { id: 'rios', type: 'line', ...src, 'source-layer': 'waterway', minzoom: 5, filter: ['==', ['get', 'class'], 'river'], paint: { 'line-color': AGUA, 'line-opacity': 0.55, 'line-width': zoom(5, 0.5, 8, 1.4) } },
      ...([['br', ['br'], 5.6, zoom(3, 0.3, 5, 0.4, 8, 1)], ['lejos', ['ar', 'cl'], 4.8, zoom(3, 0.35, 5, 0.6, 8, 1)]] as const).flatMap(([k, p, borde, ancho]): LayerSpecification[] => {
        const base = { type: 'line' as const, source: 'limites', filter: ['match', ['get', 'p'], p, true, false] as unknown as FilterSpecification, layout: { 'line-join': 'round' as const } };
        return [
          { ...base, id: `depto-${k}-s`, minzoom: borde, paint: { 'line-color': 'rgba(7,16,41,.4)', 'line-width': zoom(5, 1.6, 8, 2.8) } },
          { ...base, id: `depto-${k}`, paint: { 'line-color': '#fff', 'line-width': ancho, 'line-opacity': k === 'br' ? zoom(3, 0.12, 5, 0.25, 6.5, 0.5) : zoom(3, 0.25, 5, 0.45, 6.5, 0.55) } },
        ];
      }),
      ...([['prov-s', 'rgba(7,16,41,.55)', zoom(3, 1.8, 7, 4)], ['prov', 'rgba(255,255,255,.85)', zoom(3, 0.8, 7, 1.8)]] as const).flatMap(([id, color, ancho]): LayerSpecification[] => [
        { id: `${id}-l`, type: 'line', source: 'limites', maxzoom: 7, filter: ['==', ['get', 'p'], 'pr'], layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': ancho } },
        linea(id, [['==', ['get', 'admin_level'], 4]], color, ancho, 7),
      ]),
      linea('pais-s', [['==', ['get', 'admin_level'], 2], ['!=', ['get', 'disputed'], 1]], 'rgba(7,16,41,.6)', zoom(3, 2.8, 7, 4.5)),
      linea('pais', [['==', ['get', 'admin_level'], 2], ['!=', ['get', 'disputed'], 1]], 'rgba(255,255,255,.92)', zoom(3, 1.2, 7, 2.2)),
      ...nombre('pueblo', [['==', ['get', 'class'], 'town']], 6.6, zoom(6.6, 11, 8, 12.5)),
      ...nombre('ciudad', [['==', ['get', 'class'], 'city'], ['!', cap]], 4.7, zoom(4.7, 11.5, 8, 14)),
      ...nombre('capital', [cap], 3, zoom(3, 11.5, 5, 13, 8, 16)),
      { id: 'reales', type: 'circle', source: 'reales', layout: { 'circle-sort-key': ['get', 'f'] }, paint: { 'circle-color': VIOLETA, 'circle-stroke-color': '#071029', 'circle-stroke-width': 1, 'circle-radius': zoom(3, ['match', ['get', 'f'], [3, 4], 3, 2.1], 5, ['match', ['get', 'f'], [3, 4], 4.6, 3.4], 7, ['match', ['get', 'f'], [3, 4], 8, 6]) } },
      { id: 'severa-s', type: 'circle', source: 'puntos', filter: ['==', ['get', 'q'], 'to'], paint: { 'circle-radius': 6, 'circle-opacity': 0, 'circle-stroke-color': '#071029', 'circle-stroke-width': 3.8 } },
      { id: 'severa', type: 'circle', source: 'puntos', filter: ['==', ['get', 'q'], 'to'], paint: { 'circle-radius': 7, 'circle-opacity': 0, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.8 } },
      { id: 'vos', type: 'circle', source: 'puntos', filter: ['!=', ['get', 'q'], 'to'], paint: { 'circle-radius': ['match', ['get', 'q'], 'yo', 5.5, 6.5], 'circle-color': ['match', ['get', 'q'], 'yo', '#2f8cf2', '#0b1538'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.4 } },
    ],
  };
}

/** Hasta dónde se puede mover: lo que cubren los datos. */
const LIMITES: [number, number, number, number] = [CAJA.oeste + 0.1, latDe(CAJA.nj - 1) + 0.1, lonDe(CAJA.ni - 1) - 0.1, CAJA.norte - 0.1];
export type Marca = { q: 'yo' | 'punto' | 'to'; lon: number; lat: number };

export class FondoRiesgo {
  readonly map: ml.Map;
  private lado = 0;
  private puesta: GeoJSON.FeatureCollection | null = null;
  private lista = false;
  private alEstar: (() => void)[] = [];

  constructor(caja: HTMLElement, vista: [number, number, number, number], fundido: number, fijo?: { pixelRatio: number }, limite = LIMITES) {
    ml.setWorkerUrl(workerUrl);
    this.map = new ml.Map({
      container: caja, style: estilo(fundido), bounds: vista, maxBounds: fijo ? undefined : limite, minZoom: 2, maxZoom: 8.5,
      dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false, interactive: !fijo,
      // Más de 2 no se nota y le cuesta al celu.
      pixelRatio: fijo?.pixelRatio ?? Math.min(devicePixelRatio || 1, 2), fadeDuration: fijo ? 0 : 120,
      ...(fijo ? { canvasContextAttributes: { preserveDrawingBuffer: true } } : {}),
      // Un dedo sigue bajando la página; dos mueven el mapa. En pantalla completa, con uno alcanza.
      cooperativeGestures: !fijo,
      locale: { 'CooperativeGesturesHandler.WindowsHelpText': 'Usá Ctrl + la rueda para acercar', 'CooperativeGesturesHandler.MacHelpText': 'Usá ⌘ + la rueda para acercar', 'CooperativeGesturesHandler.MobileHelpText': 'Mové el mapa con dos dedos', 'Map.Title': 'Mapa de riesgo' },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    // Alcanza con el estilo: las manchas no esperan a que baje todo el mapa.
    this.map.once('style.load', () => {
      this.lista = true;
      for (const f of this.alEstar.splice(0)) f();
    });
  }
  private cuando(f: () => void) {
    if (this.lista) f();
    else this.alEstar.push(f);
  }

  poner(fc: GeoJSON.FeatureCollection) {
    if (fc === this.puesta) return;
    this.puesta = fc;
    this.cuando(() => {
      if (fc !== this.puesta) return;
      const va = LADOS[1 - this.lado], sale = LADOS[this.lado], src = this.map.getSource<GeoJSONSource>(va)!;
      const cambia = () => {
        this.map.off('sourcedata', mira);
        if (fc !== this.puesta) return;
        this.lado = LADOS.indexOf(va);
        for (const [l, o] of [[va, 1], [sale, 0]] as const) {
          this.map.setPaintProperty(`${l}-r`, 'fill-opacity', o * OPACO.relleno);
          this.map.setPaintProperty(`${l}-f`, 'line-opacity', o * OPACO.filo);
        }
      };
      // Recién cuando las manchas nuevas están armadas se funden con las de antes: sin parpadeo.
      const mira = (e: ml.MapSourceDataEvent) => { if (e.sourceId === va && e.isSourceLoaded && e.sourceDataType !== 'metadata') cambia(); };
      this.map.on('sourcedata', mira);
      src.setData(fc);
    });
  }
  /** El corredor de tornados y los que ya pasaron; null: se sacan. */
  corredor(x: { zona: GeoJSON.FeatureCollection; reales: GeoJSON.FeatureCollection } | null) {
    this.cuando(() => {
      this.map.getSource<GeoJSONSource>('corredor')!.setData(x?.zona ?? VACIO);
      this.map.getSource<GeoJSONSource>('reales')!.setData(x?.reales ?? VACIO);
    });
  }
  /** Un dibujo ya en Mercator entre [oeste, sur, este, norte]: recortado en la costa, o encima del mar. */
  mancha(cv: HTMLCanvasElement | null, [o, s, e, n]: [number, number, number, number], sobreAgua: boolean) {
    this.cuando(() => {
      const m = this.map, src = m.getSource<ml.ImageSource>('mancha');
      if (!cv) { if (src) m.setLayoutProperty('mancha', 'visibility', 'none'); return; }
      const url = cv.toDataURL();
      if (src) src.updateImage({ url });
      else {
        m.addSource('mancha', { type: 'image', url, coordinates: [[o, n], [e, n], [e, s], [o, s]] });
        m.addLayer({ id: 'mancha', type: 'raster', source: 'mancha', paint: { 'raster-opacity': 0.86, 'raster-fade-duration': 0 } }, 'agua');
      }
      m.moveLayer('mancha', sobreAgua ? 'depto-br-s' : 'agua');
      m.setLayoutProperty('mancha', 'visibility', 'visible');
    });
  }
  /** Focos de calor: [longitud, latitud, cuántos, potencia]. */
  focos(xs: [number, number, number, number][] | null) {
    this.cuando(() => {
      const m = this.map, data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: (xs ?? []).map(([x, y, n]) => ({ type: 'Feature', properties: { n }, geometry: { type: 'Point', coordinates: [x, y] } })) }, src = m.getSource<GeoJSONSource>('focos');
      if (src) return void src.setData(data);
      if (!xs) return;
      m.addSource('focos', { type: 'geojson', data });
      const r = (z: number) => ['interpolate', ['linear'], ['get', 'n'], 1, 1.6 * z, 10, 3 * z, 60, 5 * z];
      m.addLayer({ id: 'focos', type: 'circle', source: 'focos', paint: { 'circle-color': ['interpolate', ['linear'], ['get', 'n'], 1, '#ffb347', 10, '#ff7a1a', 40, '#ff2d1a'], 'circle-stroke-color': '#3a0a00', 'circle-stroke-width': 0.6, 'circle-radius': zoom(3, r(1), 8, r(2.6)) } }, 'vos');
    });
  }
  /** Incendios que se siguen: un círculo por cada uno; o, si se eligió uno, los pedazos de suelo que se vieron con calor (`c` es el color y `r` el tamaño). */
  seguidos(xs: { lon: number; lat: number; c: string; r: number }[] | null) {
    this.cuando(() => {
      const m = this.map, data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: (xs ?? []).map(({ lon, lat, c, r }) => ({ type: 'Feature', properties: { c, r }, geometry: { type: 'Point', coordinates: [lon, lat] } })) }, src = m.getSource<GeoJSONSource>('seguidos');
      if (src) return void src.setData(data);
      if (!xs) return;
      m.addSource('seguidos', { type: 'geojson', data });
      m.addLayer({ id: 'seguidos-b', type: 'circle', source: 'seguidos', paint: { 'circle-color': ['get', 'c'], 'circle-opacity': 0.28, 'circle-blur': 0.7, 'circle-radius': zoom(3, ['*', ['get', 'r'], 2], 8, ['*', ['get', 'r'], 3.4]) } }, 'vos');
      m.addLayer({ id: 'seguidos', type: 'circle', source: 'seguidos', paint: { 'circle-color': ['get', 'c'], 'circle-stroke-color': '#2a0a02', 'circle-stroke-width': 1.2, 'circle-radius': zoom(3, ['get', 'r'], 8, ['*', ['get', 'r'], 1.8]) } }, 'vos');
    });
  }
  /** Hacia dónde lleva el viento el humo de cada foco. */
  humo(xs: { x: [number, number][] }[] | null) {
    this.cuando(() => {
      const m = this.map, src = m.getSource<GeoJSONSource>('humo'), data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: (xs ?? []).map(({ x }) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: x } })) };
      if (src) return void src.setData(data);
      if (!xs) return;
      m.addSource('humo', { type: 'geojson', data, lineMetrics: true });
      m.addLayer({ id: 'humo', type: 'line', source: 'humo', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': zoom(3, 5, 8, 18), 'line-blur': 2, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(235,238,245,.85)', 1, 'rgba(235,238,245,.12)'] } }, m.getLayer('seguidos-b') ? 'seguidos-b' : m.getLayer('focos') ? 'focos' : 'vos');
    });
  }
  /** Los tornados que ya pasaron, abajo del dedo. */
  realesEn(p: { x: number; y: number }): number[] {
    const r = 9;
    if (!this.lista) return [];
    return [...new Set(this.map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: ['reales'] }).map((f) => Number(f.properties.k)))].slice(0, 4);
  }
  marcas(ms: Marca[]) {
    this.cuando(() => this.map.getSource<GeoJSONSource>('puntos')!.setData({ type: 'FeatureCollection', features: ms.map(({ q, lon, lat }) => ({ type: 'Feature', properties: { q }, geometry: { type: 'Point', coordinates: [lon, lat] } })) }));
  }
}

/** Una foto del mapa en w×h, con las manchas y sin marcas. */
export async function foto(w: number, h: number, vista: [number, number, number, number], fc: GeoJSON.FeatureCollection): Promise<HTMLCanvasElement> {
  const caja = document.createElement('div');
  caja.style.cssText = `position:fixed;left:-9999px;top:0;width:${w / 2}px;height:${h / 2}px`;
  document.body.append(caja);
  const f = new FondoRiesgo(caja, vista, 0, { pixelRatio: 2 });
  try {
    await new Promise<void>((ok, mal) => {
      const t = setTimeout(() => mal(new Error('El mapa tardó demasiado. Probá de nuevo.')), 15_000);
      f.map.once('style.load', () => {
        f.poner(fc);
        // Dos veces quieto: la primera puede ser antes de que se vean las manchas.
        f.map.once('idle', () => { f.map.triggerRepaint(); f.map.once('idle', () => { clearTimeout(t); ok(); }); });
      });
    });
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    cv.getContext('2d')!.drawImage(f.map.getCanvas(), 0, 0, w, h);
    return cv;
  } finally {
    f.map.remove();
    caja.remove();
  }
}
