/**
 * Capa «Severo» (shared/peligros.ts): de fondo, dónde los modelos dan hoy mejor ambiente; encima, la zona de cada tope que
 * sobresale (ahí está lo más fuerte de la tormenta) y por dónde pasaron en las últimas 2 h. El color de cada tormenta y su
 * texto los pone tormentas-sat-layer.ts.
 */
import type { ImageSource, Map as MlMap } from 'maplibre-gl';
import { ALT_STOPS, AMBIENTE, PEL_COLORS, PEL_NOMBRE, ZONA_KM, type PeligroId, type Peligros, type TrazaResponse } from '../../shared/peligros.ts';
import { FONDO } from './satelite-layer.ts';
import type { SatStormsResponse } from '../../shared/tormentas-sat.ts';

const IMG = 'nb-pel-amb-';
/** Los que tienen un ambiente que mostrar (la altura es solo de la tormenta). */
const CON_FONDO: PeligroId[] = ['granizo', 'rafagas', 'supercelda'];
const SRC = 'nb-pel';
const L_TRAZA = 'nb-pel-traza', L_ZONA = 'nb-pel-zona', L_BORDE = 'nb-pel-borde';
const ESQUINAS: [[number, number], [number, number], [number, number], [number, number]] = [[-80, -15], [-45, -15], [-45, -60], [-80, -60]];
const REFRESH_MS = 10 * 60_000;

/** Color de una altura (km), interpolado. */
export function colorAltura(km: number): string {
  let c = ALT_STOPS[0][1];
  for (const [v, k] of ALT_STOPS) if (km >= v) c = k;
  return c;
}

/** Lo más probable de lo elegido (0–3), sin contar la altura. */
export const maxPeligro = (p: Peligros | null | undefined, qs: PeligroId[]) => Math.max(0, ...qs.map((q) => (q === 'altura' || !p ? 0 : p[q].c)));
/** Color de una tormenta: el del peligro elegido más probable, o el de la altura si es lo único elegido. '' si no hay. */
export function colorPeligro(p: Peligros | null | undefined, qs: PeligroId[]): string {
  if (qs.length === 1 && qs[0] === 'altura') return p?.altura ? colorAltura(p.altura) : '';
  const c = maxPeligro(p, qs);
  return c ? PEL_COLORS[c] : '';
}

export class PeligroLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private que: PeligroId[] = [];
  private storms: SatStormsResponse | null = null;
  private traza = new Map<string, TrazaResponse>();
  private pidiendo = '';
  private urls = new Map<PeligroId, string>();
  private tic = 0;
  /** El ambiente de los modelos no se pudo cargar. */
  sinModelos = false;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if (this.que.length && !document.hidden) (this.tic++, void this.ambiente());
    }, REFRESH_MS);
  }

  attach(beforeId: string | undefined) {
    this.urls.clear();
    const m = this.map;
    if (!m.getSource(SRC)) m.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    for (const id of [L_TRAZA, L_ZONA, L_BORDE]) if (m.getLayer(id)) m.removeLayer(id);
    const k = (v: string) => ['==', ['get', 'k'], v] as never;
    m.addLayer({ id: L_TRAZA, type: 'circle', source: SRC, filter: k('traza'), paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 4, 2.2, 7, 5, 10, 34] as never, 'circle-color': '#e879f9', 'circle-opacity': ['interpolate', ['linear'], ['get', 'min'], 10, 0.5, 120, 0.12] as never } }, beforeId);
    m.addLayer({ id: L_ZONA, type: 'fill', source: SRC, filter: k('zona'), paint: { 'fill-color': ['get', 'c'] as never, 'fill-opacity': 0.38 } }, beforeId);
    m.addLayer({ id: L_BORDE, type: 'line', source: SRC, filter: k('zona'), paint: { 'line-color': '#fff', 'line-width': 1.6 } }, beforeId);
    void this.ambiente();
    this.pintar();
  }

  show(que: PeligroId[], r: SatStormsResponse | null) {
    const cambio = que.join() !== this.que.join();
    this.que = que;
    this.storms = r;
    if (cambio) void this.ambiente();
    this.pintar();
    if (que.length && r?.frame && !this.traza.has(r.frame)) void this.pedirTraza(r.frame);
  }

  private async pedirTraza(id: string) {
    if (this.pidiendo === id) return;
    this.pidiendo = id;
    try {
      const x = await fetch(`/api/satelite/traza?id=${id}`);
      if (!x.ok) return;
      this.traza.set(id, (await x.json()) as TrazaResponse);
      while (this.traza.size > 14) this.traza.delete(this.traza.keys().next().value!);
      this.pintar();
    } catch {
      /* sin el recorrido se ve igual lo de ahora */
    } finally {
      if (this.pidiendo === id) this.pidiendo = '';
    }
  }

  /** El fondo de cada peligro elegido, debajo de las nubes. Con varios a la vez, más transparentes. */
  private async ambiente() {
    const m = this.map, qs = CON_FONDO.filter((q) => this.que.includes(q));
    for (const q of CON_FONDO) if (!qs.includes(q) && m.getLayer(IMG + q)) m.setLayoutProperty(IMG + q, 'visibility', 'none');
    if (!qs.length) return;
    const antes = this.sinModelos;
    const oks = await Promise.all(qs.map(async (q) => {
      const url = `/api/modelos/ambiente/${q}.png${this.tic ? `?n=${this.tic}` : ''}`;
      const ok = await fetch(url).then((r) => r.ok, () => false);
      // Mientras llegaba se pudo apagar, o el mapa cambió de estilo.
      if (!ok || !this.que.includes(q) || !m.getLayer(FONDO)) return ok;
      const s = m.getSource(IMG + q) as ImageSource | undefined;
      if (!s) m.addSource(IMG + q, { type: 'image', url, coordinates: ESQUINAS });
      else if (this.urls.get(q) !== url) s.updateImage({ url, coordinates: ESQUINAS });
      this.urls.set(q, url);
      if (!m.getLayer(IMG + q)) m.addLayer({ id: IMG + q, type: 'raster', source: IMG + q, paint: { 'raster-fade-duration': 0 } }, FONDO);
      m.setLayoutProperty(IMG + q, 'visibility', 'visible');
      m.setPaintProperty(IMG + q, 'raster-opacity', [1, 0.8, 0.5, 0.35][CON_FONDO.filter((x) => this.que.includes(x)).length]);
      return true;
    }));
    this.sinModelos = !oks.some(Boolean);
    if (antes !== this.sinModelos) this.onUpdate();
  }

  private pintar() {
    const s = this.map.getSource(SRC) as { setData(d: unknown): void } | undefined;
    if (!s) return;
    const qs = this.que, fs: unknown[] = [];
    if (qs.length) {
      for (const t of this.traza.get(this.storms?.frame ?? '')?.topes ?? []) fs.push({ type: 'Feature', properties: { k: 'traza', min: t.min }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
      for (const st of this.storms?.storms ?? []) {
        const c = colorPeligro(st.pel, qs);
        if (c) for (const [lon, lat] of st.topes ?? []) fs.push({ type: 'Feature', properties: { k: 'zona', c }, geometry: { type: 'Polygon', coordinates: [circulo(lon, lat, ZONA_KM)] } });
      }
    }
    s.setData({ type: 'FeatureCollection', features: fs });
  }
}

function circulo(lon: number, lat: number, km: number): [number, number][] {
  const cos = Math.cos((lat * Math.PI) / 180);
  return Array.from({ length: 33 }, (_, i) => {
    const a = (i / 32) * 2 * Math.PI;
    return [lon + (km * Math.sin(a)) / (111.32 * cos), lat + (km * Math.cos(a)) / 111.32];
  });
}

/** Referencias de lo elegido. */
export function peligroLegendHtml(qs: PeligroId[], sinModelos: boolean): string {
  const punto = (c: string, t: string) => `<span><i style="background:${c};border-radius:50%;width:10px;height:10px"></i>${t}</span>`;
  const soloAltura = qs.length === 1 && qs[0] === 'altura', conFondo = qs.filter((q) => q !== 'altura') as Exclude<PeligroId, 'altura'>[];
  const colores = soloAltura ? ALT_STOPS.map(([v, c]) => punto(c, `${v}`)).join('') + '<span>km</span>' : ['muy baja', 'baja', 'media', 'alta'].map((t, i) => punto(PEL_COLORS[i], t)).join('');
  const fondo = soloAltura ? '' : `<div class="rl-words rl-static">${sinModelos ? 'Los modelos todavía no están cargados.' : `Fondo: ambiente de hoy según los modelos (${conFondo.map((q) => AMBIENTE[q].titulo).join('; ')}).`}</div>`;
  const varias = conFondo.length > 1 ? '<div class="rl-words rl-static">El color de cada tormenta es el de lo más probable; al lado, cada cosa.</div>' : '';
  return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">${qs.map((q) => PEL_NOMBRE[q]).join(' + ')} <span class="muted">${soloAltura ? '(estimada)' : '(posible, estimado)'}</span></span></div><div class="rl-types rl-clave">${colores}</div>${varias}${fondo}<div class="rl-words rl-static">Borde blanco: lo más fuerte ahora. Lila: por dónde pasó. Tocá una tormenta para ver por qué.</div></div>`;
}
