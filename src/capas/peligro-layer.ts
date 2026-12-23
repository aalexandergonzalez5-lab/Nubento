/**
 * Capa «Severo» (shared/peligros.ts), un parámetro a la vez. Todo son polígonos, para que se vea lo de abajo: lo más
 * fuerte de cada tormenta va rayado del color de su probabilidad (como se hacía con el radar). Dónde los modelos dan mejor ambiente está en
 * el mapa de riesgo del inicio. En lila, por dónde pasó en las últimas 2 h. El color de la línea de hacia dónde va lo pone trayectorias-layer.ts.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { ALT_STOPS, colorPeligro, etiqueta, PEL_COLORS, PEL_NOMBRE, ZONA_KM, type PeligroId, type TrazaResponse } from '../../shared/peligros.ts';
import { TORNADO_TEXT } from '../../shared/modelos.ts';
import { porNucleo, type SatStormsResponse } from '../../shared/tormentas-sat.ts';

const SRC = 'nb-pel';
const L_TRAZA = 'nb-pel-traza', L_ZONA = 'nb-pel-zona', L_HALO = 'nb-pel-halo', L_CLARO = 'nb-pel-claro', L_BORDE = 'nb-pel-borde', L_PUNTO = 'nb-pel-punto', L_TXT = 'nb-pel-txt';
const LAYERS = [L_TRAZA, L_ZONA, L_HALO, L_CLARO, L_BORDE, L_PUNTO, L_TXT];
const COLORES = [...new Set([...PEL_COLORS, ...ALT_STOPS.map(([, c]) => c)])];

/** Rayado diagonal de un color (se repite). */
function rayado(color: string): ImageData {
  const s = 24, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.lineCap = 'square';
  // Un borde oscuro en cada raya: el rojo se tiene que ver también sobre el rojo de las nubes.
  for (const [col, ancho] of [['rgba(15,23,42,.75)', 8], [color, 4]] as const) for (const o of [-s, 0, s]) {
    g.strokeStyle = col;
    g.lineWidth = ancho;
    g.beginPath();
    g.moveTo(o, s);
    g.lineTo(o + s, 0);
    g.stroke();
  }
  return g.getImageData(0, 0, s, s);
}

export class PeligroLayer {
  private map: MlMap;
  /** En un panel de la pantalla dividida no hay otra capa que ponga el punto y el texto de cada tormenta. */
  private solo: boolean;
  private que: PeligroId | null = null;
  private storms: SatStormsResponse | null = null;
  private traza = new Map<string, TrazaResponse>();
  private pidiendo = '';

  constructor(map: MlMap, solo = false) {
    this.map = map;
    this.solo = solo;
  }
  /** Se cerró el panel. */
  soltar() {
    this.que = null;
  }

  attach(beforeId: string | undefined) {
    const m = this.map;
    if (!m.getSource(SRC)) m.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    for (const id of LAYERS) if (m.getLayer(id)) m.removeLayer(id);
    for (const c of COLORES) if (!m.hasImage(`nb-pel-${c}`)) m.addImage(`nb-pel-${c}`, rayado(c), { pixelRatio: 2 });
    const k = (v: string) => ['==', ['get', 'k'], v] as never, c = ['get', 'c'] as never;
    m.addLayer({ id: L_TRAZA, type: 'circle', source: SRC, filter: k('traza'), paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 4, 1.6, 7, 4, 10, 28] as never, 'circle-color': '#e879f9', 'circle-opacity': ['interpolate', ['linear'], ['get', 'min'], 10, 0.4, 120, 0.1] as never } }, beforeId);
    m.addLayer({ id: L_ZONA, type: 'fill', source: SRC, filter: k('zona'), paint: { 'fill-pattern': ['concat', 'nb-pel-', ['get', 'c']] as never } }, beforeId);
    m.addLayer({ id: L_HALO, type: 'line', source: SRC, filter: k('zona'), layout: { 'line-join': 'round' }, paint: { 'line-color': '#0f172a', 'line-width': 7, 'line-opacity': 0.85 } }, beforeId);
    m.addLayer({ id: L_CLARO, type: 'line', source: SRC, filter: k('zona'), layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 4.5 } }, beforeId);
    m.addLayer({ id: L_BORDE, type: 'line', source: SRC, filter: k('zona'), layout: { 'line-join': 'round' }, paint: { 'line-color': c, 'line-width': 2.5 } }, beforeId);
    if (this.solo) {
      m.addLayer({ id: L_PUNTO, type: 'circle', source: SRC, filter: k('punto'), paint: { 'circle-radius': 3, 'circle-color': c, 'circle-stroke-color': '#0f172a', 'circle-stroke-width': 1 } }, beforeId);
      m.addLayer({ id: L_TXT, type: 'symbol', source: SRC, filter: k('punto'), minzoom: 5, layout: { 'text-field': ['get', 't'] as never, 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1], 'text-anchor': 'bottom' }, paint: { 'text-color': '#fff', 'text-halo-color': '#0f172a', 'text-halo-width': 1.5 } });
    }
    this.pintar();
  }

  show(que: PeligroId | null, r: SatStormsResponse | null) {
    const cambio = que !== this.que;
    if (!cambio && (!que || r === this.storms)) return;
    this.que = que;
    this.storms = r;
    this.pintar();
    if (que && r?.frame && !this.traza.has(r.frame)) void this.pedirTraza(r.frame);
  }

  private async pedirTraza(id: string) {
    if (this.pidiendo === id) return;
    this.pidiendo = id;
    try {
      const x = await fetch(`/api/satelite/traza?id=${id}`);
      if (!x.ok) return;
      this.traza.set(id, (await x.json()) as TrazaResponse);
      while (this.traza.size > 60) this.traza.delete(this.traza.keys().next().value!);
      this.pintar();
    } catch {
      /* sin el recorrido se ve igual lo de ahora */
    } finally {
      if (this.pidiendo === id) this.pidiendo = '';
    }
  }

  private pintar() {
    const s = this.map.getSource(SRC) as { setData(d: unknown): void } | undefined;
    if (!s) return;
    const q = this.que, fs: unknown[] = [];
    if (q) {
      for (const t of this.traza.get(this.storms?.frame ?? '')?.topes ?? []) fs.push({ type: 'Feature', properties: { k: 'traza', min: t.min }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
      for (const st of porNucleo(this.storms?.storms ?? [])) {
        const c = colorPeligro(st.pel, q);
        // Lo guardado antes de que hubiera polígonos: un círculo en cada tope.
        if (c) for (const z of st.zonas ?? (st.topes?.length ? st.topes : [[st.lon, st.lat]]).map(([lon, lat]) => circulo(lon, lat, ZONA_KM))) fs.push({ type: 'Feature', properties: { k: 'zona', c }, geometry: { type: 'Polygon', coordinates: [z] } });
        if (this.solo) fs.push({ type: 'Feature', properties: { k: 'punto', c: c || PEL_COLORS[0], t: etiqueta(st.pel, q) }, geometry: { type: 'Point', coordinates: [st.lon, st.lat] } });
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

/** Referencias del parámetro elegido. */
export function peligroLegendHtml(q: PeligroId): string {
  const punto = (c: string, t: string) => `<span><i style="background:${c};border-radius:50%;width:10px;height:10px"></i>${t}</span>`;
  const colores = q === 'altura' ? ALT_STOPS.map(([v, c]) => punto(c, `${v}`)).join('') + '<span>km</span>' : ([1, 2, 3] as const).map((i) => punto(PEL_COLORS[i], q === 'tornado' ? TORNADO_TEXT[i].toLowerCase() : ['baja', 'media', 'alta'][i - 1])).join('');
  const ojo = q === 'tornado' ? '<div class="rl-words rl-static">Es solo el ambiente: el satélite no ve tornados, y aun con todo a favor casi ninguna tormenta da uno.</div>' : '';
  return `<div class="rl-sat rl-pel"><div class="rl-title"><span class="rl-t">${PEL_NOMBRE[q]} <span class="muted">(estimado, no oficial)</span></span></div><div class="rl-types rl-clave">${colores}</div><details class="rl-que"><summary>Qué es cada cosa</summary>${ojo}<div class="rl-words rl-static">Rayado: dónde está ahora lo más fuerte de cada tormenta. Lila: por dónde pasó. Tocá una tormenta para ver por qué.</div></details></div>`;
}
