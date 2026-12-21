/**
 * Capas del satélite GOES-19 (nubes y lluvia estimada).
 *
 * Nubes: de día el canal visible (las nubes como en una foto), de noche el infrarrojo
 * (por temperatura del tope). Una fuente raster por imagen (cada 10 min), debajo del radar. En tema claro las nubes
 * van en gris pizarra (blancas no se verían). Se muestra la imagen del momento del radar (la última que empezó antes o hasta 5 min después). Para
 * animar no se recargan teselas: las imágenes quedan cargadas y se cambia la opacidad.
 *
 * Lluvia estimada: las mismas imágenes, pintadas en mm/h con la curva calibrada con los radares (ver
 * shared/lluvia-sat.ts). Va encima de las nubes y debajo del radar, y solo donde no llega ningún radar.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { IR_ENH_STOPS, IR_STOPS, irWord, SAT_REGION, WV_STOPS, type SatFrame, type SatFramesResponse } from '../../shared/satelite.ts';
import type { SatRainInfo } from '../../shared/lluvia-sat.ts';
import { PTYPE_STOPS, type PrecipType } from '../../shared/tipo-precip.ts';
import { logPos } from './derivados.ts';
import { NUBENTO_PALETTES } from './paletas.ts';

export type SatKind = 'nubes' | 'lluvia';
export type SatStyle = 'foto' | 'color' | 'vapor';

/** El radar va debajo de esto (ver layers.ts): el satélite, debajo del radar. */
const RADAR_ABOVE = ['nb-alert-line'];
const REFRESH_MS = 120_000;

export class SatLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private frames: SatFrame[] = [];
  private shown = new Set<string>();
  private visibleId: string | null = null;
  private visible = false;
  private time: number | null = null;
  /** Desde cuándo muestra el radar (la animación): las imágenes de antes no se bajan. */
  private since: number | null = null;
  private lastFetch = 0;
  private fetching: Promise<void> | null = null;
  private values = new Map<string, number | null>();
  private types = new Map<string, PrecipType | null>();
  private kind: SatKind;
  private anchor: string;
  private src: (id: string) => string;
  /** Lluvia: estado de la calibración con los radares. */
  rain: SatRainInfo | null = null;
  /** Tema y visible con que se armó cada fuente: si cambian, se rehace. */
  private keyOf = new Map<string, string>();
  /** Las otras imágenes (para animar) se piden unos segundos después de la que se ve: primero lo importante. */
  private warm = false;
  private warmTimer: ReturnType<typeof setTimeout> | null = null;
  error: string | null = null;
  /** Nubes: «foto» (visible de día, infrarrojo de noche), «color» (temperatura del tope) o «vapor» (canal 9). */
  style: SatStyle = 'foto';

  constructor(map: MlMap, onUpdate: () => void, kind: SatKind = 'nubes') {
    this.map = map;
    this.onUpdate = onUpdate;
    this.kind = kind;
    this.anchor = kind === 'nubes' ? 'nb-sat-anchor' : 'nb-satrr-anchor';
    this.src = kind === 'nubes' ? (id) => `nb-sat-${id}` : (id) => `nb-satrr-${id}`;
    setInterval(() => {
      if (this.visible && !document.hidden) void this.load();
    }, REFRESH_MS);
  }

  /** Marca dónde va (debajo del radar). Después de un cambio de estilo las capas se pierden: se vuelven a poner. */
  attach(fallbackBeforeId: string | undefined) {
    this.shown.clear();
    this.keyOf.clear();
    this.visibleId = null;
    if (!this.map.getLayer(this.anchor)) {
      const before = RADAR_ABOVE.find((l) => this.map.getLayer(l)) ?? fallbackBeforeId;
      this.map.addLayer({ id: this.anchor, type: 'background', layout: { visibility: 'none' }, paint: { 'background-opacity': 0 } }, before);
    }
    this.sync();
  }

  /** Prender o apagar; `t`: hora del cuadro del radar (null = lo último). */
  /** Lluvia: con el radar apagado se pinta en todos lados (si no, donde hay radar quedaba vacío y parecía roto). */
  everywhere = false;

  show(on: boolean, t: number | null, since: number | null = null, style: SatStyle = this.style, everywhere = this.everywhere) {
    if (everywhere !== this.everywhere) {
      this.everywhere = everywhere;
      this.values.clear();
    }
    const toVapor = style === 'vapor' && this.style !== 'vapor';
    this.style = style;
    // El vapor de agua el servidor lo baja recién cuando alguien lo pide.
    if (on && toVapor && this.kind === 'nubes') {
      this.lastFetch = 0;
      this.fetching = null;
    }
    this.visible = on;
    this.time = t;
    this.since = since;
    if (on && Date.now() - this.lastFetch > REFRESH_MS) void this.load();
    this.sync();
  }

  /** La imagen que corresponde a la hora pedida. */
  current(): SatFrame | null {
    // Vapor de agua: solo las imágenes que ya lo tienen (la última hora).
    const fs = this.vapor() ? this.frames.filter((f) => f.wv) : this.frames;
    if (!fs.length) return null;
    if (this.time === null) return fs[fs.length - 1];
    let best = fs[0];
    for (const f of fs) if (Date.parse(f.time) <= this.time + 5 * 60_000) best = f;
    return best;
  }

  private vapor(): boolean {
    return this.kind === 'nubes' && this.style === 'vapor';
  }

  private load(): Promise<void> {
    this.fetching ??= (async () => {
      this.lastFetch = Date.now();
      try {
        // Lluvia: la calibración se pide a la vez que las imágenes (antes, una después de la otra).
        const rainP = this.kind === 'lluvia' ? fetch('/api/satelite/lluvia').then((x) => x.json() as Promise<SatRainInfo>) : null;
        const r = await fetch(`/api/satelite/cuadros${this.vapor() ? '?vapor=1' : ''}`);
        const j = (await r.json()) as SatFramesResponse;
        if (!j.frames?.length) throw new Error(j.status?.error ?? `el servidor respondió ${r.status}`);
        if (rainP) {
          this.rain = await rainP;
          // Todavía sin calibrar (el servidor recién arranca o espera radar): volver a mirar pronto.
          if (!this.rain.ok && !this.rain.calibratedAt) setTimeout(() => this.visible && void this.load(), 10_000);
        }
        this.frames = j.frames;
        this.error = null;
        // Mientras el servidor completa las 2 h, volver a mirar pronto.
        // También si la imagen más nueva todavía no tiene la foto visible y es de día (llega en unos segundos).
        const last = j.frames[j.frames.length - 1];
        if (j.frames.length < 12 || (!last.vis && j.frames.some((f) => f.vis)) || (this.vapor() && !last.wv)) setTimeout(() => this.visible && void this.load(), 20_000);
      } catch (e) {
        this.error = (e as Error).message;
      }
      this.sync();
      this.onUpdate();
    })().finally(() => (this.fetching = null));
    return this.fetching;
  }

  private sync() {
    if (!this.map.getLayer(this.anchor)) return;
    const src = this.src;
    // Lluvia sin calibrar (no hay lluvia sobre los radares, por ejemplo): no se pinta nada.
    const cur = this.visible && (this.kind === 'nubes' || this.rain?.ok) ? this.current() : null;
    // Para animar: solo las imágenes del rato que muestra el radar (con 1 h de radar, 7 en vez de 13).
    const from = this.since === null ? -Infinity : this.since - 10 * 60_000;
    const want = !cur ? [] : this.warm ? this.frames.filter((f) => f === cur || (Date.parse(f.time) >= from && (!this.vapor() || f.wv))) : [cur];
    if (cur && !this.warm && !this.warmTimer)
      this.warmTimer = setTimeout(() => {
        this.warm = true;
        this.sync();
      }, 4000);
    const tema = document.documentElement.dataset.theme === 'claro' ? 'claro' : 'oscuro';
    // Lluvia: versión de la calibración y corrida del GFS (el tipo, lluvia o nieve, sale de ahí).
    const color = this.kind === 'nubes' && this.style === 'color';
    const vapor = this.vapor();
    const path = color ? 'topes' : vapor ? 'vapor' : this.kind;
    const keyFor = (f: SatFrame) =>
      this.kind === 'lluvia' ? `v=${this.rain?.v ?? 0}&g=${this.rain?.gfs?.valid ? Date.parse(this.rain.gfs.valid) / 3600_000 : 0}${this.everywhere ? '&todo=1' : ''}` : color ? 'c=2' : vapor ? 'w=1' : `tema=${tema}${f.vis ? '&v=1' : ''}`;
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
      const rr = this.kind === 'lluvia';
      this.map.addSource(src(f.id), {
        type: 'raster',
        // Nubes: `v=1` cuando ya hay visible. Lluvia: versión de la calibración. Así no sale una tesela vieja del caché.
        tiles: [`/api/satelite/teselas/${path}/${f.id}/{z}/{x}/{y}.png?${keyFor(f)}`],
        tileSize: 256,
        // Más zoom no agrega detalle: nubes hasta 7 (~1 km por píxel), lluvia hasta 6 (~2 km, como el infrarrojo).
        // Más cerca se amplían las mismas teselas: muchos menos pedidos.
        maxzoom: rr ? 6 : 7,
        bounds: [SAT_REGION.w, SAT_REGION.s, SAT_REGION.e, SAT_REGION.n],
        attribution: rr ? 'Lluvia estimada: NOAA GOES-19 calibrado con radares SINARAME' : vapor ? 'Vapor de agua: NOAA GOES-19' : 'Nubes: NOAA GOES-19',
      });
      this.map.addLayer({ id: src(f.id), type: 'raster', source: src(f.id), paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': rr ? 'nearest' : 'linear' } }, this.anchor);
      this.shown.add(f.id);
      this.keyOf.set(f.id, keyFor(f));
    }
    const id = cur?.id ?? null;
    if (id === this.visibleId) return;
    if (this.visibleId && this.map.getLayer(src(this.visibleId))) this.map.setPaintProperty(src(this.visibleId), 'raster-opacity', 0);
    if (id) this.map.setPaintProperty(src(id), 'raster-opacity', vapor ? 0.8 : this.kind === 'nubes' ? 0.85 : 0.9);
    this.visibleId = id;
  }

  private wv = new Map<string, number | null>();
  /** Vapor de agua (°C) del último pedido de ese punto. */
  wvAt(lng: number, lat: number): number | null {
    const f = this.current();
    return f ? (this.wv.get(`${f.id}/${lng.toFixed(3)}/${lat.toFixed(3)}`) ?? null) : null;
  }

  /** Tipo de precipitación del último pedido de ese punto (lluvia por satélite). */
  typeAt(lng: number, lat: number): PrecipType | null {
    const f = this.current();
    return f ? (this.types.get(`${f.id}/${lng.toFixed(3)}/${lat.toFixed(3)}`) ?? null) : null;
  }

  /** Nubes: temperatura del tope (°C). Lluvia: mm/h estimados (null: hay radar o no hay estimación). Undefined mientras se pide. */
  valueAt(lng: number, lat: number): number | null | undefined {
    const f = this.current();
    if (!f) return undefined;
    const key = `${f.id}/${lng.toFixed(3)}/${lat.toFixed(3)}`;
    if (this.values.has(key)) return this.values.get(key);
    this.values.set(key, undefined as unknown as null);
    void fetch(`/api/satelite/punto?id=${f.id}&lon=${lng.toFixed(3)}&lat=${lat.toFixed(3)}${this.everywhere ? '&todo=1' : ''}`)
      .then((r) => r.json())
      .then((j: { tC: number | null; wvC?: number | null; rr?: number | null; tipo?: PrecipType | null }) => {
        this.values.set(key, this.kind === 'nubes' ? j.tC : (j.rr ?? null));
        this.wv.set(key, j.wvC ?? null);
        if (this.wv.size > 200) this.wv.delete(this.wv.keys().next().value!);
        this.types.set(key, j.tipo ?? null);
        if (this.types.size > 200) this.types.delete(this.types.keys().next().value!);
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
export function satLegendHtml(when: string, vis = false, style: SatStyle = 'foto'): string {
  if (style === 'color' || style === 'vapor') {
    const wv = style === 'vapor';
    // Escala continua de +10 °C (vapor: −5 °C) a −90 °C (vapor: −80 °C).
    const hi = wv ? -5 : 10, lo = wv ? -80 : -90;
    const pos = (c: number) => ((hi - c) / (hi - lo)) * 100;
    const stops: [number, string][] = wv ? WV_STOPS : [[10, 'rgba(141,148,156,.15)'], [0, 'rgba(163,170,178,.35)'], [-15, 'rgba(192,198,204,.55)'], [-29, 'rgba(221,225,229,.75)'], ...IR_ENH_STOPS];
    const grad = stops.map(([c, col]) => `${col} ${Math.max(0, pos(c)).toFixed(1)}%`).join(',');
    const ticks = wv ? [-20, -40, -60] : [0, -30, -50, -70, -90];
    const title = wv ? 'Vapor de agua · °C' : 'Temperatura del tope · °C';
    const src = wv ? 'GOES-19 canal 9' : 'GOES-19 infrarrojo';
    const words = wv
      ? `<div class="rl-words"><span style="left:${pos(-12)}%">seco</span><span style="left:${pos(-70)}%;transform:translateX(-100%)">húmedo / nubes</span></div><div class="rl-words rl-static">Humedad en los niveles medios de la atmósfera, aunque no haya nubes. Lo oscuro es aire seco; sirve para ver frentes, ondas y la corriente en chorro.</div>`
      : `<div class="rl-words rl-static">Cuanto más frío, más alto el tope de la nube.</div>`;
    return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">${title} <span class="muted">(${src}${when ? ` · ${when}` : ''})</span></span></div><div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div><div class="rl-ticks">${ticks
      .map((c) => `<span style="left:${pos(c).toFixed(1)}%">${c}</span>`)
      .join('')}</div>${words}</div>`;
  }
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

/** Leyenda de la lluvia estimada por satélite: escala en mm/h (misma paleta que «Lluvia» del radar) y estado. */
export function satRainLegendHtml(info: SatRainInfo | null, when: string, everywhere = false): string {
  const head = `<div class="rl-title"><span class="rl-t">Lluvia por satélite · mm/h <span class="muted">(estimada${when ? ` · ${when}` : ''})</span></span></div>`;
  if (!info) return `<div class="rl-sat">${head}<div class="rl-words rl-static">Calibrando con los radares…</div></div>`;
  if (!info.ok) return `<div class="rl-sat">${head}<div class="rl-words rl-static">Sin estimación: ${info.reason ?? 'sin datos'}.</div></div>`;
  const lo = info.minMm, hi = 150;
  const stops = NUBENTO_PALETTES.find((p) => p.id === 'nb-lluvia')!.stops.filter((s) => s.v <= hi);
  const pos = (v: number) => Math.max(0, logPos(Math.max(v, lo), lo, hi)) * 100;
  // Por escalones, como se pinta.
  const grad = stops
    .map((s, i) => {
      const a = pos(s.v), b = i + 1 < stops.length ? pos(stops[i + 1].v) : 100;
      const c = `rgb(${s.c[0]},${s.c[1]},${s.c[2]})`;
      return `${c} ${a.toFixed(1)}%,${c} ${b.toFixed(1)}%`;
    })
    .join(',');
  const ticks = [1, 5, 20, 50, 100];
  return `<div class="rl-sat">${head}<div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div><div class="rl-ticks">${ticks
    .map((v) => `<span style="left:${pos(v).toFixed(1)}%">${v}</span>`)
    .join('')}</div><div class="rl-types">${(
    [
      ['nieve', 'Nieve'],
      ['aguanieve', 'Aguanieve'],
      ['hielo', 'Hielo / engelante'],
    ] as [Exclude<PrecipType, 'lluvia'>, string][]
  )
    .map(([t, l]) => `<span><i style="background:linear-gradient(90deg,${PTYPE_STOPS[t].map(([, c]) => c).join(',')})"></i>${l}</span>`)
    .join('')}</div><div class="rl-words rl-static">${everywhere ? 'Radar apagado: se pinta en todos lados. Con el radar prendido, solo donde el radar no llega.' : 'Solo donde no llega el radar (ahí manda el radar). Si apagás el radar, se pinta en todos lados.'} Nieve, aguanieve y hielo según la temperatura del modelo GFS; en mm/h de agua. Sin rayos cerca se limita a 8 mm/h: una nube fría sin rayos suele ser el yunque, que casi no llueve (criterio de Nubento). Calibrada con ${info.radars.length} radares (${info.calibratedAt ? new Date(info.calibratedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—'}).</div></div>`;
}

export { irWord };
