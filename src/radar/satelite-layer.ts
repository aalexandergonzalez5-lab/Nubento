/**
 * Capa de nubes del satélite GOES-19: de día el canal visible (las nubes como en una foto), de noche el infrarrojo
 * (por temperatura del tope). Una fuente raster por imagen (cada 10 min), debajo del radar. En tema claro las nubes
 * van en gris pizarra (blancas no se verían). Se muestra la imagen del momento del radar (la última que empezó antes o hasta 5 min después). Para
 * animar no se recargan teselas: las imágenes quedan cargadas y se cambia la opacidad.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { IR_STOPS, irWord, type SatFrame, type SatFramesResponse } from '../../shared/satelite.ts';

const ANCHOR = 'nb-sat-anchor';
/** El radar va debajo de esto (ver layers.ts): el satélite, debajo del radar. */
const RADAR_ABOVE = ['nb-alert-line'];
const OPACITY = 0.85;
const REFRESH_MS = 120_000;
const src = (id: string) => `nb-sat-${id}`;

export class SatLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private frames: SatFrame[] = [];
  private shown = new Set<string>();
  private visibleId: string | null = null;
  private visible = false;
  private time: number | null = null;
  private lastFetch = 0;
  private fetching: Promise<void> | null = null;
  private values = new Map<string, number | null>();
  /** Tema y visible con que se armó cada fuente: si cambian, se rehace. */
  private keyOf = new Map<string, string>();
  /** Las otras imágenes (para animar) se piden unos segundos después de la que se ve: primero lo importante. */
  private warm = false;
  private warmTimer: ReturnType<typeof setTimeout> | null = null;
  error: string | null = null;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if (this.visible && !document.hidden) void this.load();
    }, REFRESH_MS);
  }

  /** Marca dónde va (debajo del radar). Después de un cambio de estilo las capas se pierden: se vuelven a poner. */
  attach(fallbackBeforeId: string | undefined) {
    this.shown.clear();
    this.keyOf.clear();
    this.visibleId = null;
    if (!this.map.getLayer(ANCHOR)) {
      const before = RADAR_ABOVE.find((l) => this.map.getLayer(l)) ?? fallbackBeforeId;
      this.map.addLayer({ id: ANCHOR, type: 'background', layout: { visibility: 'none' }, paint: { 'background-opacity': 0 } }, before);
    }
    this.sync();
  }

  /** Prender o apagar; `t`: hora del cuadro del radar (null = lo último). */
  show(on: boolean, t: number | null) {
    this.visible = on;
    this.time = t;
    if (on && Date.now() - this.lastFetch > REFRESH_MS) void this.load();
    this.sync();
  }

  /** La imagen que corresponde a la hora pedida. */
  current(): SatFrame | null {
    if (!this.frames.length) return null;
    if (this.time === null) return this.frames[this.frames.length - 1];
    let best = this.frames[0];
    for (const f of this.frames) if (Date.parse(f.time) <= this.time + 5 * 60_000) best = f;
    return best;
  }

  private load(): Promise<void> {
    this.fetching ??= (async () => {
      this.lastFetch = Date.now();
      try {
        const r = await fetch('/api/satelite/cuadros');
        const j = (await r.json()) as SatFramesResponse;
        if (!j.frames?.length) throw new Error(j.status?.error ?? `el servidor respondió ${r.status}`);
        this.frames = j.frames;
        this.error = null;
        // Mientras el servidor completa las 2 h, volver a mirar pronto.
        if (j.frames.length < 12) setTimeout(() => this.visible && void this.load(), 20_000);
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
    const cur = this.visible ? this.current() : null;
    const want = !this.visible ? [] : this.warm ? this.frames : cur ? [cur] : [];
    if (cur && !this.warm && !this.warmTimer)
      this.warmTimer = setTimeout(() => {
        this.warm = true;
        this.sync();
      }, 4000);
    const tema = document.documentElement.dataset.theme === 'claro' ? 'claro' : 'oscuro';
    const keyFor = (f: SatFrame) => `${tema}${f.vis ? '&v=1' : ''}`;
    const ids = new Map(want.map((f) => [f.id, keyFor(f)]));
    for (const id of [...this.shown]) {
      if (ids.get(id) === this.keyOf.get(id)) continue;
      if (this.map.getLayer(src(id))) this.map.removeLayer(src(id));
      if (this.map.getSource(src(id))) this.map.removeSource(src(id));
      this.shown.delete(id);
      this.keyOf.delete(id);
      if (this.visibleId === id) this.visibleId = null;
    }
    for (const f of want) {
      if (this.shown.has(f.id)) continue;
      this.map.addSource(src(f.id), {
        type: 'raster',
        // `v=1` cuando ya hay visible: la tesela cambia y no tiene que salir la vieja del caché.
        tiles: [`/api/satelite/teselas/nubes/${f.id}/{z}/{x}/{y}.png?tema=${keyFor(f)}`],
        tileSize: 256,
        // El visible es de ~1,2 km: más zoom no agrega detalle.
        maxzoom: 8,
        bounds: [-76, -56, -52, -20],
        attribution: 'Nubes: NOAA GOES-19',
      });
      this.map.addLayer({ id: src(f.id), type: 'raster', source: src(f.id), paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, ANCHOR);
      this.shown.add(f.id);
      this.keyOf.set(f.id, keyFor(f));
    }
    const id = cur?.id ?? null;
    if (id === this.visibleId) return;
    if (this.visibleId && this.map.getLayer(src(this.visibleId))) this.map.setPaintProperty(src(this.visibleId), 'raster-opacity', 0);
    if (id) this.map.setPaintProperty(src(id), 'raster-opacity', OPACITY);
    this.visibleId = id;
  }

  /** Temperatura del tope en un punto (°C) de la imagen a la vista: undefined mientras se pide. */
  valueAt(lng: number, lat: number): number | null | undefined {
    const f = this.current();
    if (!f) return undefined;
    const key = `${f.id}/${lng.toFixed(3)}/${lat.toFixed(3)}`;
    if (this.values.has(key)) return this.values.get(key);
    this.values.set(key, undefined as unknown as null);
    void fetch(`/api/satelite/punto?id=${f.id}&lon=${lng.toFixed(3)}&lat=${lat.toFixed(3)}`)
      .then((r) => r.json())
      .then((j: { tC: number | null }) => {
        this.values.set(key, j.tC);
        if (this.values.size > 200) this.values.delete(this.values.keys().next().value!);
        this.onUpdate();
      })
      .catch(() => this.values.delete(key));
    return undefined;
  }
}

/**
 * Leyenda: de día (foto visible) solo el título; de noche la escala del infrarrojo, degradado de +10 a −75 °C sobre
 * fondo oscuro para que se vean los grises.
 */
export function satLegendHtml(when: string, vis = false): string {
  if (vis) return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">Nubes · foto del satélite <span class="muted">(GOES-19${when ? ` · ${when}` : ''})</span></span></div><div class="rl-words rl-static">De día se ven como en una foto; de noche, por la temperatura del tope.</div></div>`;
  const lo = -75, hi = 10;
  const pos = (c: number) => ((hi - c) / (hi - lo)) * 100;
  const grad = IR_STOPS.map(([c, col, a]) => {
    const r = parseInt(col.slice(1, 3), 16), g = parseInt(col.slice(3, 5), 16), b = parseInt(col.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${Math.max(a, 0.08)}) ${pos(c).toFixed(1)}%`;
  }).join(',');
  const ticks = [0, -20, -40, -60];
  return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">Nubes · °C del tope <span class="muted">(GOES-19${when ? ` · ${when}` : ''})</span></span></div><div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div><div class="rl-ticks">${ticks
    .map((c) => `<span style="left:${pos(c).toFixed(1)}%">${c}</span>`)
    .join('')}</div><div class="rl-words"><span style="left:${pos(-5)}%">bajas</span><span style="left:${pos(-55)}%;transform:translateX(-100%)">altas, de tormenta</span></div></div>`;
}

export { irWord };
