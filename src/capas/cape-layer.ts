/**
 * Inestabilidad del GOES-19 (CAPE, shared/inestabilidad.ts): una capa con la imagen más nueva del producto DSI de
 * NOAA. Solo hay dato con cielo despejado: donde hay nubes queda vacío (no es que no haya inestabilidad).
 * Va debajo de la lluvia, encima de las nubes.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { CAPE_STOPS, type DsiInfo } from '../../shared/inestabilidad.ts';
import { SAT_REGION } from '../../shared/satelite.ts';

const REFRESH_MS = 2 * 60_000;
const ANCHOR = 'nb-cape-anchor';
const src = (id: string) => `nb-cape-${id}`;

export class CapeLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private visible = false;
  private shownId: string | null = null;
  private lastFetch = 0;
  private fetching: Promise<void> | null = null;
  info: DsiInfo | null = null;
  error: string | null = null;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if (this.visible && !document.hidden) void this.load();
    }, REFRESH_MS);
  }

  /** Después de un cambio de estilo las capas se pierden: se vuelven a poner (encima de las nubes, debajo de la lluvia). */
  attach(beforeId: string | undefined) {
    this.shownId = null;
    if (!this.map.getLayer(ANCHOR)) this.map.addLayer({ id: ANCHOR, type: 'background', layout: { visibility: 'none' }, paint: { 'background-opacity': 0 } }, this.map.getLayer('nb-alert-line') ? 'nb-alert-line' : beforeId);
    this.sync();
  }

  show(on: boolean) {
    this.visible = on;
    if (on && Date.now() - this.lastFetch > REFRESH_MS) void this.load();
    this.sync();
  }

  private load(): Promise<void> {
    this.fetching ??= (async () => {
      this.lastFetch = Date.now();
      try {
        const r = await fetch('/api/satelite/inestabilidad');
        const j = (await r.json()) as DsiInfo;
        if (!j.id) throw new Error(j.status?.error ?? `el servidor respondió ${r.status}`);
        this.info = j;
        this.error = null;
      } catch (e) {
        this.error = (e as Error).message;
      }
      this.sync();
      this.onUpdate();
    })().finally(() => (this.fetching = null));
    return this.fetching;
  }

  private sync() {
    if (!this.map.getLayer(ANCHOR)) return;
    const want = this.visible ? (this.info?.id ?? null) : null;
    if (this.shownId && this.shownId !== want) {
      if (this.map.getLayer(src(this.shownId))) this.map.removeLayer(src(this.shownId));
      if (this.map.getSource(src(this.shownId))) this.map.removeSource(src(this.shownId));
      this.shownId = null;
    }
    if (!want || this.shownId === want) return;
    if (!this.map.getSource(src(want)))
      this.map.addSource(src(want), {
        type: 'raster',
        tiles: [`/api/satelite/teselas/cape/${want}/{z}/{x}/{y}.png`],
        tileSize: 256,
        // ~10 km por celda: más zoom no agrega nada.
        maxzoom: 6,
        bounds: [SAT_REGION.w, SAT_REGION.s, SAT_REGION.e, SAT_REGION.n],
        attribution: 'Inestabilidad: NOAA GOES-19 (DSI)',
      });
    if (!this.map.getLayer(src(want))) this.map.addLayer({ id: src(want), type: 'raster', source: src(want), paint: { 'raster-opacity': 0.9, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, ANCHOR);
    this.shownId = want;
  }
}

/** Leyenda: escala del CAPE y qué significa. */
export function capeLegendHtml(info: DsiInfo | null, when: string, error: string | null): string {
  const lo = 0, hi = 4500;
  const pos = (j: number) => ((j - lo) / (hi - lo)) * 100;
  const grad = ['transparent 0%', `transparent ${pos(CAPE_STOPS[0][0]).toFixed(1)}%`, ...CAPE_STOPS.map(([j, c]) => `${c} ${pos(j).toFixed(1)}%`)].join(',');
  const state = info ? '' : error ? `<div class="rl-words rl-static">Sin datos: ${error}</div>` : '<div class="rl-words rl-static">Bajando…</div>';
  return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">Inestabilidad · CAPE J/kg <span class="muted">(GOES-19 · NOAA${when ? ` · ${when}` : ''})</span></span></div><div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div><div class="rl-ticks">${[500, 1000, 2000, 3000, 4000]
    .map((j) => `<span style="left:${pos(j).toFixed(1)}%">${j}</span>`)
    .join('')}</div>${state}<div class="rl-words rl-static">Energía disponible para las tormentas: más CAPE, corrientes ascendentes potencialmente más fuertes si algo las dispara. Solo con cielo despejado: donde hay nubes no hay dato.</div></div>`;
}
