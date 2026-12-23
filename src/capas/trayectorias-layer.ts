/**
 * «Hacia dónde va» en el mapa, con las tormentas que sigue el satélite (seguimiento-sat.ts):
 *  - el recorrido observado de los últimos ~20 min (línea llena gris: dónde estuvo en cada imagen),
 *  - hacia dónde iría si sigue igual (zona sombreada, línea punteada con marcas cada 15 min y una flecha en la punta).
 */
import type { Map as MlMap } from 'maplibre-gl';
import { correr } from './logic.ts';
import { ponerDatos } from '../map/datos.ts';
import type { Uncertainty } from './trayectorias.ts';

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
const LAYERS = [L_CONE, L_CONE_EDGE, L_PAST, L_PASTDOT, L_CASE, L_LINE, L_BAR, L_CELL, L_DOT, L_ARROW, L_TXT, L_BARTXT, L_BADGE];
/** Lo que lleva texto. */
const TEXTOS: string[] = [L_TXT, L_BARTXT, L_BADGE];

/**
 * Cómo se dibuja hacia dónde iría: marcas a lo ancho cada 15 min (el frente de la tormenta, más ancho cuanto menos
 * seguro), zona sombreada (por dónde podría pasar), línea punteada, o zona y línea.
 */
export type NowcastStyle = 'barras' | 'zona' | 'linea' | 'ambas';
const ARROW_IMG = 'nb-nowcast-arrow';

const STEP_MIN = 15;
/** Desde este zoom se ven las marcas a lo ancho y los datos de cada tormenta. */
const BAR_ZOOM = 7.5;
/** Desde este zoom, los minutos de cada marca. */
const TEXT_ZOOM = 7.5;
/** Tamaño que crece con el zoom: `a` alejado (zoom 5), `b` de cerca (zoom 9 o más). Así de lejos no tapa la lluvia. */
const zs = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 5, a, 9, b] as never;

export interface Trayecto {
  /** Id de la tormenta (el del servidor). */
  id: number;
  lon: number;
  lat: number;
  kmh: number;
  /** Rumbo hacia el que va (0° = norte). */
  heading: number;
  /** Dónde estuvo en las imágenes anteriores (observado), de la más vieja a la más nueva. */
  past: [number, number][];
  /** Posición cada 15 min hasta el horizonte (vacío: casi quieta). */
  path: [number, number][];
  /** Cuánto se podría desviar. */
  spread: Uncertainty;
  /** Marcas a lo ancho cada 15 min: minuto y sus dos puntas. */
  bars: { m: number; a: [number, number]; b: [number, number] }[];
  /** Zona por donde podría pasar: hasta el horizonte y hasta la mitad (más segura). */
  cone: [number, number][];
  coneNear: [number, number][];
  /** Color de la línea y la zona según el parámetro de «Severo» ('': el de siempre). */
  color: string;
  /** En la punta de la línea: rumbo y velocidad. Arriba de la tormenta: rayos por minuto, o qué puede traer. Debajo, nada. */
  label: string;
  badge: string;
  /** Cuánto importa su cartel frente a los de al lado. */
  peso?: number;
}

export class TrayectoriasLayer {
  private map: MlMap;
  private visible = false;
  private tracks: Trayecto[] = [];
  style: NowcastStyle = 'ambas';
  /** Rumbo y velocidad en la punta de cada línea. */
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
    const col = (c: string) => ['case', ['==', ['coalesce', ['get', 'c'], ''], ''], c, ['get', 'c']] as never;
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
        // Bastante más marcada que antes (0,11 no se veía encima de los colores de la lluvia), pero igual transparente.
        paint: {
          'fill-color': col(dark ? '#f1f5f9' : '#0f172a'),
          // De cerca la zona ocupa media pantalla: más transparente para que se siga viendo lo de abajo.
          'fill-opacity': ['interpolate', ['linear'], ['zoom'],
            7, ['*', ['to-number', ['get', 'f']], ['case', ['==', ['get', 'part'], 'near'], dark ? 0.16 : 0.2, dark ? 0.2 : 0.26]],
            10, ['*', ['to-number', ['get', 'f']], ['case', ['==', ['get', 'part'], 'near'], dark ? 0.07 : 0.09, dark ? 0.09 : 0.11]],
          ] as never,
          'fill-antialias': true,
        },
      },
      beforeId,
    );
    // Borde difuminado del contorno exterior: no es una línea marcada, solo despega la zona de lo de abajo.
    this.map.addLayer(
      {
        id: L_CONE_EDGE,
        type: 'line',
        source: SRC,
        filter: ['all', ['==', ['get', 'k'], 'cone'], ['==', ['get', 'part'], 'far']] as never,
        layout: { ...vis, 'line-join': 'round' },
        paint: { 'line-color': col(dark ? '#f8fafc' : '#0f172a'), 'line-width': zs(1.2, 2.5), 'line-blur': zs(1.2, 2.5), 'line-opacity': 0.55 },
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
        // Punteada: es una estimación, no algo observado.
        paint: { 'line-color': col(ink), 'line-width': zs(1.3, 2.6), 'line-dasharray': [2, 1.5], 'line-opacity': 0.95 },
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
        paint: { 'line-color': col(ink), 'line-width': zs(1, 2), 'line-opacity': 0.95 },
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
        paint: { 'circle-radius': zs(3, 5.5), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': col(ink), 'circle-stroke-width': zs(1.4, 2.4) },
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
        'icon-rotate': ['to-number', ['get', 'rot']] as never,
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
        'text-allow-overlap': false,
        // Donde se amontonan se escribe el que más importa: el del salto y el de más rayos.
        'symbol-sort-key': ['to-number', ['get', 'o']] as never,
      },
      paint: { 'text-color': ['case', ['==', ['get', 'j'], '1'], dark ? '#fbbf24' : '#b45309', ink] as never, 'text-halo-color': halo, 'text-halo-width': 1.8 },
    });
  }

  setStyle(style: NowcastStyle, labels = this.labels) {
    if (style === this.style && labels === this.labels) return;
    this.style = style;
    this.labels = labels;
    this.redraw();
  }

  setTracks(tracks: Trayecto[]) {
    if (!tracks.length && !this.tracks.length) return;
    this.tracks = tracks;
    this.redraw();
  }

  /** Mientras se anima no se escriben los números: cambian en cada imagen y corren de lugar a los nombres de las ciudades. */
  setAnimando(on: boolean) {
    if (on === this.animando) return;
    this.animando = on;
    this.verCapas();
  }
  private animando = false;

  /** Minutos que pasaron desde la imagen, mientras se anima: el camino acompaña a la nube a su velocidad medida. */
  setDesfase(min: number) {
    if (min === this.desfase) return;
    this.desfase = min;
    if (this.visible && this.tracks.length) this.redraw();
  }
  private desfase = 0;

  private redraw() {
    ponerDatos(this.map, SRC, this.geojson());
  }

  setVisible(on: boolean) {
    if (on === this.visible) return;
    this.visible = on;
    this.verCapas();
  }
  private verCapas() {
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', this.visible && !(this.animando && TEXTOS.includes(id)) ? 'visible' : 'none');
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
    /** Desde qué elemento va cada tormenta y cuánto se corre. */
    const corridos: [number, number, number][] = [];
    for (const t of this.tracks) {
      if (this.desfase && t.path.length) corridos.push([features.length, ((t.path[0][0] - t.lon) * this.desfase) / STEP_MIN, ((t.path[0][1] - t.lat) * this.desfase) / STEP_MIN]);
      else if (this.desfase) corridos.push([features.length, 0, 0]);
      if (t.badge) features.push({ type: 'Feature', properties: { k: 'badge', label: t.badge, j: t.badge.includes('SALTO') ? '1' : '0', o: String(-(t.peso ?? 0) - (t.badge.includes('SALTO') ? 1e4 : 0)) }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
      const punta = (n: number) => `${n * STEP_MIN} min${this.labels ? `\n${t.label}` : ''}`;
      // Las casi quietas no se dibujan (un círculo suelto confunde).
      if (!t.path.length) continue;
      if (zone) {
        // Con varias tormentas juntas las zonas se enciman y taparían el mapa: cada una va más clara.
        const cos = Math.cos((t.lat * Math.PI) / 180), al = this.tracks.filter((o) => o.path.length && Math.hypot((o.lon - t.lon) * cos, o.lat - t.lat) < 0.8).length;
        const f = (1 / Math.max(1, al)).toFixed(2);
        features.push({ type: 'Feature', properties: { k: 'cone', part: 'far', c: t.color, f }, geometry: { type: 'Polygon', coordinates: [t.cone] } });
        features.push({ type: 'Feature', properties: { k: 'cone', part: 'near', c: t.color, f }, geometry: { type: 'Polygon', coordinates: [t.coneNear] } });
      }
      if (t.past.length) features.push({ type: 'Feature', properties: { k: 'past' }, geometry: { type: 'LineString', coordinates: [...t.past, [t.lon, t.lat]] } });
      for (const p of t.past) features.push({ type: 'Feature', properties: { k: 'pastdot' }, geometry: { type: 'Point', coordinates: p } });
      if (line) features.push({ type: 'Feature', properties: { k: 'line', c: t.color }, geometry: { type: 'LineString', coordinates: [[t.lon, t.lat], ...t.path] } });
      features.push({ type: 'Feature', properties: { k: 'arrow', rot: String(Math.round(t.heading)) }, geometry: { type: 'Point', coordinates: t.path.at(-1)! } });
      features.push({ type: 'Feature', properties: { k: 'cell', c: t.color }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
      if (bars) {
        features.push({ type: 'Feature', properties: { k: 'end', label: punta(t.path.length) }, geometry: { type: 'Point', coordinates: t.path.at(-1)! } });
        for (const b of t.bars) {
          features.push({ type: 'Feature', properties: { k: 'bar', c: t.color }, geometry: { type: 'LineString', coordinates: [b.a, b.b] } });
          if (b.m < t.path.length * STEP_MIN) features.push({ type: 'Feature', properties: { k: 'bartxt', label: `${b.m}′`, m: String(b.m) }, geometry: { type: 'Point', coordinates: b.b } });
        }
        continue;
      }
      // Solo la última marca lleva texto: con todas, el mapa se llena de números. Las marcas intermedias, solo con la línea.
      t.path.forEach((p, i) => {
        if (i === t.path.length - 1) features.push({ type: 'Feature', properties: { k: 'end', label: punta(i + 1) }, geometry: { type: 'Point', coordinates: p } });
        else if (line) {
          features.push({ type: 'Feature', properties: { k: 'tick', label: '' }, geometry: { type: 'Point', coordinates: p } });
          // De cerca, cada marca con sus minutos (chico, al costado).
          features.push({ type: 'Feature', properties: { k: 'bartxt', label: `${(i + 1) * STEP_MIN}′`, m: String((i + 1) * STEP_MIN) }, geometry: { type: 'Point', coordinates: p } });
        }
      });
    }
    // Por dónde ya pasó no se mueve.
    corridos.forEach(([i, x, y], n) => {
      if (x || y) for (const f of features.slice(i, corridos[n + 1]?.[0])) if (!f.properties.k.startsWith('past')) correr(f.geometry, x, y);
    });
    return { type: 'FeatureCollection' as const, features };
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
