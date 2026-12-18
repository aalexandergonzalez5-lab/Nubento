/**
 * Megarrayos: el recorrido de los rayos de 100 km o más de la última media hora (y, más finos, los de 50 a 100 km),
 * medidos con los pedazos de luz que ve el GLM del GOES-19 (server/providers/glm/largos.ts).
 *
 * Cada tramo se colorea por el momento del rayo: blanco donde empezó, celeste en el medio y azul donde terminó (contrasta con los colores del satélite); así
 * se ve hacia dónde se propagó. La forma es aproximada (el satélite ve la luz a través de la nube, con píxeles de
 * ~8–14 km): une los puntos de luz por el camino más corto, no dibuja el canal exacto.
 */
import type { Map as MlMap } from 'maplibre-gl';
import type { LongFlashMark, LongFlashesResponse } from '../../shared/rayos.ts';
import { hhmm } from './logic.ts';

const SRC = 'nb-largos';
const L_HALO = 'nb-largos-halo';
const L_LINE = 'nb-largos-line';
const L_END = 'nb-largos-end';
const L_TXT = 'nb-largos-txt';
const LAYERS = [L_HALO, L_LINE, L_END, L_TXT];
const REFRESH_MS = 60_000;
export const LARGO_COLORS = ['#ffffff', '#67e8f9', '#3b82f6'] as const;

export class LongFlashLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private visible = false;
  private time: number | null = null;
  data: LongFlashesResponse | null = null;
  error: string | null = null;
  private loading = false;
  private last = 0;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if (this.visible && !document.hidden) void this.load();
    }, REFRESH_MS);
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson(), attribution: 'Megarrayos: NOAA GOES-19 (GLM)' });
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    const line = ['==', ['geometry-type'], 'LineString'] as never;
    const mega = ['==', ['get', 'mega'], 1] as never;
    const w = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 4, ['case', mega, a, a * 0.5], 9, ['case', mega, b, b * 0.5]] as never;
    this.map.addLayer(
      { id: L_HALO, type: 'line', source: SRC, filter: line, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#020617' : '#1e1b4b', 'line-width': w(4, 6), 'line-opacity': ['case', mega, 0.55, 0.3] as never } },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_LINE,
        type: 'line',
        source: SRC,
        filter: line,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['interpolate', ['linear'], ['get', 'p'], 0, LARGO_COLORS[0], 0.5, LARGO_COLORS[1], 1, LARGO_COLORS[2]] as never,
          'line-width': w(1.6, 2.6),
          'line-opacity': ['case', mega, 1, 0.7] as never,
        },
      },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_END,
        type: 'circle',
        source: SRC,
        filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'k'], 'end']] as never,
        layout: { visibility: 'none' },
        paint: { 'circle-radius': 3.2, 'circle-color': '#ffffff', 'circle-stroke-color': '#1e1b4b', 'circle-stroke-width': 1.2 },
      },
      beforeId,
    );
    this.map.addLayer({
      id: L_TXT,
      type: 'symbol',
      source: SRC,
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'k'], 'txt']] as never,
      layout: {
        visibility: 'none',
        'text-field': ['get', 'label'] as never,
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 8, 12] as never,
        'text-allow-overlap': false,
      },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#3b0764', 'text-halo-width': 1.6 },
    });
    this.sync();
  }

  /** Prender o apagar; `t`: hora del cuadro del radar (null = en vivo). Se muestran los rayos de la media hora hasta ahí. */
  show(on: boolean, t: number | null) {
    const was = this.visible;
    this.visible = on;
    this.time = t;
    if (on && (!was || Date.now() - this.last > REFRESH_MS)) void this.load();
    this.sync();
  }

  /** Los rayos largos que corresponden a la hora que se mira. */
  shown(): LongFlashMark[] {
    if (!this.visible || !this.data) return [];
    const end = this.time ?? Infinity;
    return this.data.flashes.filter((f) => Date.parse(f.t) <= end && Date.parse(f.t) > (this.time ?? -Infinity) - 30 * 60_000);
  }

  private async load() {
    if (this.loading) return;
    this.loading = true;
    this.last = Date.now();
    try {
      const r = await fetch('/api/rayos/largos');
      this.data = (await r.json()) as LongFlashesResponse;
      this.error = null;
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.loading = false;
    }
    this.sync();
    this.onUpdate();
  }

  private geojson() {
    type F = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };
    const out: F[] = [];
    // Los más cortos primero: los megarrayos quedan arriba.
    for (const f of [...this.shown()].reverse()) {
      const mega = f.km >= (this.data?.megaKm ?? 100) ? 1 : 0;
      const pts = f.pts ?? [];
      const dur = Math.max(0.001, pts.reduce((m, p) => Math.max(m, p[2]), 0));
      for (const [i, j] of f.edges ?? []) {
        const a = pts[i], b = pts[j];
        out.push({ type: 'Feature', properties: { mega, p: Math.max(a[2], b[2]) / dur }, geometry: { type: 'LineString', coordinates: [[a[0], a[1]], [b[0], b[1]]] } });
      }
      if (!mega) continue;
      for (const e of [f.a, f.b]) out.push({ type: 'Feature', properties: { k: 'end' }, geometry: { type: 'Point', coordinates: e } });
      out.push({ type: 'Feature', properties: { k: 'txt', label: `${Math.round(f.km)} km` }, geometry: { type: 'Point', coordinates: [f.lon, f.lat] } });
    }
    return { type: 'FeatureCollection' as const, features: out };
  }

  private sync() {
    const src = this.map.getSource(SRC) as { setData(d: unknown): void } | undefined;
    if (!src) return;
    src.setData(this.geojson());
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', this.visible ? 'visible' : 'none');
  }

  /** El rayo largo que pasa más cerca de un punto (a menos de `km` de alguno de sus puntos de luz). */
  near(lng: number, lat: number, km = 15): LongFlashMark | null {
    const cos = Math.cos((lat * Math.PI) / 180);
    let best: LongFlashMark | null = null, bd = km;
    for (const f of this.shown())
      for (const p of f.pts ?? []) {
        const d = Math.hypot((p[0] - lng) * 111.32 * cos, (p[1] - lat) * 111.32);
        if (d < bd) (bd = d), (best = f);
      }
    return best;
  }
}

const n1 = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 1 });

/** Texto de un rayo largo para la lectura del punto. */
export function longFlashText(f: LongFlashMark, latest: string | null, megaKm = 100): { k: string; v: string; sub: string } {
  const ago = latest ? Math.max(0, Math.round((Date.parse(latest) - Date.parse(f.t)) / 60_000)) : null;
  return {
    k: f.km >= megaKm ? 'Megarrayo' : 'Rayo largo',
    v: `${Math.round(f.km)} km`,
    sub: `${n1(f.s)} s de duración · ${hhmm(Date.parse(f.t))}${ago !== null ? ` (hace ${ago} min)` : ''} · satélite GLM`,
  };
}

/** Leyenda: colores, los más largos de la media hora y el más largo de hoy. */
export function longFlashLegendHtml(l: LongFlashLayer): string {
  const d = l.data;
  const fl = l.shown();
  const mega = d?.megaKm ?? 100;
  const nMega = fl.filter((f) => f.km >= mega).length;
  const grad = `linear-gradient(90deg,${LARGO_COLORS.join(',')})`;
  const top = fl
    .slice(0, 3)
    .map((f) => `<li><b>${Math.round(f.km)} km</b> · ${n1(f.s)} s · ${hhmm(Date.parse(f.t))}</li>`)
    .join('');
  const best = d?.best
    ? `<div class="rl-words rl-static">Más largo de hoy: <b>${Math.round(d.best.km)} km</b> · ${n1(d.best.s)} s · ${hhmm(Date.parse(d.best.t))}${
        Date.parse(d.best.since) > Date.parse(d.best.t.slice(0, 10) + 'T03:00:00Z') + 60_000 ? ` <span class="muted">(desde las ${hhmm(Date.parse(d.best.since))}, cuando arrancó el servidor)</span>` : ''
      }</div>`
    : '';
  const state = !d ? (l.error ? `Sin datos: ${l.error}.` : 'Buscando…') : fl.length ? `${nMega ? `${nMega} megarrayo${nMega > 1 ? 's' : ''}` : 'Ningún megarrayo'} en la última media hora${fl.length > nMega ? `; los más finos son de 50 a ${mega} km` : ''}.` : 'Ningún rayo de 50 km o más en la última media hora.';
  return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">Megarrayos <span class="muted">(rayos de ${mega} km o más · GLM)</span></span></div><div class="rl-bar" style="background:${grad}"></div><div class="rl-words"><span style="left:0;transform:none">empieza</span><span style="left:100%;transform:translateX(-100%)">termina</span></div><div class="rl-words rl-static">${state}</div>${
    top ? `<ul class="rl-list">${top}</ul>` : ''
  }${best}<div class="rl-words rl-static">Largo: la mayor distancia entre dos puntos de luz del mismo rayo, como mide la OMM sus récords. El satélite corta los rayos largos en pedazos y acá se vuelven a unir (Peterson y otros 2020). La forma es aproximada.</div></div>`;
}
