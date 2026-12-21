/**
 * Nowcasting en el mapa ("storm track"): arma la grilla de reflectividad del último cuadro y de los dos anteriores
 * (~10 y ~20 min antes) para la zona a la vista, estima el movimiento de cada núcleo de tormenta (nowcast.ts) y dibuja:
 *  - el recorrido observado de los últimos ~20 min (línea llena gris: dónde estuvo el núcleo en cada barrido),
 *  - hacia dónde iría si sigue igual (línea punteada con marcas cada 15 min y una flecha en la punta).
 *
 * Se calcula en el navegador porque las teselas ya llegan con valores codificados y el navegador ya las sabe leer
 * (protocolo.ts); el servidor sigue siendo un proxy liviano sin decodificar imágenes. Se hace una vez por barrido
 * nuevo o cuando se mueve el mapa, sobre una grilla de ~2-4 km (no hace falta más detalle para seguir tormentas).
 */
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { RadarFrame, RadarSite } from '../../shared/radar.ts';
import type { Bounds } from './logic.ts';
import { STRONG_DBZ, conePolygon, dropNear, findCells, frontBars, headingShort, headingWord, nearestCell, suspiciousCell, trackCells, trendOf, uncertainty, type Grid, type Track, type Uncertainty } from './nowcast.ts';
import { mosaicValues } from './protocolo.ts';
import { badgeText, type CellLightning, type CellStorm } from './celdas.ts';
import { tileOf } from './recolor.ts';

const SRC = 'nb-nowcast';
const L_CASE = 'nb-nowcast-case';
const L_LINE = 'nb-nowcast-line';
const L_DOT = 'nb-nowcast-dot';
const L_TXT = 'nb-nowcast-txt';
const L_CELL = 'nb-nowcast-cell';
const L_PAST = 'nb-nowcast-past';
const L_ARROW = 'nb-nowcast-arrow';
const L_PASTDOT = 'nb-nowcast-pastdot';
const L_CONE = 'nb-nowcast-cone';
const L_CONE_EDGE = 'nb-nowcast-cone-edge';
const L_BADGE = 'nb-nowcast-badge';
const L_BAR = 'nb-nowcast-bar';
const L_BARTXT = 'nb-nowcast-bartxt';
const L_INFO = 'nb-nowcast-info';
const LAYERS = [L_CONE, L_CONE_EDGE, L_PAST, L_PASTDOT, L_CASE, L_LINE, L_BAR, L_CELL, L_DOT, L_ARROW, L_TXT, L_BARTXT, L_INFO, L_BADGE];

/**
 * Cómo se dibuja hacia dónde iría: marcas a lo ancho cada 15 min (el frente de la tormenta, más ancho cuanto menos
 * seguro), zona sombreada (por dónde podría pasar), línea punteada, o zona y línea.
 */
export type NowcastStyle = 'barras' | 'zona' | 'linea' | 'ambas';
const ARROW_IMG = 'nb-nowcast-arrow';

/** Umbrales de núcleo (dBZ): 45 = tormentas fuertes (por defecto), 35 = todas las tormentas. */
export const NOWCAST_DBZ = 45;
/** Más rápido que esto es casi seguro una mala coincidencia (otra tormenta), no un movimiento real. */
const MAX_KMH = 120;
const MAX_TILES = 16;
const STEP_MIN = 15;
/** Desde este zoom se ven las marcas a lo ancho y los datos de cada tormenta. */
const BAR_ZOOM = 7.5;
/** Desde este zoom, los textos chicos: minutos de cada marca y dBZ/rumbo/velocidad de cada tormenta. */
const TEXT_ZOOM = 7.5;
/** Tamaño que crece con el zoom: `a` alejado (zoom 5), `b` de cerca (zoom 9 o más). Así de lejos no tapa el radar. */
const zs = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 5, a, 9, b] as never;

export interface NowcastTrack {
  lon: number;
  lat: number;
  kmh: number;
  /** Rumbo hacia el que va (0° = norte). */
  heading: number;
  max: number;
  source: Track['source'];
  /** Hora del barrido anterior con el que se comparó (ms). */
  prevTime: number;
  /** Dónde estuvo el núcleo en los barridos anteriores (observado), del más viejo al más nuevo. */
  past: [number, number][];
  /** Caja de la celda [oeste, sur, este, norte]. */
  box: Bounds;
  /** Posición cada 15 min hasta el horizonte. */
  path: [number, number][];
  /** Cuánto se podría desviar (de lo medido). */
  spread: Uncertainty;
  /** Marcas a lo ancho cada 15 min: minuto y sus dos puntas. */
  bars: { m: number; a: [number, number]; b: [number, number] }[];
  /** Zona por donde podría pasar: hasta el horizonte y hasta la mitad (más segura). */
  cone: [number, number][];
  coneNear: [number, number][];
  /** Tendencia observada contra el barrido anterior (null si no se encontró ahí). */
  trend: 'crece' | 'igual' | 'debilita' | null;
  /** Máximo del núcleo en el barrido anterior (dBZ), para contar la tendencia. */
  prevMax: number | null;
  /** Datos de la tormenta (ver celdas.ts): rayos y salto de rayos, tope y granizo del OHMC. */
  lightning?: CellLightning | null;
  storm?: CellStorm | null;
  /** Seguida por satélite (sin radar): su id y sus textos (no hay dBZ). Ver seguimiento-sat.ts. */
  sat?: { id: number; label: string; badge: string };
}

/** Píxel global (a zoom z, teselas de `ts` px) → lon/lat. */
function lonLat(px: number, py: number, z: number, ts: number): [number, number] {
  const n = ts * 2 ** z;
  const lon = (px / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / n))) * 180) / Math.PI;
  return [lon, lat];
}

/**
 * Para cada radar del cuadro actual, su barrido anterior: el más cercano a 10 min antes, entre 5 y 20 min.
 * Devuelve también los minutos entre uno y otro (cada radar escanea a su propio horario).
 */
export function previousFrames(cur: RadarFrame[], all: RadarFrame[]) {
  const prev: RadarFrame[] = [];
  const dt = new Map<string, { min: number; time: number }>();
  for (const f of cur) {
    const t = Date.parse(f.time);
    let best: RadarFrame | null = null;
    let bestErr = Infinity;
    for (const g of all) {
      if (g.radar !== f.radar || g.id === f.id) continue;
      const d = (t - Date.parse(g.time)) / 60_000;
      if (d < 5 || d > 20) continue;
      const err = Math.abs(d - 10) + (g.vol === f.vol ? 0 : 0.5);
      if (err < bestErr) { bestErr = err; best = g; }
    }
    if (best) {
      prev.push(best);
      dt.set(f.radar, { min: (t - Date.parse(best.time)) / 60_000, time: Date.parse(best.time) });
    }
  }
  return { prev, dt };
}

export class Nowcaster {
  private map: MlMap;
  private key = '';
  private run = 0;
  tracks: NowcastTrack[] = [];
  /** Por qué no hay trayectorias (para la leyenda), o null. */
  note: string | null = null;
  /** Ecos descartados por el control de calidad en el último cálculo, con el motivo de cada uno. */
  discarded: string[] = [];
  /** Qué pasó con cada núcleo del último cálculo (para revisar por qué no se sigue una tormenta). */
  audit: { lon: number; lat: number; max: number; km2: number; what: string }[] = [];
  private visible = false;
  private radarOn = false;
  /** Trayectorias por satélite, donde no hay radar: se dibujan igual que las del radar. */
  extra: NowcastTrack[] = [];
  style: NowcastStyle = 'ambas';
  /** Datos junto a cada tormenta: dBZ máximo, rumbo y velocidad. */
  labels = true;

  constructor(map: MlMap) {
    this.map = map;
  }

  /** Agrega la fuente y las capas (también después de cambiar el estilo del mapa). */
  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    const ink = dark ? '#f8fafc' : '#111827';
    const halo = dark ? '#0f172a' : '#ffffff';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson() });
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (this.map.hasImage(ARROW_IMG)) this.map.removeImage(ARROW_IMG);
    this.map.addImage(ARROW_IMG, arrowImage(ink, halo), { pixelRatio: 2 });
    const vis = { visibility: this.visible ? 'visible' : 'none' } as const;
    const isLine = ['==', ['get', 'k'], 'line'] as never;
    // Zona por donde podría pasar: sombreada y sin borde. Dos capas superpuestas (hasta la mitad del horizonte y
    // hasta el final): cerca queda más oscura, lejos más clara, porque lejos es menos seguro.
    this.map.addLayer(
      {
        id: L_CONE,
        type: 'fill',
        source: SRC,
        filter: ['==', ['get', 'k'], 'cone'] as never,
        layout: vis,
        // Bastante más marcada que antes (0,11 no se veía encima de los colores del radar), pero igual transparente.
        paint: {
          'fill-color': dark ? '#f1f5f9' : '#0f172a',
          // De cerca la zona ocupa media pantalla: más transparente para que se siga viendo el radar.
          'fill-opacity': ['interpolate', ['linear'], ['zoom'],
            7, ['*', ['case', ['==', ['get', 'src'], 'vecinas'], 0.7, 1], ['case', ['==', ['get', 'part'], 'near'], dark ? 0.16 : 0.2, dark ? 0.2 : 0.26]],
            10, ['*', ['case', ['==', ['get', 'src'], 'vecinas'], 0.7, 1], ['case', ['==', ['get', 'part'], 'near'], dark ? 0.07 : 0.09, dark ? 0.09 : 0.11]],
          ] as never,
          'fill-antialias': true,
        },
      },
      beforeId,
    );
    // Borde difuminado del contorno exterior: no es una línea marcada, solo despega la zona del radar de abajo.
    this.map.addLayer(
      {
        id: L_CONE_EDGE,
        type: 'line',
        source: SRC,
        filter: ['all', ['==', ['get', 'k'], 'cone'], ['==', ['get', 'part'], 'far']] as never,
        layout: { ...vis, 'line-join': 'round' },
        paint: { 'line-color': dark ? '#f8fafc' : '#0f172a', 'line-width': zs(1.2, 2.5), 'line-blur': zs(1.2, 2.5), 'line-opacity': 0.55 },
      },
      beforeId,
    );
    // Recorrido observado: línea llena y gris, debajo de todo (es lo que ya pasó).
    this.map.addLayer(
      {
        id: L_PAST,
        type: 'line',
        source: SRC,
        filter: ['==', ['get', 'k'], 'past'] as never,
        layout: { ...vis, 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': dark ? '#cbd5e1' : '#334155', 'line-width': zs(1.4, 3.2), 'line-opacity': 0.95 },
      },
      beforeId,
    );
    // Un punto en cada posición observada (a 25 km/h, 20 min son ~8 km: sin puntos casi no se ve).
    this.map.addLayer(
      {
        id: L_PASTDOT,
        type: 'circle',
        source: SRC,
        filter: ['==', ['get', 'k'], 'pastdot'] as never,
        layout: vis,
        paint: { 'circle-radius': zs(1.3, 3), 'circle-color': dark ? '#cbd5e1' : '#334155', 'circle-stroke-color': halo, 'circle-stroke-width': zs(0.6, 1.2) },
      },
      beforeId,
    );
    this.map.addLayer({ id: L_CASE, type: 'line', source: SRC, filter: ['in', ['get', 'k'], ['literal', ['line', 'bar']]] as never, layout: { ...vis, 'line-cap': 'round' }, paint: { 'line-color': halo, 'line-width': zs(3, 5.5), 'line-opacity': 0.85 } }, beforeId);
    this.map.addLayer(
      {
        id: L_LINE,
        type: 'line',
        source: SRC,
        filter: isLine,
        layout: { ...vis, 'line-cap': 'butt' },
        // Punteada: es una estimación, no algo observado. Más tenue si la velocidad se tomó de tormentas vecinas.
        paint: { 'line-color': ink, 'line-width': zs(1.3, 2.6), 'line-dasharray': [2, 1.5], 'line-opacity': ['case', ['==', ['get', 'src'], 'vecinas'], 0.55, 0.95] as never },
      },
      beforeId,
    );
    // Marcas a lo ancho: llenas (marcan el frente), del mismo color que la línea.
    this.map.addLayer(
      {
        id: L_BAR,
        type: 'line',
        source: SRC,
        filter: ['==', ['get', 'k'], 'bar'] as never,
        // De lejos se amontonan: solo de cerca (alejado queda la línea con la flecha y su «60′»).
        minzoom: BAR_ZOOM,
        layout: { ...vis, 'line-cap': 'round' },
        paint: { 'line-color': ink, 'line-width': zs(1, 2), 'line-opacity': ['case', ['==', ['get', 'src'], 'vecinas'], 0.6, 0.95] as never },
      },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_CELL,
        type: 'circle',
        source: SRC,
        filter: ['==', ['get', 'k'], 'cell'] as never,
        layout: vis,
        paint: { 'circle-radius': zs(3, 5.5), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ink, 'circle-stroke-width': zs(1.4, 2.4) },
      },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_DOT,
        type: 'circle',
        source: SRC,
        filter: ['==', ['get', 'k'], 'tick'] as never,
        // Las marcas cada 15 min solo de cerca: alejado amontonan.
        minzoom: 6,
        layout: vis,
        paint: { 'circle-radius': zs(1.5, 3), 'circle-color': ink, 'circle-stroke-color': halo, 'circle-stroke-width': zs(0.8, 1.5) },
      },
      beforeId,
    );
    this.map.addLayer({
      id: L_ARROW,
      type: 'symbol',
      source: SRC,
      filter: ['==', ['get', 'k'], 'arrow'] as never,
      layout: {
        ...vis,
        'icon-image': ARROW_IMG,
        'icon-rotate': ['get', 'rot'] as never,
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4, 0.5, 9, 0.95] as never,
      },
    });
    this.map.addLayer({
      id: L_TXT,
      type: 'symbol',
      source: SRC,
      filter: ['==', ['get', 'k'], 'end'] as never,
      minzoom: 6,

      layout: {
        ...vis,
        'text-field': ['get', 'label'] as never,
        'text-font': ['Noto Sans Bold'],
        'text-size': zs(9, 11),
        'text-offset': [0, 1.2],
        'text-allow-overlap': false,
      },
      paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.6 },
    });
    // "+15 min" en la punta de cada marca (las que no entran se saltean solas).
    this.map.addLayer({
      id: L_BARTXT,
      type: 'symbol',
      source: SRC,
      filter: ['==', ['get', 'k'], 'bartxt'] as never,
      minzoom: TEXT_ZOOM,
      layout: {
        ...vis,
        'text-field': ['get', 'label'] as never,
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], TEXT_ZOOM, 9.5, 10, 11.5] as never,
        'text-anchor': 'left',
        'text-offset': [0.4, 0],
        'text-allow-overlap': false,
        'symbol-sort-key': ['to-number', ['get', 'm']] as never,
      },
      paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.8 },
    });
    // Datos de la tormenta debajo del núcleo: "62,9 dBZ" y "ENE a 50 km/h".
    this.map.addLayer({
      id: L_INFO,
      type: 'symbol',
      source: SRC,
      filter: ['==', ['get', 'k'], 'info'] as never,
      minzoom: TEXT_ZOOM,
      layout: {
        ...vis,
        'text-field': ['get', 'label'] as never,
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], TEXT_ZOOM, 9.5, 10, 11.5] as never,
        'text-anchor': 'top',
        'text-offset': [0, 0.9],
        'text-max-width': 30,
        'text-allow-overlap': false,
      },
      paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.8 },
    });
    // Rayos de cada tormenta, arriba del núcleo. El salto, en ámbar y más grande.
    this.map.addLayer({
      id: L_BADGE,
      type: 'symbol',
      source: SRC,
      filter: ['==', ['get', 'k'], 'badge'] as never,
      layout: {
        ...vis,
        'text-field': ['get', 'label'] as never,
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 5, ['case', ['==', ['get', 'j'], '1'], 10.5, 9] as never, 9, ['case', ['==', ['get', 'j'], '1'], 13, 11] as never] as never,
        'text-offset': [0, -1.3],
        'text-max-width': 20,
        'text-allow-overlap': true,
        'symbol-sort-key': ['case', ['==', ['get', 'j'], '1'], 0, 1] as never,
      },
      paint: { 'text-color': ['case', ['==', ['get', 'j'], '1'], dark ? '#fbbf24' : '#b45309', ink] as never, 'text-halo-color': halo, 'text-halo-width': 1.8 },
    });
  }

  /** Agrega a cada tormenta sus datos (mismo orden que `tracks`) y redibuja las etiquetas. */
  setCellInfo(info: { lightning: CellLightning | null; storm: CellStorm | null }[] | null) {
    this.tracks.forEach((t, i) => {
      t.lightning = info?.[i]?.lightning ?? null;
      t.storm = info?.[i]?.storm ?? null;
    });
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  setStyle(style: NowcastStyle, labels = this.labels) {
    if (style === this.style && labels === this.labels) return;
    this.style = style;
    this.labels = labels;
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  /** Tormentas seguidas por satélite (vacío: ninguna). */
  setExtra(tracks: NowcastTrack[]) {
    if (!tracks.length && !this.extra.length) return;
    this.extra = tracks;
    this.redraw();
  }

  private redraw() {
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  /** `radar`: las trayectorias del radar; `sat`: las del satélite (pueden verse solas, con el radar apagado). */
  setVisible(radar: boolean, sat = false) {
    if (radar !== this.radarOn) {
      this.radarOn = radar;
      this.redraw();
    }
    const on = radar || sat;
    this.visible = on;
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  private geojson() {
    type Feature = {
      type: 'Feature';
      properties: Record<string, string>;
      geometry: { type: 'Point'; coordinates: [number, number] } | { type: 'LineString'; coordinates: [number, number][] } | { type: 'Polygon'; coordinates: [number, number][][] };
    };
    const features: Feature[] = [];
    const bars = this.style === 'barras';
    const zone = this.style === 'zona' || this.style === 'ambas';
    const line = this.style !== 'zona';
    for (const t of [...(this.radarOn ? this.tracks : []), ...this.extra]) {
      // Etiqueta de rayos (también en las casi quietas): "12 rayos/min, sube" o "SALTO DE RAYOS".
      const badge = t.sat ? t.sat.badge : badgeText(t.lightning ?? null);
      if (badge) features.push({ type: 'Feature', properties: { k: 'badge', label: badge, j: badge.includes('SALTO') ? '1' : '0' }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
      if (this.labels) {
        const dbz = `${Math.round(t.max)} dBZ`;
        const label = t.sat ? t.sat.label : t.path.length ? `${dbz} · ${headingShort(t.heading)} ${Math.round(t.kmh)} km/h` : `${dbz} · casi quieta`;
        features.push({ type: 'Feature', properties: { k: 'info', label }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
      }
      // Las casi quietas no se dibujan (un círculo suelto confunde); al tocarlas el panel dice "casi quieta".
      if (!t.path.length) continue;
      if (zone) {
        features.push({ type: 'Feature', properties: { k: 'cone', part: 'far', src: t.source }, geometry: { type: 'Polygon', coordinates: [t.cone] } });
        features.push({ type: 'Feature', properties: { k: 'cone', part: 'near', src: t.source }, geometry: { type: 'Polygon', coordinates: [t.coneNear] } });
      }
      if (t.past.length) features.push({ type: 'Feature', properties: { k: 'past' }, geometry: { type: 'LineString', coordinates: [...t.past, [t.lon, t.lat]] } });
      for (const p of t.past) features.push({ type: 'Feature', properties: { k: 'pastdot' }, geometry: { type: 'Point', coordinates: p } });
      if (line) features.push({ type: 'Feature', properties: { k: 'line', src: t.source }, geometry: { type: 'LineString', coordinates: [[t.lon, t.lat], ...t.path] } });
      features.push({ type: 'Feature', properties: { k: 'arrow', rot: String(Math.round(t.heading)) }, geometry: { type: 'Point', coordinates: t.path.at(-1)! } });
      features.push({ type: 'Feature', properties: { k: 'cell' }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
      if (bars) {
        features.push({ type: 'Feature', properties: { k: 'end', label: `${t.path.length * STEP_MIN}′` }, geometry: { type: 'Point', coordinates: t.path.at(-1)! } });
        for (const b of t.bars) {
          features.push({ type: 'Feature', properties: { k: 'bar', src: t.source }, geometry: { type: 'LineString', coordinates: [b.a, b.b] } });
          if (b.m < t.path.length * STEP_MIN) features.push({ type: 'Feature', properties: { k: 'bartxt', label: `${b.m}′`, m: String(b.m) }, geometry: { type: 'Point', coordinates: b.b } });
        }
        continue;
      }
      // Solo la última marca lleva texto: con todas, el mapa se llena de números. Las marcas intermedias, solo con la línea.
      t.path.forEach((p, i) => {
        if (i === t.path.length - 1) features.push({ type: 'Feature', properties: { k: 'end', label: `${(i + 1) * STEP_MIN}′` }, geometry: { type: 'Point', coordinates: p } });
        else if (line) {
          features.push({ type: 'Feature', properties: { k: 'tick', label: '' }, geometry: { type: 'Point', coordinates: p } });
          // De cerca, cada marca con sus minutos (chico, al costado).
          features.push({ type: 'Feature', properties: { k: 'bartxt', label: `${(i + 1) * STEP_MIN}′`, m: String((i + 1) * STEP_MIN) }, geometry: { type: 'Point', coordinates: p } });
        }
      });
    }
    return { type: 'FeatureCollection' as const, features };
  }

  clear(note: string | null = null) {
    this.tracks = [];
    this.note = note;
    this.discarded = [];
    this.key = '';
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  /**
   * Calcula las trayectorias para la vista. Devuelve true si cambió algo.
   * `cur`: barridos del último cuadro; `all`: todos los barridos bajados; `horizon`: minutos a extrapolar.
   */
  async update(product: string, cur: RadarFrame[], all: RadarFrame[], sites: Map<string, RadarSite>, view: Bounds, mapZoom: number, horizon: number, thr = NOWCAST_DBZ, qc = true): Promise<boolean> {
    const { prev, dt } = previousFrames(cur, all);
    // Uno más atrás, solo para dibujar el recorrido observado.
    const { prev: prev2, dt: dt2 } = previousFrames(prev, all);
    const withPrev = cur.filter((f) => dt.has(f.radar));
    if (!withPrev.length) {
      const changed = this.note === null || this.tracks.length > 0;
      this.clear('Hace falta el barrido anterior de los radares para estimar el movimiento.');
      return changed;
    }
    // Zona: la vista recortada a lo que cubren los barridos.
    const bb = withPrev.map((f) => f.bbox);
    const area: Bounds = [
      Math.max(view[0], Math.min(...bb.map((b) => b[0]))), Math.max(view[1], Math.min(...bb.map((b) => b[1]))),
      Math.min(view[2], Math.max(...bb.map((b) => b[2]))), Math.min(view[3], Math.max(...bb.map((b) => b[3]))),
    ];
    if (area[0] >= area[2] || area[1] >= area[3]) {
      this.clear(null);
      return true;
    }
    // Grilla de ~2 km (zoom 6) o más gruesa si la vista es grande: tope de teselas para no cargar el celular.
    let z = Math.max(4, Math.min(6, Math.floor(mapZoom)));
    let t0 = tileOf(area[0], area[3], z), t1 = tileOf(area[2], area[1], z);
    while (z > 4 && (t1.x - t0.x + 1) * (t1.y - t0.y + 1) > MAX_TILES) {
      z--;
      t0 = tileOf(area[0], area[3], z);
      t1 = tileOf(area[2], area[1], z);
    }
    const key = `${product}|${withPrev.map((f) => f.id).join(',')}|${prev.map((f) => f.id).join(',')}|${prev2.map((f) => f.id).join(',')}|${z}|${t0.x},${t0.y},${t1.x},${t1.y}|${horizon}|${thr}|${qc}`;
    if (key === this.key) return false;
    const run = ++this.run;
    const nx = t1.x - t0.x + 1, ny = t1.y - t0.y + 1;
    const tiles: [number, number][] = [];
    for (let y = t0.y; y <= t1.y; y++) for (let x = t0.x; x <= t1.x; x++) tiles.push([x, y]);
    const fetchAll = (ids: number[]) => Promise.all(tiles.map(([x, y]) => mosaicValues(product, ids, z, x, y)));
    const [a, b, c2] = await Promise.all([
      fetchAll(withPrev.map((f) => f.id)),
      fetchAll(prev.map((f) => f.id)),
      prev2.length ? fetchAll(prev2.map((f) => f.id)) : Promise.resolve(null),
    ]);
    if (run !== this.run) return false; // llegó otro pedido mientras tanto
    const ts = [...a, ...b].find((t) => t)?.w;
    if (!ts) {
      this.clear(null);
      this.key = key;
      return true;
    }
    const stitch = (parts: typeof a): Grid => {
      const w = nx * ts, h = ny * ts;
      const v = new Float32Array(w * h).fill(NaN);
      parts.forEach((p, i) => {
        if (!p || p.w !== ts || p.h !== ts) return;
        const ox = (i % nx) * ts, oy = Math.floor(i / nx) * ts;
        for (let y = 0; y < ts; y++) v.set(p.v.subarray(y * ts, (y + 1) * ts), (oy + y) * w + ox);
      });
      return { v, w, h };
    };
    const gc = stitch(a), gp = stitch(b), gp2 = c2 ? stitch(c2) : null;
    const midLat = (area[1] + area[3]) / 2;
    const kmPx = (40075 * Math.cos((midLat * Math.PI) / 180)) / (ts * 2 ** z);
    const toLL = (x: number, y: number) => lonLat(t0.x * ts + x + 0.5, t0.y * ts + y + 0.5, z, ts);
    /** Radar más cercano a un punto de la grilla (cada radar escanea a su hora: de él sale el tiempo entre barridos). */
    const nearestRadar = (x: number, y: number) => {
      const [lon, lat] = toLL(x, y);
      let best = withPrev[0];
      let bd = Infinity;
      for (const f of withPrev) {
        const s = sites.get(f.radar);
        const d = s ? (s.lon - lon) ** 2 * Math.cos((lat * Math.PI) / 180) ** 2 + (s.lat - lat) ** 2 : Infinity;
        if (d < bd) { bd = d; best = f; }
      }
      return best.radar;
    };
    const near = (x: number, y: number) => dt.get(nearestRadar(x, y))!;
    const maxDt = Math.max(...[...dt.values()].map((d) => d.min));
    // Núcleos de al menos ~15 km² (45 dBZ) o ~40 km² (35 dBZ): lo más chico es ruido o chaparrones sueltos.
    const minPx = Math.max(3, Math.round((thr >= 45 ? 15 : 40) / kmPx ** 2));
    // Control de calidad: lo que parece un eco falso no se sigue (ni presta su velocidad a otras).
    const discarded: string[] = [];
    const audit: typeof this.audit = [];
    const note = (c: { cx: number; cy: number; max: number; area: number }, what: string) => {
      const [lon, lat] = toLL(c.cx, c.cy);
      audit.push({ lon: +lon.toFixed(3), lat: +lat.toFixed(3), max: Math.round(c.max), km2: Math.round(c.area * kmPx * kmPx), what });
    };
    const tracked = trackCells(gp, gc, {
      thr,
      minPx,
      keep: (c) => {
        const why = qc ? suspiciousCell(gc, c, kmPx) : null;
        if (why) {
          discarded.push(why);
          note(c, why);
        }
        return !why;
      },
      dtAt: (x, y) => near(x, y).min,
      r: Math.max(3, Math.min(12, Math.ceil((MAX_KMH * maxDt) / 60 / kmPx))),
      nearPx: 150 / kmPx,
      // Una celda que va a más de 20 km/h de diferencia con sus vecinas es casi seguro una mala coincidencia.
      maxDev: 20 / 60 / kmPx,
      maxCells: 25,
    });
    // Un solo trazo por tormenta: los núcleos a menos de ~15 km de otro más intenso son la misma.
    const found = dropNear(tracked, 15 / kmPx);
    for (const c of findCells(gc, thr, minPx))
      if (!tracked.some((t) => t.cx === c.cx && t.cy === c.cy) && !audit.some((a) => a.max === Math.round(c.max) && a.km2 === Math.round(c.area * kmPx * kmPx))) note(c, 'sin velocidad');
    for (const t of tracked) if (!found.includes(t)) note(t, 'junto a otra');
    // Recorrido observado: el núcleo más cercano a donde "debería" haber estado en cada barrido anterior.
    const prevCells = findCells(gp, thr, minPx);
    const prev2Cells = gp2 ? findCells(gp2, thr, minPx) : [];
    /** Posiciones observadas (px), de la más vieja a la más nueva, y minutos hasta el barrido anterior. */
    const pastOf = (t: Track): { pts: [number, number][]; d1: number } => {
      const d1 = near(t.cx, t.cy).min;
      const tol = (d: number) => Math.max(8 / kmPx, 0.6 * Math.hypot(t.vx, t.vy) * d + 2);
      const p1 = nearestCell(prevCells, t.cx - t.vx * d1, t.cy - t.vy * d1, tol(d1));
      if (!p1) return { pts: [], d1 };
      const pts: [number, number][] = [[p1.cx, p1.cy]];
      const [lon1, lat1] = toLL(p1.cx, p1.cy);
      const r = [...dt2.entries()].find(([code]) => sites.get(code) && Math.hypot(sites.get(code)!.lon - lon1, sites.get(code)!.lat - lat1) < 5);
      const d2 = r ? r[1].min : d1;
      const p2 = nearestCell(prev2Cells, p1.cx - t.vx * d2, p1.cy - t.vy * d2, tol(d2));
      if (p2) pts.unshift([p2.cx, p2.cy]);
      return { pts, d1 };
    };
    const headingOf = (vx: number, vy: number) => ((Math.atan2(vx, -vy) * 180) / Math.PI + 360) % 360;
    const kmhOf = (vx: number, vy: number, lat: number) => Math.hypot(vx, vy) * ((40075 * Math.cos((lat * Math.PI) / 180)) / (ts * 2 ** z)) * 60;
    /** Distancia (km) al radar más cercano: los ecos de terreno están casi siempre a menos de ~60 km. */
    const radarKm = (x: number, y: number) => {
      const [lon, lat] = toLL(x, y);
      let best = Infinity;
      for (const f of withPrev) {
        const st = sites.get(f.radar);
        if (st) best = Math.min(best, Math.hypot((st.lon - lon) * Math.cos((lat * Math.PI) / 180), st.lat - lat) * 111.2);
      }
      return best;
    };
    this.tracks = found.flatMap((t0) => {
      let t = t0;
      const [lon, lat] = toLL(t.cx, t.cy);
      // Recorrido observado: también sirve para confirmar que es una tormenta (estaba en el barrido anterior).
      const past = pastOf(t);
      const p1 = past.pts.length ? nearestCell(prevCells, past.pts.at(-1)![0], past.pts.at(-1)![1], 0.5) : null;
      // Si coincidió con el barrido anterior (correlación), ya se sabe que estaba. Si no coincidió y tampoco hay un
      // núcleo donde debería haber estado, es nuevo o un eco suelto: no hay cómo saber hacia dónde va.
      // Un núcleo fuerte y grande no es un eco suelto: se sigue igual (con la velocidad de las vecinas, más incierta).
      const strong = t.max >= STRONG_DBZ && t.area * kmPx * kmPx >= 60;
      if (qc && t.source === 'vecinas' && !past.pts.length && !strong) {
        discarded.push('nuevo');
        note(t, `nuevo (${t.why ?? ''})`);
        return [];
      }
      // Velocidad: la de la correlación (TREC) y la del centro observado se promedian si coinciden (más estable);
      // si no coinciden, manda la correlación (el centro salta cuando la tormenta crece de un lado).
      const last = past.pts.at(-1);
      const ov = last ? { vx: (t.cx - last[0]) / past.d1, vy: (t.cy - last[1]) / past.d1 } : null;
      if (ov && Math.hypot(ov.vx - t.vx, ov.vy - t.vy) * kmPx * 60 < 15) t = { ...t, vx: (t.vx + ov.vx) / 2, vy: (t.vy + ov.vy) / 2 };
      const kmh = kmhOf(t.vx, t.vy, lat);
      if (kmh > MAX_KMH) {
        note(t, 'muy rápida');
        return [];
      }
      // Eco quieto pegado al radar, en este barrido y en el anterior: terreno (clutter), no una tormenta.
      if (qc && kmh < 3 && (!ov || kmhOf(ov.vx, ov.vy, lat) < 3) && radarKm(t.cx, t.cy) < 60) {
        discarded.push('terreno');
        note(t, 'terreno');
        return [];
      }
      const heading = headingOf(t.vx, t.vy);
      const path: [number, number][] = [];
      // Casi quieta: sin trayectoria.
      if (kmh >= 5) for (let m = STEP_MIN; m <= horizon; m += STEP_MIN) path.push(toLL(t.cx + t.vx * m, t.cy + t.vy * m));
      const [w, n] = toLL(t.box[0] - 0.5, t.box[1] - 0.5);
      const [e, s] = toLL(t.box[2] + 0.5, t.box[3] + 0.5);
      // Cuánto se podría desviar: según si coincide con lo observado y con sus vecinas.
      const neighbors = found.filter((o) => o !== t && Math.hypot(o.cx - t.cx, o.cy - t.cy) <= 150 / kmPx).map((o) => headingOf(o.vx, o.vy));
      const spread = uncertainty({
        source: t.source,
        heading,
        kmh,
        pastHeading: ov ? headingOf(ov.vx, ov.vy) : undefined,
        pastKmh: ov ? kmhOf(ov.vx, ov.vy, lat) : undefined,
        neighborHeadings: neighbors,
      });
      // La punta redondeada tiene el tamaño del núcleo (al menos ~4 km).
      const r0 = Math.max(4 / kmPx, Math.sqrt(t.area / Math.PI));
      const ring = (m: number) => conePolygon(t.cx, t.cy, t.vx, t.vy, m, spread, r0).map(([x, y]) => toLL(x, y));
      // Ancho de la tormenta a lo ancho del movimiento (de su caja), al menos el del núcleo.
      const v = Math.hypot(t.vx, t.vy) || 1;
      const halfW = Math.max(r0, (Math.abs(t.vy / v) * (t.box[2] - t.box[0] + 1) + Math.abs(t.vx / v) * (t.box[3] - t.box[1] + 1)) / 2);
      const steps: number[] = [];
      for (let m = STEP_MIN; m <= horizon; m += STEP_MIN) steps.push(m);
      const bars = kmh >= 5 ? frontBars(t.cx, t.cy, t.vx, t.vy, halfW, spread.deg, steps).map((b) => ({ m: b.m, a: toLL(...b.a), b: toLL(...b.b) })) : [];
      return [{
        lon, lat, kmh, max: t.max, source: t.source, path, heading,
        prevTime: near(t.cx, t.cy).time,
        past: past.pts.map(([x, y]) => toLL(x, y)),
        box: [w, s, e, n] as Bounds,
        spread,
        bars,
        cone: kmh >= 5 ? ring(horizon) : [],
        coneNear: kmh >= 5 ? ring(horizon / 2) : [],
        trend: p1 ? trendOf(t, p1) : null,
        prevMax: p1 ? p1.max : null,
      }];
    });
    for (const t of this.tracks) audit.push({ lon: +t.lon.toFixed(3), lat: +t.lat.toFixed(3), max: Math.round(t.max), km2: 0, what: `seguida (${t.source})` });
    for (const t of found) if (t.source === 'vecinas') note(t, `velocidad de vecinas: ${t.why ?? ''}`);
    this.audit = audit;
    this.key = key;
    this.discarded = discarded;
    this.note = this.tracks.length
      ? null
      : `No hay núcleos de más de ${thr} dBZ con movimiento medible en la zona${discarded.length ? ` (se descartaron ${discarded.length} ecos dudosos)` : ''}.`;
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
    return true;
  }

  /** Movimiento estimado de la tormenta en un punto (dentro de su caja o a menos de ~10 km del centro), o null. */
  trackAt(lng: number, lat: number): NowcastTrack | null {
    let best: NowcastTrack | null = null;
    let bd = Infinity;
    const c = Math.cos((lat * Math.PI) / 180);
    for (const t of this.tracks) {
      const d = Math.hypot((t.lon - lng) * c, t.lat - lat) * 111.2;
      const inBox = lng >= t.box[0] && lng <= t.box[2] && lat >= t.box[1] && lat <= t.box[3];
      if ((inBox || d < 10) && d < bd) { bd = d; best = t; }
    }
    return best;
  }
}

/** Flecha (apunta al norte; se gira con el rumbo) dibujada en un canvas: 2× para pantallas densas. */
function arrowImage(ink: string, halo: string) {
  const S = 28;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.moveTo(S / 2, 3);
  g.lineTo(S - 6, S - 6);
  g.lineTo(S / 2, S - 11);
  g.lineTo(6, S - 6);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 4;
  g.strokeStyle = halo;
  g.stroke();
  g.fillStyle = ink;
  g.fill();
  return g.getImageData(0, 0, S, S);
}

/** Texto del movimiento estimado, para el panel del punto tocado. */
export function trackText(t: NowcastTrack): string {
  const v = t.kmh < 5 ? 'casi quieta' : `hacia ${headingWord(t.heading)} a ~${Math.round(t.kmh / 5) * 5} km/h`;
  const how = t.source === 'vecinas' ? 'tomado de tormentas vecinas (esta no se pudo seguir sola)' : 'comparando con el barrido anterior';
  const dev = t.kmh < 5 ? '' : ` Podría desviarse unos ${Math.round(t.spread.deg / 5) * 5}° hacia cada lado e ir un ${Math.round(t.spread.speed * 100)} % más rápido o más lento (la zona sombreada).`;
  const pm = t.prevMax !== null ? ` (máx. ${Math.round(t.prevMax)} → ${Math.round(t.max)} dBZ)` : '';
  const trend =
    t.trend === 'crece' ? ` Observado: se está intensificando${pm}.` : t.trend === 'debilita' ? ` Observado: se está debilitando${pm}.` : t.trend === 'igual' ? ` Observado: se mantiene${pm}.` : '';
  return `${v}. Estimado ${how}; supone que sigue igual, no si crece o se disipa.${dev}${trend}`;
}
