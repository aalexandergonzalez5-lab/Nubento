/**
 * Megarrayos: el recorrido de los rayos de 100 km o más de la última media hora (y, más finos, los de 50 a 100 km),
 * medidos con los pedazos de luz que ve el GLM del GOES-19 (server/providers/glm/largos.ts).
 *
 * Cada tramo se colorea por el momento del rayo: blanco donde empezó, celeste en el medio y azul donde terminó (contrasta con los colores del satélite); así
 * se ve hacia dónde se propagó. La forma es aproximada (el satélite ve la luz a través de la nube, con píxeles de
 * ~8–14 km): une los puntos de luz por el camino más corto, no dibuja el canal exacto.
 */
import { numero } from '../../shared/formato.ts';
import { claimPanel, releasePanel } from './panel.ts';
import type { Map as MlMap } from 'maplibre-gl';
import { HUECO_KM, kmEntre, type LongFlashMark, type LongFlashesResponse } from '../../shared/rayos.ts';
import { ponerDatos } from '../map/datos.ts';
import { hhmm } from './logic.ts';
import { historia } from './cuadros-sat.ts';
import { canalDe, kmTxt, PintorMegas } from './megas-anim.ts';
import { liviano } from '../map/fluidez.ts';

const SRC = 'nb-largos';
const L_HALO = 'nb-largos-halo';
const L_LINE = 'nb-largos-line';
const L_END = 'nb-largos-end';
const L_TXT = 'nb-largos-txt';
const L_GAP = 'nb-largos-hueco';
const LAYERS = [L_HALO, L_LINE, L_GAP, L_END, L_TXT];
const PLAY_SRC = 'nb-largos-play';
const L_PLAY_GLOW = 'nb-largos-play-glow';
const L_PLAY_LINE = 'nb-largos-play-line';
const L_PLAY_HEAD = 'nb-largos-play-head';
const L_PLAY_GAP = 'nb-largos-play-hueco';
const PLAY_LAYERS = [L_PLAY_GLOW, L_PLAY_LINE, L_PLAY_GAP, L_PLAY_HEAD];
/** Velocidades de la repetición: el rayo dura unos segundos; en lento se ve cómo avanza. */
const SPEEDS = [
  { k: 'lento', f: 0.25, label: 'Lento ×¼' },
  { k: 'medio', f: 0.5, label: '×½' },
  { k: 'real', f: 1, label: 'Real' },
] as const;
const REFRESH_MS = 60_000;
export const LARGO_COLORS = ['#ffffff', '#67e8f9', '#3b82f6'] as const;

// El canal se marca; las ramas (`c` 0) van finas y suaves para que se siga el recorrido.
const OP_LINE = ['case', ['==', ['get', 'c'], 0], 0.4, ['==', ['get', 'mega'], 1], 1, 0.7] as never;
const OP_HALO = ['case', ['==', ['get', 'c'], 0], 0, ['==', ['get', 'mega'], 1], 0.55, 0.3] as never;
const SOLO_CANAL = (o: number) => ['case', ['==', ['get', 'c'], 0], 0, o] as never;

export class LongFlashLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private visible = false;
  private time: number | null = null;
  data: LongFlashesResponse | null = null;
  error: string | null = null;
  private loading: Promise<void> | null = null;
  private last = 0;
  /** Con cuánta historia se pidieron (min): la media hora de ahora o todo lo que abarca la barra. */
  private pedidos = 0;
  private animando = false;
  /** Mientras se anima, en vez de las capas: un lienzo donde cada uno nace y avanza. */
  private lienzo: HTMLCanvasElement | null = null;
  private pintor: { p: PintorMegas; de: LongFlashesResponse } | null = null;
  /** Repetición en curso (null: ninguna). */
  private play: { f: LongFlashMark; dur: number; t0: number; speed: number; raf: number; done: boolean } | null = null;
  private speed = 0.5;
  private box: HTMLDivElement | null = null;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if (this.visible && !document.hidden) void this.load();
    }, REFRESH_MS);
    // Los de la lista de la leyenda también: va hasta el rayo y lo repite.
    document.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-lf]');
      if (!el) return;
      const f = this.shown()[Number(el.dataset.lf)];
      if (!f) return;
      const [w, s, ea, n] = bbox(f);
      const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rbar-b')) || 200;
      // Arriba queda lugar para el cartel de la repetición; abajo, para la hoja.
      map.fitBounds([w, s, ea, n], { padding: { top: top + 150, bottom: 220, left: 30, right: 30 }, maxZoom: 8, duration: 700 });
      setTimeout(() => this.replay(f), 720);
    });
  }

  /** Tocar el mapa: si hay un rayo largo cerca, lo repite como fue (y el toque no abre nada más). */
  tap(lng: number, lat: number): boolean {
    if (!this.visible) return false;
    const km = Math.max(6, 25 * 2 ** (6 - this.map.getZoom()));
    const f = this.near(lng, lat, Math.min(km, 40));
    if (!f) return false;
    this.replay(f);
    return true;
  }

  private readonly closeMe = () => this.stopPlay();

  /** Repite un rayo largo: se dibuja de a poco, en el orden en que se iluminó cada pedazo. */
  replay(f: LongFlashMark) {
    this.stopPlay(false);
    const pts = f.pts ?? [];
    const edges = f.edges ?? [];
    if (!pts.length) return;
    const dur = Math.max(0.05, pts.reduce((m, p) => Math.max(m, p[2]), 0));
    // La punta que avanza, solo por el canal.
    const canal = canalDe(f), tronco = new Set(edges.filter(([i, j]) => canal.has(i * 1000 + j)).flat());
    const features = [
      ...edges.map(([i, j]) => ({ type: 'Feature', properties: { c: canal.has(i * 1000 + j) ? 1 : 0, h: hueco(pts[i], pts[j]), tt: Math.max(pts[i][2], pts[j][2]), p: Math.max(pts[i][2], pts[j][2]) / dur }, geometry: { type: 'LineString', coordinates: [[pts[i][0], pts[i][1]], [pts[j][0], pts[j][1]]] } })),
      ...pts.filter((_, i) => tronco.has(i)).map((p) => ({ type: 'Feature', properties: { tt: p[2] }, geometry: { type: 'Point', coordinates: [p[0], p[1]] } })),
    ];
    (this.map.getSource(PLAY_SRC) as { setData(d: unknown): void } | undefined)?.setData({ type: 'FeatureCollection', features });
    for (const id of PLAY_LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', 'visible');
    // Los demás rayos, atenuados mientras tanto.
    if (this.map.getLayer(L_LINE)) this.map.setPaintProperty(L_LINE, 'line-opacity', SOLO_CANAL(0.2)), this.map.setPaintProperty(L_GAP, 'line-opacity', SOLO_CANAL(0.2));
    if (this.map.getLayer(L_HALO)) this.map.setPaintProperty(L_HALO, 'line-opacity', SOLO_CANAL(0.1));
    this.play = { f, dur, t0: performance.now(), speed: this.speed, raf: 0, done: false };
    this.showBox();
    const tick = () => {
      const pl = this.play;
      if (!pl) return;
      const sec = Math.min(pl.dur, ((performance.now() - pl.t0) / 1000) * pl.speed);
      this.setProgress(sec, pl.dur);
      if (sec < pl.dur) pl.raf = requestAnimationFrame(tick);
      else {
        pl.done = true;
        this.updateBox(sec);
      }
    };
    this.play.raf = requestAnimationFrame(tick);
  }

  private setProgress(sec: number, dur: number) {
    if (this.map.getLayer(L_PLAY_LINE)) {
      const f = (h: number) => ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'h'], h], ['<=', ['get', 'tt'], sec]] as never;
      this.map.setFilter(L_PLAY_LINE, f(0));
      this.map.setFilter(L_PLAY_GLOW, f(0));
      this.map.setFilter(L_PLAY_GAP, f(1));
      // La punta: lo que se iluminó en el último 12 % del rayo.
      this.map.setFilter(L_PLAY_HEAD, ['all', ['==', ['geometry-type'], 'Point'], ['<=', ['get', 'tt'], sec], ['>', ['get', 'tt'], sec - Math.max(0.08, dur * 0.12)]] as never);
    }
    this.updateBox(sec);
  }

  private stopPlay(restore = true) {
    if (this.play) cancelAnimationFrame(this.play.raf);
    this.play = null;
    for (const id of PLAY_LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', 'none');
    if (restore) {
      if (this.map.getLayer(L_LINE)) this.map.setPaintProperty(L_LINE, 'line-opacity', OP_LINE), this.map.setPaintProperty(L_GAP, 'line-opacity', OP_LINE);
      if (this.map.getLayer(L_HALO)) this.map.setPaintProperty(L_HALO, 'line-opacity', OP_HALO);
      this.box?.remove();
      this.box = null;
      releasePanel(this.closeMe);
    }
  }

  /** Cartel de la repetición: largo, segundo por segundo, repetir y velocidad. */
  private showBox() {
    if (!this.box) {
      claimPanel(this.closeMe);
      this.box = document.createElement('div');
      this.box.className = 'lf-play';
      this.box.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement).closest<HTMLElement>('[data-lp]')?.dataset.lp;
        if (!a) return;
        e.stopPropagation();
        if (a === 'x') return this.stopPlay();
        if (a === 'again' && this.play) return this.replay(this.play.f);
        const sp = SPEEDS.find((x) => x.k === a);
        if (sp) {
          this.speed = sp.f;
          if (this.play) this.replay(this.play.f);
        }
      });
      this.map.getContainer().append(this.box);
    }
    this.updateBox(0);
  }

  private updateBox(sec: number) {
    const pl = this.play;
    if (!this.box || !pl) return;
    const f = pl.f;
    const mega = f.km >= (this.data?.megaKm ?? 100);
    const pct = Math.round((sec / pl.dur) * 100);
    this.box.innerHTML = `<div class="lf-h"><b>${mega ? 'Megarrayo' : 'Rayo largo'} · ${kmTxt(f)}</b><button type="button" data-lp="x" aria-label="Cerrar">✕</button></div><div class="lf-s">${n1(sec)} de ${n1(pl.dur)} s · empezó a las ${hhmm(Date.parse(f.t))}${f.parts > 1 ? ` · ${f.parts} tramos del satélite unidos` : ''}</div><div class="lf-s">${medida(f)}</div><div class="lf-bar"><i style="width:${pct}%"></i></div><div class="lf-b"><button type="button" data-lp="again">${pl.done ? '↻ Repetir' : '▶ Desde el inicio'}</button>${SPEEDS.map(
      (x) => `<button type="button" data-lp="${x.k}" aria-pressed="${x.f === pl.speed}">${x.label}</button>`,
    ).join('')}</div>`;
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson() as never, attribution: 'Megarrayos: NOAA GOES-19 (GLM)' });
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    const line = ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'h'], 0]] as never, gap = ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'h'], 1]] as never;
    const mega = ['==', ['get', 'mega'], 1] as never, rama = ['==', ['get', 'c'], 0] as never;
    const w = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 4, ['case', rama, a * 0.4, mega, a, a * 0.5], 9, ['case', rama, b * 0.4, mega, b, b * 0.5]] as never;
    this.map.addLayer(
      { id: L_HALO, type: 'line', source: SRC, filter: line, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#020617' : '#1e1b4b', 'line-width': w(4.4, 6.6), 'line-opacity': OP_HALO } },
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
          'line-width': w(2, 3.2),
          'line-opacity': OP_LINE,
        },
      },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_GAP,
        type: 'line',
        source: SRC,
        filter: gap,
        layout: { visibility: 'none' },
        paint: { 'line-color': '#e0f2fe', 'line-width': w(1.4, 2), 'line-dasharray': [1.5, 2], 'line-opacity': OP_LINE },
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
    // Repetición de un rayo: encima de todo, con brillo y una punta que avanza.
    if (!this.map.getSource(PLAY_SRC)) this.map.addSource(PLAY_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    for (const id of PLAY_LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    const hide = ['==', ['get', 'tt'], -1] as never;
    this.map.addLayer({ id: L_PLAY_GLOW, type: 'line', source: PLAY_SRC, filter: hide, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#93c5fd', 'line-width': 9, 'line-blur': 6, 'line-opacity': SOLO_CANAL(0.7) } });
    this.map.addLayer({
      id: L_PLAY_LINE,
      type: 'line',
      source: PLAY_SRC,
      filter: hide,
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['interpolate', ['linear'], ['get', 'p'], 0, LARGO_COLORS[0], 0.5, LARGO_COLORS[1], 1, LARGO_COLORS[2]] as never, 'line-width': ['case', rama, 1.1, 3.4] as never, 'line-opacity': ['case', rama, 0.6, 1] as never },
    });
    this.map.addLayer({ id: L_PLAY_GAP, type: 'line', source: PLAY_SRC, filter: hide, layout: { visibility: 'none' }, paint: { 'line-color': '#e0f2fe', 'line-width': 2.2, 'line-dasharray': [1.5, 2] } });
    this.map.addLayer({ id: L_PLAY_HEAD, type: 'circle', source: PLAY_SRC, filter: hide, layout: { visibility: 'none' }, paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-blur': 0.4, 'circle-stroke-color': '#60a5fa', 'circle-stroke-width': 2 } });
    this.sync();
  }

  /** Prender o apagar; `t`: hora del cuadro que se mira (null = en vivo). Se muestran los rayos de la media hora hasta ahí. */
  show(on: boolean, t: number | null) {
    const was = this.visible;
    if (!on && this.play) this.stopPlay();
    this.visible = on;
    this.time = t;
    if (on && (!was || Date.now() - this.last > REFRESH_MS || (t !== null && this.pedidos !== historia.min))) void this.load();
    this.sync();
  }

  /** Mientras se anima no se ven todos juntos: cada uno aparece a su hora y se va dibujando (`cuadro`, o el video). */
  setAnimando(on: boolean) {
    this.animando = on;
    this.pintor = null;
    if (!on) this.lienzo?.remove(), (this.lienzo = null);
    this.sync();
  }

  /** El que los dibuja en el video. */
  paraVideo(): PintorMegas | null {
    return this.visible && this.data ? new PintorMegas(this.data.flashes, this.data.megaKm) : null;
  }

  /** Un cuadro de la animación en el mapa, a la hora `t`. */
  cuadro(t: number) {
    if (!this.visible || !this.animando || !this.data) return void (this.lienzo && (this.lienzo.remove(), (this.lienzo = null)));
    if (this.pintor?.de !== this.data) this.pintor = { p: new PintorMegas(this.data.flashes, this.data.megaKm), de: this.data };
    const s = performance.now() / 1000, hay = this.pintor.p.avanzar(t, s), c = this.map.getContainer(), k = Math.min(liviano() ? 1 : 2, devicePixelRatio || 1);
    if (!hay && !this.lienzo) return;
    if (!this.lienzo) {
      this.lienzo = document.createElement('canvas');
      this.lienzo.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
      this.map.getCanvasContainer().append(this.lienzo);
    }
    const l = this.lienzo, w = Math.round(c.clientWidth * k), h = Math.round(c.clientHeight * k);
    if (l.width !== w || l.height !== h) (l.width = w), (l.height = h);
    const g = l.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    if (hay) this.pintor.p.pintar(g, this.map, s, { x: 0, y: 0, w, h }, k);
  }

  /** Trae los de todo lo que abarca la barra de tiempo, antes de animar. */
  async precargar() {
    if (this.visible && this.pedidos !== historia.min) await this.load(true);
  }

  /** ¿A esa hora todavía no se guardaban? */
  falta(t: number): boolean {
    const d = this.data?.coveredFrom;
    return !d || t < Date.parse(d);
  }

  /** Los rayos largos que corresponden a la hora que se mira. */
  shown(): LongFlashMark[] {
    if (!this.visible || !this.data) return [];
    const end = this.time ?? Infinity;
    const desde = this.time === null ? Date.parse(this.data.latest ?? '') - 30 * 60_000 : this.time - 30 * 60_000;
    return this.data.flashes.filter((f) => Date.parse(f.t) <= end && Date.parse(f.t) > desde);
  }

  private load(todo = false): Promise<void> {
    const min = todo || this.time !== null || this.pedidos > 30 ? historia.min : 30;
    if (this.loading && this.pedidos === min) return this.loading;
    this.pedidos = min;
    const p: Promise<void> = (this.loading ?? Promise.resolve()).then(() => this.bajar(min)).finally(() => { if (this.loading === p) this.loading = null; });
    return (this.loading = p);
  }
  private async bajar(min: number) {
    this.last = Date.now();
    try {
      const r = await fetch(`/api/rayos/largos${min > 30 ? `?min=${min}` : ''}`);
      this.data = (await r.json()) as LongFlashesResponse;
      this.error = null;
    } catch (e) {
      this.error = (e as Error).message;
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
      const canal = canalDe(f);
      for (const [i, j] of f.edges ?? []) {
        const a = pts[i], b = pts[j];
        out.push({ type: 'Feature', properties: { mega, c: canal.has(i * 1000 + j) ? 1 : 0, h: hueco(a, b), p: Math.max(a[2], b[2]) / dur }, geometry: { type: 'LineString', coordinates: [[a[0], a[1]], [b[0], b[1]]] } });
      }
      if (!mega) continue;
      for (const e of [f.a, f.b]) out.push({ type: 'Feature', properties: { k: 'end' }, geometry: { type: 'Point', coordinates: e } });
      out.push({ type: 'Feature', properties: { k: 'txt', label: kmTxt(f) }, geometry: { type: 'Point', coordinates: [f.lon, f.lat] } });
    }
    return { type: 'FeatureCollection' as const, features: out };
  }

  private sync() {
    if (!this.map.getSource(SRC)) return;
    if (!this.animando) ponerDatos(this.map, SRC, this.geojson());
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', this.visible && !this.animando ? 'visible' : 'none');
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

const n1 = (x: number) => numero(x, 1, 1);
const hueco = (a: number[], b: number[]) => (kmEntre(a, b) > HUECO_KM ? 1 : 0);
/** Qué tan segura es la medida, en palabras. */
export const medida = (f: LongFlashMark) =>
  f.junto
    ? `<b>Medida con dudas.</b> Cayó pegado a otro rayo a la vez y se midió aparte: si fueran uno solo, serían ${f.junto} km.`
    : f.salto
      ? `<b>Medida con dudas.</b> En un tramo la luz saltó ${f.salto} km: pueden ser dos rayos.`
      : '<b>Medida firme.</b> Avanzó sin saltos grandes desde donde empezó.';

function bbox(f: LongFlashMark): [number, number, number, number] {
  const ps = f.pts?.length ? f.pts : [[f.a[0], f.a[1], 0], [f.b[0], f.b[1], 0]];
  let w = 180, s = 90, e = -180, n = -90;
  for (const [x, y] of ps) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    s = Math.min(s, y);
    n = Math.max(n, y);
  }
  return [w, s, e, n];
}

/** Texto de un rayo largo para la lectura del punto. */
export function longFlashText(f: LongFlashMark, latest: string | null, megaKm = 100): { k: string; v: string; sub: string } {
  const ago = latest ? Math.max(0, Math.round((Date.parse(latest) - Date.parse(f.t)) / 60_000)) : null;
  return {
    k: f.km >= megaKm ? 'Megarrayo' : 'Rayo largo',
    v: kmTxt(f),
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
    .map((f, i) => `<li><button type="button" class="lf-li" data-lf="${i}"><b>${kmTxt(f)}</b> · ${n1(f.s)} s · ${hhmm(Date.parse(f.t))} <span>▶ ver</span></button></li>`)
    .join('');
  const best = d?.best
    ? `<div class="rl-words rl-static">Más largo de hoy: <b>${kmTxt(d.best)}</b> · ${n1(d.best.s)} s · ${hhmm(Date.parse(d.best.t))}${
        Date.parse(d.best.since) > Date.parse(d.best.t.slice(0, 10) + 'T03:00:00Z') + 60_000 ? ` <span class="muted">(desde las ${hhmm(Date.parse(d.best.since))}, cuando arrancó el servidor)</span>` : ''
      }</div>`
    : '';
  const state = !d ? (l.error ? `Sin datos: ${l.error}.` : 'Buscando…') : fl.length ? `${nMega ? `${nMega} megarrayo${nMega > 1 ? 's' : ''}` : 'Ningún megarrayo'} en la última media hora${fl.length > nMega ? `; los más finos son de 50 a ${mega} km` : ''}.` : 'Ningún rayo de 50 km o más en la última media hora.';
  return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">Megarrayos <span class="muted">(rayos de ${mega} km o más · GLM)</span></span></div><div class="rl-bar" style="background:${grad}"></div><div class="rl-words"><span style="left:0;transform:none">empieza</span><span style="left:100%;transform:translateX(-100%)">termina</span></div><div class="rl-words rl-static">${state}</div>${
    top ? `<ul class="rl-list">${top}</ul>` : ''
  }${best}<div class="rl-words rl-static">Tocá un rayo (o uno de la lista) para verlo como fue. Largo: la mayor distancia entre dos puntos de luz del mismo rayo, como mide la OMM sus récords. El satélite corta los rayos largos en pedazos y acá se vuelven a unir (Peterson y otros 2020). Con «~», la medida tiene dudas: puede haber dos rayos pegados. Punteado: no se vio luz en el medio. La forma es aproximada.</div></div>`;
}
