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
import { dropNear, findCells, headingWord, nearestCell, trackCells, type Grid, type Track } from './nowcast.ts';
import { mosaicValues } from './protocolo.ts';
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
const LAYERS = [L_PAST, L_PASTDOT, L_CASE, L_LINE, L_CELL, L_DOT, L_ARROW, L_TXT];
const ARROW_IMG = 'nb-nowcast-arrow';

/** Umbrales de núcleo (dBZ): 45 = tormentas fuertes (por defecto), 35 = todas las tormentas. */
export const NOWCAST_DBZ = 45;
/** Más rápido que esto es casi seguro una mala coincidencia (otra tormenta), no un movimiento real. */
const MAX_KMH = 120;
const MAX_TILES = 16;
const STEP_MIN = 15;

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
  private visible = false;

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
    // Recorrido observado: línea llena y gris, debajo de todo (es lo que ya pasó).
    this.map.addLayer(
      {
        id: L_PAST,
        type: 'line',
        source: SRC,
        filter: ['==', ['get', 'k'], 'past'] as never,
        layout: { ...vis, 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': dark ? '#cbd5e1' : '#334155', 'line-width': 3, 'line-opacity': 0.9 },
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
        paint: { 'circle-radius': 3, 'circle-color': dark ? '#cbd5e1' : '#334155', 'circle-stroke-color': halo, 'circle-stroke-width': 1.2 },
      },
      beforeId,
    );
    this.map.addLayer({ id: L_CASE, type: 'line', source: SRC, filter: isLine, layout: { ...vis, 'line-cap': 'round' }, paint: { 'line-color': halo, 'line-width': 5, 'line-opacity': 0.85 } }, beforeId);
    this.map.addLayer(
      {
        id: L_LINE,
        type: 'line',
        source: SRC,
        filter: isLine,
        layout: { ...vis, 'line-cap': 'butt' },
        // Punteada: es una estimación, no algo observado. Más tenue si la velocidad se tomó de tormentas vecinas.
        paint: { 'line-color': ink, 'line-width': 2.2, 'line-dasharray': [2, 1.5], 'line-opacity': ['case', ['==', ['get', 'src'], 'vecinas'], 0.55, 0.95] as never },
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
        paint: { 'circle-radius': 4.5, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ink, 'circle-stroke-width': 2 },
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
        paint: { 'circle-radius': 3, 'circle-color': ink, 'circle-stroke-color': halo, 'circle-stroke-width': 1.5 },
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
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 8, 1] as never,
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
        'text-size': 11,
        'text-offset': [0, 1.2],
        'text-allow-overlap': false,
      },
      paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.6 },
    });
  }

  setVisible(on: boolean) {
    this.visible = on;
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  private geojson() {
    type Feature = { type: 'Feature'; properties: Record<string, string>; geometry: { type: 'Point'; coordinates: [number, number] } | { type: 'LineString'; coordinates: [number, number][] } };
    const features: Feature[] = [];
    for (const t of this.tracks) {
      // Las casi quietas no se dibujan (un círculo suelto confunde); al tocarlas el panel dice "casi quieta".
      if (!t.path.length) continue;
      if (t.past.length) features.push({ type: 'Feature', properties: { k: 'past' }, geometry: { type: 'LineString', coordinates: [...t.past, [t.lon, t.lat]] } });
      for (const p of t.past) features.push({ type: 'Feature', properties: { k: 'pastdot' }, geometry: { type: 'Point', coordinates: p } });
      features.push({ type: 'Feature', properties: { k: 'line', src: t.source }, geometry: { type: 'LineString', coordinates: [[t.lon, t.lat], ...t.path] } });
      features.push({ type: 'Feature', properties: { k: 'arrow', rot: String(Math.round(t.heading)) }, geometry: { type: 'Point', coordinates: t.path.at(-1)! } });
      features.push({ type: 'Feature', properties: { k: 'cell' }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
      // Solo la última marca lleva texto: con todas, el mapa se llena de números.
      t.path.forEach((p, i) =>
        i < t.path.length - 1 || !t.path.length
          ? features.push({ type: 'Feature', properties: { k: 'tick', label: '' }, geometry: { type: 'Point', coordinates: p } })
          : features.push({ type: 'Feature', properties: { k: 'end', label: `${(i + 1) * STEP_MIN}′` }, geometry: { type: 'Point', coordinates: p } }),
      );
    }
    return { type: 'FeatureCollection' as const, features };
  }

  clear(note: string | null = null) {
    this.tracks = [];
    this.note = note;
    this.key = '';
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
  }

  /**
   * Calcula las trayectorias para la vista. Devuelve true si cambió algo.
   * `cur`: barridos del último cuadro; `all`: todos los barridos bajados; `horizon`: minutos a extrapolar.
   */
  async update(product: string, cur: RadarFrame[], all: RadarFrame[], sites: Map<string, RadarSite>, view: Bounds, mapZoom: number, horizon: number, thr = NOWCAST_DBZ): Promise<boolean> {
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
    const key = `${product}|${withPrev.map((f) => f.id).join(',')}|${prev.map((f) => f.id).join(',')}|${prev2.map((f) => f.id).join(',')}|${z}|${t0.x},${t0.y},${t1.x},${t1.y}|${horizon}|${thr}`;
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
    const tracked = trackCells(gp, gc, {
      thr,
      minPx,
      dtAt: (x, y) => near(x, y).min,
      r: Math.max(3, Math.min(12, Math.ceil((MAX_KMH * maxDt) / 60 / kmPx))),
      nearPx: 150 / kmPx,
      // Una celda que va a más de 20 km/h de diferencia con sus vecinas es casi seguro una mala coincidencia.
      maxDev: 20 / 60 / kmPx,
      maxCells: 25,
    });
    // Un solo trazo por tormenta: los núcleos a menos de ~15 km de otro más intenso son la misma.
    const found = dropNear(tracked, 15 / kmPx);
    // Recorrido observado: el núcleo más cercano a donde "debería" haber estado en cada barrido anterior.
    const prevCells = findCells(gp, thr, minPx);
    const prev2Cells = gp2 ? findCells(gp2, thr, minPx) : [];
    const pastOf = (t: Track): [number, number][] => {
      const d1 = near(t.cx, t.cy).min;
      const tol = (v: number, d: number) => Math.max(8 / kmPx, 0.6 * Math.hypot(t.vx, t.vy) * d + 2);
      const p1 = nearestCell(prevCells, t.cx - t.vx * d1, t.cy - t.vy * d1, tol(t.vx, d1));
      if (!p1) return [];
      const out: [number, number][] = [toLL(p1.cx, p1.cy)];
      const [lon1, lat1] = out[0];
      const r = [...dt2.entries()].find(([code]) => sites.get(code) && Math.hypot(sites.get(code)!.lon - lon1, sites.get(code)!.lat - lat1) < 5);
      const d2 = r ? r[1].min : d1;
      const p2 = nearestCell(prev2Cells, p1.cx - t.vx * d2, p1.cy - t.vy * d2, tol(t.vx, d2));
      if (p2) out.unshift(toLL(p2.cx, p2.cy));
      return out;
    };
    this.tracks = found.flatMap((t) => {
      const [lon, lat] = toLL(t.cx, t.cy);
      const k = (40075 * Math.cos((lat * Math.PI) / 180)) / (ts * 2 ** z);
      const kmh = Math.hypot(t.vx, t.vy) * k * 60;
      if (kmh > MAX_KMH) return [];
      const path: [number, number][] = [];
      // Casi quieta: sin trayectoria.
      if (kmh >= 5) for (let m = STEP_MIN; m <= horizon; m += STEP_MIN) path.push(toLL(t.cx + t.vx * m, t.cy + t.vy * m));
      const [w, n] = toLL(t.box[0] - 0.5, t.box[1] - 0.5);
      const [e, s] = toLL(t.box[2] + 0.5, t.box[3] + 0.5);
      return [{
        lon, lat, kmh, max: t.max, source: t.source, path,
        heading: ((Math.atan2(t.vx, -t.vy) * 180) / Math.PI + 360) % 360,
        prevTime: near(t.cx, t.cy).time,
        past: pastOf(t),
        box: [w, s, e, n] as Bounds,
      }];
    });
    this.key = key;
    this.note = this.tracks.length ? null : `No hay núcleos de más de ${thr} dBZ con movimiento medible en la zona.`;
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
  return `${v}. Estimado ${how}; supone que sigue igual, no si crece o se disipa.`;
}
