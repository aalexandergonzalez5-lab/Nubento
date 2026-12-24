/**
 * Tormentas por satélite (server/providers/goes/tormentas.ts): un punto por tormenta, coloreado por cuántas señales de
 * tormenta severa tiene (tope que sobresale, U/V fría, salto de rayos), con una flecha de hacia dónde va. Tocar una
 * (o una de la lista de la leyenda) abre su ficha y marca el contorno de su nube fría.
 */
import { granizoTxt } from '../../shared/tipo-precip.ts';
import { numero } from '../../shared/formato.ts';
import { claimPanel, releasePanel } from './panel.ts';
import type { Map as MlMap } from 'maplibre-gl';
import { ponerDatos } from '../map/datos.ts';
import { cuadroDe } from '../../shared/historia.ts';
import type { SatFrame } from '../../shared/satelite.ts';
import { historia, pedirCuadros } from './cuadros-sat.ts';
import { porNucleo, type SatSignal, type SatStorm, type SatStormsResponse } from '../../shared/tormentas-sat.ts';
import { correr, hhmm } from './logic.ts';
import { CLASE_TEXT, claseDe, LLUVIA_MMH, SISTEMA_TEXT, colorPeligro, comoEs, etiqueta, PEL_COLORS, TAMANO, type PeligroId, RAFAGA_PROB } from '../../shared/peligros.ts';
import { SEGURO, TIPO } from '../../shared/tipo-tormenta.ts';
import { CHANCE_TEXT, type Chance } from '../../shared/modelos.ts';
import { section, tile, type Tile } from './lectura.ts';
import { ICO, trazo } from '../ui/salida.ts';

const SRC = 'nb-tsat';
const L_FILL = 'nb-tsat-fill';
const L_EDGE = 'nb-tsat-edge';
const L_ARROW = 'nb-tsat-arrow';
const L_DOT = 'nb-tsat-dot';
const L_TXT = 'nb-tsat-txt';
const L_CONE = 'nb-tsat-cone';
const L_TICK = 'nb-tsat-tick';
const L_TICKTXT = 'nb-tsat-ticktxt';
const LAYERS = [L_CONE, L_FILL, L_EDGE, L_ARROW, L_TICK, L_DOT, L_TICKTXT, L_TXT];
/** Seguimiento: hasta dónde se proyecta (min), cada cuánto una marca, y cuánto se abre el cono (°, cada lado). */
const TRACK_MIN = 60;
const TICK_MIN = 15;
const CONE_DEG = 15;
const REFRESH_MS = 60_000;
/** Minutos que se proyecta la flecha (si sigue igual). */
export const ARROW_MIN = 30;

/** Color por cantidad de señales: 0 tormenta, 1, 2, 3. */
export const SIG_COLORS = ['#facc15', '#fb923c', '#ef4444', '#d946ef'] as const;
export const SIGNAL_TEXT: Record<SatSignal, string> = {
  ot: 'Tope que sobresale',
  uv: 'U/V fría',
  salto: 'Salto de rayos',
};

const RUMBOS = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
const rumbo = (deg: number) => RUMBOS[Math.round(deg / 45) % 8];
const n1 = (x: number) => numero(x, 1);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class SatStormsLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private frames: SatFrame[] = [];
  private byFrame = new Map<string, SatStormsResponse>();
  private visible = false;
  /** Con «Severo»: el círculo y el texto dicen esto en vez de las señales. */
  private peligro: PeligroId | null = null;
  /** El seguimiento (trayectorias-layer.ts) usa estas tormentas aunque la capa esté apagada. */
  private tracking = false;
  /** Siguiendo una sola tormenta: las demás no se muestran ni se tocan. */
  private solo: ((s: SatStorm, t: number) => boolean) | null = null;
  private filtradas = new WeakMap<SatStormsResponse, SatStormsResponse>();
  /** Se tocó «Seguir esta tormenta». */
  on3d: ((s: SatStorm) => void) | null = null;
  onSeguir: ((s: SatStorm, frame: string) => void) | null = null;
  /** Ids de las tormentas que dibuja el seguimiento. */
  private tracked = new Set<number>();
  private time: number | null = null;
  private lastFrames = 0;
  private hv = historia.v;
  private pending = new Set<string>();
  /** Tormenta elegida (id de seguimiento: se mantiene al pasar de imagen). */
  private sel: number | null = null;
  /** Cómo era cuando se la eligió: los núcleos se reconocen por el lugar. */
  private selS: SatStorm | null = null;
  private box: HTMLDivElement | null = null;
  error: string | null = null;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if (this.usada && !document.hidden) void this.load(true);
    }, REFRESH_MS);
    document.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tsat]');
      if (!el) return;
      const s = this.lista().find((x) => x.id === Number(el.dataset.tsat));
      if (!s) return;
      this.map.easeTo({ center: [s.lon, s.lat], zoom: Math.max(this.map.getZoom(), 6.5), duration: 600 });
      this.select(s.id);
    });
  }

  attach(beforeId: string | undefined) {
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson() as never, attribution: 'Tormentas: NOAA GOES-19 (ABI, GLM) y GFS' });
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    const k = (v: string) => ['==', ['get', 'k'], v] as never;
    const col = ['get', 'c'] as never;
    this.map.addLayer({ id: L_CONE, type: 'fill', source: SRC, filter: k('cone'), layout: { visibility: 'none' }, paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.16, 'fill-outline-color': '#ffffff' } }, beforeId);
    this.map.addLayer({ id: L_FILL, type: 'fill', source: SRC, filter: k('hull'), layout: { visibility: 'none' }, paint: { 'fill-color': col, 'fill-opacity': 0.12 } }, beforeId);
    this.map.addLayer({ id: L_EDGE, type: 'line', source: SRC, filter: k('hull'), layout: { visibility: 'none' }, paint: { 'line-color': col, 'line-width': 2, 'line-dasharray': [2, 1] } }, beforeId);
    this.map.addLayer(
      { id: L_ARROW, type: 'line', source: SRC, filter: k('arrow'), layout: { visibility: 'none', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-opacity': 0.95, 'line-dasharray': [2, 1.2] } },
      beforeId,
    );
    this.map.addLayer(
      { id: L_TICK, type: 'circle', source: SRC, filter: k('tick'), layout: { visibility: 'none' }, paint: { 'circle-radius': 3, 'circle-color': '#ffffff', 'circle-stroke-color': col, 'circle-stroke-width': 1.5 } },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_DOT,
        type: 'circle',
        source: SRC,
        filter: k('dot'),
        layout: { visibility: 'none', 'circle-sort-key': ['get', 'ns'] as never },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['+', 3.5, ['get', 'ns']], 8, ['+', 7, ['*', 1.5, ['get', 'ns']]]] as never,
          'circle-color': col,
          'circle-stroke-color': ['case', ['==', ['get', 'sel'], 1], '#ffffff', '#0f172a'] as never,
          'circle-stroke-width': ['case', ['==', ['get', 'sel'], 1], 3, 1.2] as never,
        },
      },
      beforeId,
    );
    this.map.addLayer({
      id: L_TICKTXT,
      type: 'symbol',
      source: SRC,
      filter: k('tick'),
      minzoom: 6,
      layout: { visibility: 'none', 'text-field': ['get', 'label'] as never, 'text-font': ['Noto Sans Bold'], 'text-size': 10, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-allow-overlap': false },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#0f172a', 'text-halo-width': 1.4 },
    });
    this.map.addLayer({
      id: L_TXT,
      type: 'symbol',
      source: SRC,
      filter: k('dot'),
      minzoom: 5,
      layout: {
        visibility: 'none',
        'text-field': ['get', 'label'] as never,
        'text-font': ['Noto Sans Bold'],
        'text-size': 11,
        // Arriba del círculo, como en el seguimiento: abajo tapaba la tormenta.
        'text-offset': [0, -1.1],
        'text-anchor': 'bottom',
        'text-allow-overlap': false,
        'symbol-sort-key': ['-', 0, ['get', 'ns']] as never,
      },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#0f172a', 'text-halo-width': 1.5 },
    });
    this.sync();
  }

  /** Se pueden tocar los núcleos aunque no estén dibujados (toda la ficha sale con un toque, sin prender nada). */
  private tocable = false;
  private get usada() {
    return this.visible || this.tracking || this.tocable;
  }
  show(on: boolean, t: number | null, tocable = on) {
    this.tocable = tocable;
    this.visible = on;
    this.time = t;
    if (this.usada) void this.load(false);
    else this.closeBox();
    this.sync();
  }

  /** Prende o apaga el seguimiento: con él, el camino de cada tormenta lo dibuja la capa de seguimiento, no esta. */
  setTracking(on: boolean) {
    if (on === this.tracking) return;
    this.tracking = on;
    if (!on) this.tracked.clear();
    if (on) void this.load(false);
    this.sync();
  }

  setPeligro(q: PeligroId | null) {
    this.peligro = q;
  }

  setTracked(ids: number[]) {
    const igual = ids.length === this.tracked.size && ids.every((i) => this.tracked.has(i));
    this.tracked = new Set(ids);
    if (!igual) this.sync();
  }

  /** Tormentas de la imagen que se ve y de las dos anteriores (para el recorrido observado), o null si falta bajarlas. */
  trackData(): { time: number; storms: SatStorm[]; past: { min: number; storms: SatStorm[] }[] } | null {
    const f = this.frame();
    const r = f && this.byFrame.get(f.id);
    if (!f || !r) return null;
    const time = Date.parse(f.time), solo = this.solo;
    const past: { min: number; storms: SatStorm[] }[] = [];
    for (const p of this.previous(f)) {
      const q = this.byFrame.get(p.id);
      if (!q) break;
      past.push({ min: (time - Date.parse(p.time)) / 60_000, storms: porNucleo(q.storms) });
    }
    return { time, storms: porNucleo(r.storms).filter((s) => !solo || solo(s, time)), past };
  }

  /** Baja de una vez las tormentas de toda la animación (de a cuatro, para no ahogar al servidor). */
  async precargar(horas: number[]) {
    if (!this.visible && !this.tracking && !this.solo) return;
    if (!this.frames.length || this.hv !== historia.v) await this.load(true);
    const desde = Math.min(...horas) - 31 * 60_000, faltan = this.frames.filter((f) => Date.parse(f.time) >= desde && !this.byFrame.has(f.id) && !this.pending.has(f.id));
    await Promise.all([0, 1, 2, 3].map(async () => {
      for (let f = faltan.shift(); f; f = faltan.shift()) await this.bajar(f.id);
    }));
    // Lo que ya estaba pedido de antes también tiene que llegar.
    for (let i = 0; i < 200 && this.pending.size; i++) await new Promise((r) => setTimeout(r, 50));
    this.onUpdate();
  }

  /** ¿Ya están las tormentas de la hora que se mira? */
  listo(): boolean {
    const f = this.frame();
    return (!this.visible && !this.tracking) || !f || this.byFrame.has(f.id) || !!this.error;
  }

  private async bajar(id: string) {
    this.pending.add(id);
    try {
      const res = await fetch(`/api/satelite/tormentas?id=${id}`);
      if (res.ok) this.byFrame.set(id, (await res.json()) as SatStormsResponse);
    } catch {
      // Sin ese cuadro, el seguimiento queda con el anterior.
    } finally {
      this.pending.delete(id);
    }
  }

  /** Las dos imágenes anteriores, de la más nueva a la más vieja (hasta ~30 min antes). */
  private previous(f: SatFrame): SatFrame[] {
    const i = this.frames.findIndex((x) => x.id === f.id);
    return this.frames.slice(Math.max(0, i - 2), Math.max(0, i)).reverse().filter((p) => Date.parse(f.time) - Date.parse(p.time) <= 31 * 60_000);
  }

  /** Baja las imágenes anteriores que falten (una sola vez cada una: no cambian). */
  private async loadPast() {
    const f = this.frame();
    if (!this.tracking || !f) return;
    for (const p of this.previous(f)) {
      if (this.byFrame.has(p.id) || this.pending.has(p.id)) continue;
      await this.bajar(p.id);
      if (this.byFrame.has(p.id)) this.onUpdate();
    }
  }

  private frame(): SatFrame | null {
    return cuadroDe(this.frames, this.time);
  }

  /** Las de la imagen que se mira (con una sola en seguimiento, esa). */
  current(): SatStormsResponse | null {
    const f = this.frame(), r = this.todas(), solo = this.solo;
    if (!f || !r || !solo) return r;
    let v = this.filtradas.get(r);
    if (!v) this.filtradas.set(r, (v = { ...r, storms: porNucleo(r.storms).filter((s) => solo(s, Date.parse(f.time))) }));
    return v;
  }
  private todas(): SatStormsResponse | null {
    const f = this.frame();
    return f ? (this.byFrame.get(f.id) ?? null) : null;
  }

  /** Mostrar solo la tormenta que cumple esto (null: todas). */
  setSolo(f: ((s: SatStorm, t: number) => boolean) | null) {
    this.solo = f;
    this.filtradas = new WeakMap();
    this.sync();
  }
  /** Abre la ficha de la que se sigue. */
  abrirUnica() {
    const s = this.lista()[0];
    if (s) this.select(s.id);
  }

  private async load(force: boolean) {
    try {
      if (force || Date.now() - this.lastFrames > REFRESH_MS || this.hv !== historia.v) {
        this.lastFrames = Date.now();
        this.hv = historia.v;
        this.frames = (await pedirCuadros()).frames;
      }
      const f = this.frame();
      if (!f) return;
      const newest = f === this.frames[this.frames.length - 1];
      if ((this.byFrame.has(f.id) && !(force && newest)) || this.pending.has(f.id)) return this.sync();
      this.pending.add(f.id);
      try {
        const r = (await (await fetch(`/api/satelite/tormentas?id=${f.id}`)).json()) as SatStormsResponse;
        this.byFrame.set(f.id, r);
        while (this.byFrame.size > 90) this.byFrame.delete(this.byFrame.keys().next().value!);
        this.error = null;
      } finally {
        this.pending.delete(f.id);
      }
    } catch (e) {
      this.error = (e as Error).message;
    }
    this.sync();
    this.onUpdate();
    void this.loadPast();
  }

  /** Mientras se anima no se escriben los números: cambian en cada imagen y corren de lugar a los nombres de las ciudades. */
  setAnimando(on: boolean) {
    if (on === this.animando) return;
    this.animando = on;
    this.sync();
  }
  private animando = false;

  /** Minutos que pasaron desde la imagen, mientras se anima: el círculo acompaña a la nube a su velocidad medida. */
  setDesfase(min: number) {
    if (min === this.desfase) return;
    this.desfase = min;
    if (this.visible && this.map.getSource(SRC)) ponerDatos(this.map, SRC, this.geojson());
  }
  private desfase = 0;

  private geojson() {
    type F = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };
    const out: F[] = [];
    const r = this.visible ? this.current() : null;
    const f0 = this.visible ? this.frame() : null;
    const elegida = this.elegida();
    for (const s of porNucleo(r?.storms ?? [])) {
      const q = this.peligro;
      // `ns`: qué tan grande y qué tan arriba va el círculo. Con «Severo» lo que manda es el contorno (peligro-layer.ts).
      const ns = q ? 0 : s.signals.length;
      const c = q ? colorPeligro(s.pel, q) || PEL_COLORS[0] : SIG_COLORS[Math.min(3, ns)];
      // Si la dibuja el seguimiento, el texto ya lo pone él: uno solo por tormenta.
      const label = this.tracking && this.tracked.has(s.id) ? '' : q ? etiqueta(s.pel, q) : `${n1(s.perMin)} rayos/min${ns ? ` · ${ns} señal${ns > 1 ? 'es' : ''}` : ''}`;
      const sel = s === elegida || this.solo ? 1 : 0, n0 = out.length;
      if (s === elegida && !this.solo && s.hull.length > 2) out.push({ type: 'Feature', properties: { k: 'hull', c }, geometry: { type: 'Polygon', coordinates: [[...s.hull, s.hull[0]]] } });
      // Seguimiento: camino a 60 min con marcas cada 15 y cono de desvío posible (±15°).
      if (!this.tracking && s.motion && s.motion.kmh >= 10) {
        const cos = Math.cos((s.lat * Math.PI) / 180);
        const at = (min: number, dDeg = 0, extraKm = 0) => {
          const km = (s.motion!.kmh * min) / 60;
          const a = ((s.motion!.heading + dDeg) * Math.PI) / 180;
          const d = km + extraKm;
          return [s.lon + (d * Math.sin(a)) / (111.32 * cos), s.lat + (d * Math.cos(a)) / 111.32];
        };
        out.push({ type: 'Feature', properties: { k: 'arrow', c }, geometry: { type: 'LineString', coordinates: [[s.lon, s.lat], at(TRACK_MIN)] } });
        const left: number[][] = [], right: number[][] = [];
        for (let m = 0; m <= TRACK_MIN; m += 10) {
          left.push(at(m, -CONE_DEG));
          right.push(at(m, CONE_DEG));
        }
        out.push({ type: 'Feature', properties: { k: 'cone', c }, geometry: { type: 'Polygon', coordinates: [[[s.lon, s.lat], ...left, ...right.reverse(), [s.lon, s.lat]]] } });
        const t0 = Date.parse(f0?.time ?? '');
        for (let m = TICK_MIN; m <= TRACK_MIN; m += TICK_MIN) {
          const hh = Number.isFinite(t0) ? hhmm(t0 + m * 60_000) : `+${m} min`;
          out.push({ type: 'Feature', properties: { k: 'tick', c, label: hh }, geometry: { type: 'Point', coordinates: at(m) } });
        }
      }
      out.push({ type: 'Feature', properties: { k: 'dot', ns, c, sel, label }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } });
      if (this.desfase && s.motion) {
        const g = (s.motion.kmh * this.desfase) / 60 / 111.32, r = (s.motion.heading * Math.PI) / 180;
        for (const f of out.slice(n0)) correr(f.geometry, (g * Math.sin(r)) / Math.cos((s.lat * Math.PI) / 180), g * Math.cos(r));
      }
    }
    return { type: 'FeatureCollection' as const, features: out };
  }

  private sync() {
    if (!this.map.getSource(SRC)) return;
    ponerDatos(this.map, SRC, this.geojson());
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', this.visible && !(this.animando && (id === L_TXT || id === L_TICKTXT)) ? 'visible' : 'none');
    const f = this.usada ? this.frame() : null;
    if (f && !this.byFrame.has(f.id) && !this.pending.has(f.id)) void this.load(false);
    if (this.box && this.sel !== null) this.renderBox();
  }

  get mapRef(): MlMap {
    return this.map;
  }

  /** Las de la imagen que se mira: cada núcleo por separado. */
  lista(): SatStorm[] {
    return porNucleo(this.current()?.storms ?? []);
  }

  /** La elegida, en la imagen que se mira. */
  private elegida(): SatStorm | null {
    if (this.sel === null) return null;
    const xs = this.lista(), v = this.selS;
    const igual = xs.find((s) => s.id === this.sel);
    if (!v?.de) return igual ?? null;
    const km = (s: SatStorm) => Math.hypot((s.lon - v.lon) * 111.32 * Math.cos((v.lat * Math.PI) / 180), (s.lat - v.lat) * 111.32);
    const c = xs.filter((s) => s.de === v.de).sort((a, b) => km(a) - km(b))[0];
    return c && km(c) <= 45 ? c : null;
  }

  /** El núcleo tocado: a menos de ~28 px de su centro, o en cualquier parte de él. Lo demás de la nube lee el punto. */
  at(px?: { x: number; y: number }): SatStorm | null {
    const r = this.usada ? this.current() : null;
    if (!r) return null;
    let best: SatStorm | null = null, bd = 28;
    if (px)
      for (const s of porNucleo(r.storms)) {
        const p = this.map.project([s.lon, s.lat]);
        const d = Math.hypot(p.x - px.x, p.y - px.y);
        if (d < bd) (bd = d), (best = s);
      }
    if (best || !px) return best;
    const { lng, lat } = this.map.unproject([px.x, px.y]);
    return nucleoEn(porNucleo(r.storms), lng, lat);
  }

  /** Tocar el mapa: si hay una tormenta ahí, abre su ficha (y el toque no abre nada más). */
  tap(px: { x: number; y: number }): boolean {
    const s = this.at(px);
    if (!s) return false;
    this.select(s.id);
    return true;
  }

  private readonly closeMe = () => {
    this.closeBox();
    this.sync();
  };

  select(id: number | null) {
    this.sel = id;
    this.selS = this.lista().find((s) => s.id === id) ?? null;
    if (id === null) return this.closeBox();
    if (!this.box) {
      claimPanel(this.closeMe);
      this.box = document.createElement('div');
      this.box.className = 'lf-play ts-card';
      this.box.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-tx]')) {
          e.stopPropagation();
          this.select(null);
          this.sync();
        }
        const s = (e.target as HTMLElement).closest('[data-seguir]') && this.elegida(), f = this.frame();
        if (s && f) this.onSeguir?.(s, f.id);
        const x = (e.target as HTMLElement).closest('[data-tresd]') && this.elegida();
        if (x) this.on3d?.(x);
      });
      this.map.getContainer().append(this.box);
    }
    this.sync();
  }

  private closeBox() {
    this.sel = null;
    this.selS = null;
    this.box?.remove();
    this.box = null;
    releasePanel(this.closeMe);
  }

  private renderBox() {
    const s = this.elegida();
    if (!this.box) return;
    if (!s) {
      this.box.innerHTML = `<div class="lf-h"><b>Tormenta</b><button type="button" data-tx aria-label="Cerrar">✕</button></div><div class="lf-s">En esta imagen ya no tiene rayos o se disipó.</div>`;
      return;
    }
    // Al pasar a otra imagen se sigue desde donde está ahora, no desde donde se la tocó.
    this.selS = s;
    const abierto = !!this.box.querySelector<HTMLDetailsElement>('.rc-more')?.open, y = this.box.scrollTop;
    this.box.innerHTML = stormCardHtml(s.place ? s : { ...s, place: nearPlace(this.map, s.lon, s.lat) }, this.todas()!, abierto, !this.solo);
    this.box.scrollTop = y;
  }
}

/** El núcleo que ocupa ese punto: su zona fría o donde caen sus rayos. Si hay varios, el de centro más cercano. */
export function nucleoEn(xs: SatStorm[], lng: number, lat: number): SatStorm | null {
  const km = (s: SatStorm) => Math.hypot((s.lon - lng) * 111.32 * Math.cos((lat * Math.PI) / 180), (s.lat - lat) * 111.32);
  return xs.filter((s) => km(s) <= (s.r ?? 0) || s.zonas?.some((z) => adentro(lng, lat, z))).sort((a, b) => km(a) - km(b))[0] ?? null;
}

/** ¿Está el punto adentro del polígono? */
function adentro(x: number, y: number, z: [number, number][]): boolean {
  let si = false;
  for (let i = 0, j = z.length - 1; i < z.length; j = i++) if (z[i][1] > y !== z[j][1] > y && x < ((z[j][0] - z[i][0]) * (y - z[i][1])) / (z[j][1] - z[i][1]) + z[i][0]) si = !si;
  return si;
}

type Lugar = { lon: number; lat: number; name: string };
/** Ciudades y pueblos del mapa de fondo. Juntarlos es caro (se leen todas las teselas): se reusa la lista unos segundos. */
const LUGARES_MS = 8000;
let lugares: { map: MlMap; t: number; xs: Lugar[] } | null = null;
function lugaresDe(map: MlMap): Lugar[] {
  if (lugares?.map === map && performance.now() - lugares.t < LUGARES_MS) return lugares.xs;
  const xs = new Map<string, Lugar>();
  for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'place', filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]] as never })) {
    const g = f.geometry as { type: string; coordinates: [number, number] };
    const name = (f.properties?.['name:es'] ?? f.properties?.name) as string | undefined;
    if (g.type === 'Point' && name) xs.set(`${name}|${g.coordinates[0].toFixed(1)}`, { lon: g.coordinates[0], lat: g.coordinates[1], name });
  }
  lugares = { map, t: performance.now(), xs: [...xs.values()] };
  return lugares.xs;
}

/** Nombres de lugares fuera de Argentina: la ciudad o pueblo más cercano del mapa de fondo (lo ya cargado). */
const placeCache = new Map<string, string | null>();
export function nearPlace(map: MlMap, lon: number, lat: number): string | null {
  const key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
  if (placeCache.has(key)) return placeCache.get(key)!;
  let best: string | null = null, bd = 60;
  try {
    const cos = Math.cos((lat * Math.PI) / 180);
    for (const p of lugaresDe(map)) {
      const d = Math.hypot((p.lon - lon) * 111.32 * cos, (p.lat - lat) * 111.32);
      if (d < bd) (bd = d), (best = `cerca de ${p.name}`);
    }
  } catch {
    /* sin mapa de fondo */
  }
  if (best) placeCache.set(key, best);
  if (placeCache.size > 300) placeCache.delete(placeCache.keys().next().value!);
  return best;
}

/** Gráfico chiquito de rayos por minuto (tramos de 2 min, 20 min). */
function spark(rates: number[], jumpAt: number | null, end: number): string {
  const W = 150, H = 34, max = Math.max(1, ...rates);
  const x = (i: number) => (i / (rates.length - 1)) * (W - 4) + 2;
  const y = (v: number) => H - 3 - (v / max) * (H - 8);
  const pts = rates.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const jx = jumpAt ? x(rates.length - 1 - Math.round((end - jumpAt) / 120_000)) : null;
  return `<svg class="ts-spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-label="Rayos por minuto en los últimos 20 min"><polyline points="2,${H - 3} ${pts} ${W - 2},${H - 3}" fill="rgba(250,204,21,.18)" stroke="none"/><polyline points="${pts}" fill="none" stroke="#facc15" stroke-width="1.8" stroke-linejoin="round"/>${
    jx !== null ? `<line x1="${jx}" x2="${jx}" y1="2" y2="${H - 2}" stroke="#ef4444" stroke-width="1.5" stroke-dasharray="2 2"/>` : ''
  }</svg>`;
}

/** «Tormenta en Rafaela, Santa Fe», «Tormenta cerca de Bagé» o, sin nombres a mano, con las coordenadas. */
export function nombreDeTormenta(map: MlMap, s: SatStorm): string {
  lugares = null;
  const p = s.place ?? nearPlace(map, s.lon, s.lat);
  return `Tormenta ${p ? (p.startsWith('cerca') ? p : `en ${p}`) : `a ${lugarTxt(null, s)}`}`;
}
const lugarTxt = (place: string | null, s: SatStorm) => place ?? `${n1(Math.abs(s.lat))}° S, ${n1(Math.abs(s.lon))}° O`;
const minus = (x: string) => x.replace(/^[A-Z](?=[a-zí])/, (c) => c.toLowerCase());
const mayus = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Qué tipo de tormenta sería, en un renglón. */
function tipoHtml(s: SatStorm, de: string): string {
  const t = s.tipo;
  return t ? `<p class="ts-tn"><span>${de}</span><b>${TIPO[t.id].nombre}</b><em>${SEGURO[t.c]}</em></p>` : '';
}
/** El porqué del tipo, para el detalle. */
function tipoNotas(s: SatStorm): string[] {
  const t = s.tipo;
  if (!t) return [];
  const mas = t.adentro ? `${t.adentro > 1 ? 'es probable que tenga' : 'podría tener'} una supercelda adentro` : '';
  return [
    `<b>${TIPO[t.id].nombre}:</b> ${TIPO[t.id].es}${t.otra ? ` También podría ser: ${minus(TIPO[t.otra].nombre)}.` : ''}${mas ? ` ${mayus(mas)}.` : ''}${t.falta ? ` ${t.falta}` : ''}`,
    `<b>Cómo se sabe el tipo:</b> ${t.ve.join('; ')}.${t.ccm ? ' La nube ya tiene el tamaño de un complejo convectivo de mesoescala (CCM); para serlo también tiene que durar 6 horas y ser redondeada.' : ''}`,
  ];
}

const u = (v: string, un: string) => `${v} <small>${un}</small>`;
const RUMBO_CORTO = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

/** Los cuadritos: lo estimado de la tormenta (granizo y tamaño, ráfagas…) y lo que se ve de ella por satélite. */
export function tilesDe(s: SatStorm): { fuerte: Tile[]; alrededor: Tile[] } {
  const p = s.pel, f: Tile[] = [], a: Tile[] = [];
  const chance = (k: string, c: Chance, sub: [string, string, string, string]): Tile => ({ k, v: CHANCE_TEXT[c], sub: sub[c], warn: c === 3, prob: true });
  if (p) {
    f.push(chance(`Prob. de ${granizoTxt(p.granizo.frio)}`, p.granizo.c, ['casi no hay chances', 'poco probable', 'es posible', 'muy posible']));
    if (p.granizo.c >= 2) f.push(p.cm != null ? { k: 'Tamaño', v: u(p.cmDe !== undefined && p.cmDe < p.cm ? `${n1(p.cmDe)} a ${n1(p.cm)}` : `~${n1(p.cm)}`, 'cm'), sub: `hasta ${comoEs(p.cm)}`, est: true, warn: p.cm >= 5 } : { k: 'Tamaño', v: mayus(TAMANO[p.granizo.tam].corto), sub: TAMANO[p.granizo.tam].cm, est: true });
    f.push(chance('Prob. de ráfagas', p.rafagas.c, ['poco viento', 'alguna puede haber', 'pueden pasar 70 km/h', 'pueden pasar 70 km/h']));
    if (p.viento && p.vientoDe !== undefined) f.push({ k: 'Ráfaga', v: u(`${p.vientoDe} a ${p.viento}`, 'km/h'), sub: 'lo más común y hasta cuánto', est: true, warn: p.viento >= RAFAGA_PROB[2] });
    if (p.intensa) {
      f.push(chance('Prob. de lluvia intensa', p.intensa.c, ['casi no hay chances', 'poco probable', 'puede anegar', 'puede anegar rápido']));
      if (p.intensa.mmh) f.push({ k: 'Llueve', v: u(`~${p.intensa.mmh}`, 'mm/h'), sub: p.intensa.mm ? `dejaría ~${p.intensa.mm} mm` : 'donde es más fuerte', est: true, warn: p.intensa.mmh >= LLUVIA_MMH[2] });
    }
    f.push(chance('Prob. de supercelda', p.supercelda.c, ['no lo parece', 'poco probable', 'podría serlo', 'muy posible']));
    if (p.altura !== null) f.push({ k: 'Altura', v: u(n1(p.altura), 'km'), sub: (p.sobre ?? 0) >= 0.3 ? `${n1(p.sobre!)} km sobre la tropopausa` : p.altura >= 15 ? 'tope muy alto' : p.altura >= 12 ? 'tope alto' : 'tope medio', est: true, warn: p.altura >= 16 });
  }
  f.push({ k: 'Tope más frío', v: u(`${s.minC}`, '°C'), sub: s.minC <= -75 ? 'extremo' : s.minC <= -60 ? 'muy frío' : 'frío' });
  if (s.ot) f.push({ k: 'Sobresale', v: u(`${Math.round(s.ot.maxDiffK)}`, '°C'), sub: s.ot.hace ? `hace ${s.ot.hace} min` : s.ot.maxDiffK >= 10 ? 'empuje muy fuerte' : 'empuje fuerte', warn: s.ot.maxDiffK >= 10 && !s.ot.hace });
  if (p?.sube) f.push({ k: 'Corriente', v: u(`~${p.sube}`, 'km/h'), sub: p.sube >= 140 ? 'sube muy fuerte' : p.sube >= 90 ? 'sube fuerte' : 'sube moderada', est: true, warn: p.sube >= 140 });
  const antes = s.rates && s.rates.length >= 10 ? (s.rates[3] + s.rates[4]) / 2 : null;
  f.push({ k: 'Rayos', v: u(n1(s.perMin >= 10 ? Math.round(s.perMin) : s.perMin), '/min'), sub: s.jump ? '<b>salto de rayos</b>' : antes !== null ? `hace 10 min: ${n1(Math.round(antes))}` : `${s.flashes10} en 10 min`, warn: !!s.jump || (!s.big && s.perMin >= 40) });
  const dC = s.cool && !s.cool.merged ? s.cool.dC : null, dR = antes !== null && Math.max(antes, s.perMin) >= 5 ? s.perMin / Math.max(1, antes) : 1;
  if (dC !== null || antes !== null) {
    const sube = (dC !== null && dC <= -3) || dR >= 1.4, baja = (dC !== null && dC >= 3) || dR <= 0.65;
    f.push({ k: 'Tendencia', v: sube && !baja ? 'Crece ↑' : baja && !sube ? 'Afloja ↓' : 'Estable', sub: 'en 10 minutos', est: true });
  }
  if (s.motion) f.push({ k: 'Rumbo', v: s.motion.kmh < 5 ? 'Quieta' : `${RUMBO_CORTO[Math.round(s.motion.heading / 45) % 8]} ${u(`${s.motion.kmh}`, 'km/h')}`, sub: s.motion.kmh < 5 ? 'casi no se mueve' : `va al ${rumbo(s.motion.heading)}`, est: true });
  if (s.r) f.push({ k: 'Zona', v: u(`~${s.r * 2}`, 'km'), sub: 'donde caen los rayos', est: true });
  if (s.mega) f.push({ k: 'Megarrayos', v: `${s.mega.n}`, sub: `el más largo, ${s.mega.maxKm} km` });
  a.push({ k: s.de ? 'Nube del sistema' : 'Nube fría', v: u(Math.round(s.areaKm2).toLocaleString('es-AR'), 'km²'), sub: `vista hace ${s.ageMin >= 120 ? 'más de 2 h' : s.ageMin >= 60 ? `${Math.floor(s.ageMin / 60)} h ${s.ageMin % 60} min` : `${s.ageMin} min`}` });
  if (s.cape) a.push({ k: 'Energía cerca', v: u(`${s.cape.cape}`, 'J/kg'), sub: `cielo despejado a ${s.cape.km} km` });
  if (p?.abajo) a.push({ k: 'Medido abajo', v: `<small>${esc(mayus(p.abajo.join('; ')))}</small>`, wide: true });
  return { fuerte: f, alrededor: a };
}

/** Ficha de una tormenta o de un núcleo: cuadritos arriba; señales, porqués y fuentes en el detalle. */
export function stormCardHtml(s: SatStorm, r: SatStormsResponse, abierto = false, seguir = false): string {
  const p = s.pel, end = r.time ? Date.parse(r.time) : Date.now(), madre = s.de ? r.storms.find((x) => x.id === s.de) : null;
  const que = (k: SatSignal) => k === 'ot' && s.ot ? `hasta ${Math.round(s.ot.maxDiffK)} °C más frío que el yunque${s.ot.hace ? `, hace ${s.ot.hace} min` : ''}` : k === 'uv' && s.uv ? `zona ${s.uv.diffK} °C más cálida a ${s.uv.km} km` : k === 'salto' && s.jump ? `${hhmm(Date.parse(s.jump.at))}, subió a ${n1(s.jump.rate)}/min` : '';
  const chips = (['ot', 'uv', 'salto'] as const).map((k) => {
    const on = s.signals.includes(k);
    return `<li class="${on ? 'on' : ''}"><i>${on ? '✓' : '–'}</i><b>${SIGNAL_TEXT[k]}</b><span>${on ? que(k) : k === 'salto' && !s.jumpOk ? 'faltan rayos para evaluarlo' : 'no se ve'}</span></li>`;
  }).join('');
  const place = lugarTxt(s.place, s), clase = claseDe(s, p), t = tilesDe(s), conTipo = madre ?? s;
  const notas = [
    ...tipoNotas(conTipo),
    p ? `<b>Lo que se ve:</b> ${p.ve.length ? p.ve.join('; ') : 'ninguna señal de tormenta severa por ahora'}.` : '',
    p ? `<b>Lo que dan los modelos hoy ahí:</b> ${p.modelos.length ? p.modelos.join('; ') : 'sin datos'}.` : '',
    p?.suma ? `<b>Además:</b> ${esc(p.suma.join('; '))}.` : '',
    p?.cm != null ? '<b>Tamaño del granizo:</b> en tormentas parecidas, comparadas con el radar, la piedra más grande llegó al primer número en la mitad y pasó el segundo en 1 de cada 10. El satélite no ve el granizo: puede ser menor, mayor o no caer.' : '',
    p?.granizo.frio ? '<b>Graupel/granizo:</b> hace frío en el suelo, y así es común que caiga graupel (bolitas blancas y blandas) o granizo chico.' : '',
    p?.vientoDe !== undefined ? '<b>Ráfagas:</b> se estiman con la altura de la nube respecto de la tropopausa, los rayos, el aire que puede caer (WINDEX) y el viento de altura. La fórmula se ajustó con 527 tormentas medidas en aeropuertos argentinos: la mitad quedó por debajo del primer número y 9 de cada 10, por debajo del segundo. En un punto justo puede soplar más.' : '',
    p?.intensa?.mm ? '<b>Lluvia:</b> es la que estima el satélite, corregida con las estaciones. Lo que dejaría en un lugar es esa lluvia por lo que tarda en pasar (Doswell y otros 1996).' : '',
    p?.cmDe !== undefined ? '<b>Granizo, supercelda y lluvia intensa:</b> las cuentas se ajustaron con 6346 núcleos de tormenta de Estados Unidos vistos a la vez por satélite y por radar, porque acá no hay un radar público para comparar. De los que daban «alta», un poco más de la mitad lo tuvo.' : '',
    'Es un cálculo propio de Nubento, no oficial. Si falta un dato no le baja nada. No reemplaza los avisos del SMN.',
    'Señales con método publicado: topes que sobresalen y U/V fría (Bedka y otros 2010), salto de rayos (Schultz y otros 2009), desvío de las superceldas (Bunkers y otros 2000), rayos según el viento (Cintineo y otros 2018). Satélite GOES-19 de la NOAA.',
  ].filter(Boolean);
  return `<div class="lf-h"><b><i class="ts-dot" style="background:${['#94a3b8', '#facc15', '#f97316', '#dc2626'][clase]}"></i>${(s.big ? SISTEMA_TEXT : CLASE_TEXT)[clase]} · ${esc(place)}</b><button type="button" data-tx aria-label="Cerrar">✕</button></div>
<div class="rc-kick">${madre && madre.partes!.length > 1 ? `${madre.tipo?.id === 'supercelda' ? `1 DE ${madre.partes!.length} NÚCLEOS DE LA TORMENTA` : `NÚCLEO DE UN SISTEMA DE ${madre.partes!.length}`} · ` : ''}satélite ${r.time ? hhmm(Date.parse(r.time)) : ''}</div>
${tipoHtml(conTipo, madre ? (madre.tipo?.id === 'supercelda' ? 'Toda' : 'Sistema') : 'Tipo')}${seguir ? `<button type="button" class="ts-seguir" data-seguir>${trazo(ICO.camino, 17)}Seguir solo esta tormenta</button><button type="button" class="ts-seguir ts-3d" data-tresd>${trazo('<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>', 17)}Verla en 3D</button>` : ''}
<div class="rc-grid ts-pr">${t.fuerte.filter((x) => x.prob).map(tile).join('')}</div><div class="rc-grid ts-g4">${t.fuerte.filter((x) => !x.prob).map(tile).join('')}</div>
${s.rates ? `<div class="ts-ray"><span>Rayos por minuto, últimos 20 min</span>${spark(s.rates, s.jump ? Date.parse(s.jump.at) : null, end)}</div>` : ''}
${section('Alrededor', t.alrededor)}
<details class="rc-more"${abierto ? ' open' : ''}><summary>Detalle y fuentes</summary><ul class="ts-sig">${chips}</ul>${notas.map((n) => `<p>${n}</p>`).join('')}</details>`;
}

/** Leyenda: colores y la lista de tormentas (se pueden tocar). */
/** Qué significa el color de cada círculo, en una línea. */
export const satStormsKeyHtml = (): string =>
  `<div class="rl-types rl-clave">${SIG_COLORS.map((c, i) => `<span><i style="background:${c};border-radius:50%;width:10px;height:10px"></i>${i === 0 ? 'Tormenta' : i === 1 ? '1 señal severa' : String(i)}</span>`).join('')}</div>`;

export function satStormsLegendHtml(l: SatStormsLayer, map?: MlMap): string {
  const r = l.current();
  const st = l.lista();
  const counts = [0, 0, 0, 0];
  for (const s of st) counts[Math.min(3, s.signals.length)]++;
  const list = st
    .slice(0, 6)
    .map(
      (s) =>
        `<li><button type="button" class="lf-li" data-tsat="${s.id}"><i class="ts-dot" style="background:${SIG_COLORS[Math.min(3, s.signals.length)]}"></i><b>${esc(s.place?.split(',')[0] ?? (map && nearPlace(map, s.lon, s.lat)) ?? `${n1(Math.abs(s.lat))}° S ${n1(Math.abs(s.lon))}° O`)}</b> · ${n1(s.perMin)} rayos/min${s.signals.length ? ` · ${s.signals.map((k) => SIGNAL_TEXT[k].split(' ')[0].toLowerCase()).join(', ')}` : ''} <span>▶</span></button></li>`,
    )
    .join('');
  const state = !r ? (l.error ? `Sin datos: ${l.error}.` : 'Buscando…') : r.reason ? `Sin datos: ${r.reason}.` : st.length ? `${st.length} tormentas con rayos en la imagen de las ${r.time ? hhmm(Date.parse(r.time)) : ''}${counts[3] ? `; ${counts[3]} con las 3 señales` : ''}.` : 'Ninguna tormenta con rayos.';
  return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">Tormentas en vivo <span class="muted">(satélite · rayos)</span></span></div><div class="rl-words rl-static">${state} Tocá una para ver su ficha.</div>${list ? `<ul class="rl-list ts-list">${list}</ul>` : ''}</div>`;
}
