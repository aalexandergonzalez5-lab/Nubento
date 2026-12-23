/**
 * Tormentas por satélite (server/providers/goes/tormentas.ts): un punto por tormenta, coloreado por cuántas señales de
 * tormenta severa tiene (tope que sobresale, U/V fría, salto de rayos), con una flecha de hacia dónde va. Tocar una
 * (o una de la lista de la leyenda) abre su ficha y marca el contorno de su nube fría.
 */
import { claimPanel, releasePanel } from './panel.ts';
import type { Map as MlMap } from 'maplibre-gl';
import { cuadroDe } from '../../shared/historia.ts';
import type { SatFrame } from '../../shared/satelite.ts';
import { historia, pedirCuadros } from './cuadros-sat.ts';
import type { SatSignal, SatStorm, SatStormsResponse } from '../../shared/tormentas-sat.ts';
import { hhmm } from './logic.ts';
import { CLASE_TEXT, claseDe, SISTEMA_TEXT, colorAltura, colorPeligro, etiqueta, PEL_COLORS, TAMANO, type PeligroId } from '../../shared/peligros.ts';
import { SEGURO, TIPO, VARIANTE } from '../../shared/tipo-tormenta.ts';
import { CHANCE_TEXT, TORNADO_TEXT, type Chance } from '../../shared/modelos.ts';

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
const n1 = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 1 });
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
  /** Ids de las tormentas que dibuja el seguimiento. */
  private tracked = new Set<number>();
  private time: number | null = null;
  private lastFrames = 0;
  private hv = historia.v;
  private pending = new Set<string>();
  /** Tormenta elegida (id de seguimiento: se mantiene al pasar de imagen). */
  private sel: number | null = null;
  private box: HTMLDivElement | null = null;
  error: string | null = null;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if ((this.visible || this.tracking) && !document.hidden) void this.load(true);
    }, REFRESH_MS);
    document.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tsat]');
      if (!el) return;
      const s = this.current()?.storms.find((x) => x.id === Number(el.dataset.tsat));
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

  /** Se está mirando el mapa de tornado: solo ahí la ficha lo nombra. */
  private tornado = false;
  show(on: boolean, t: number | null, tornado = false) {
    this.tornado = tornado;
    this.visible = on;
    this.time = t;
    if (on || this.tracking) void this.load(false);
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
    const time = Date.parse(f.time);
    const past: { min: number; storms: SatStorm[] }[] = [];
    for (const p of this.previous(f)) {
      const q = this.byFrame.get(p.id);
      if (!q) break;
      past.push({ min: (time - Date.parse(p.time)) / 60_000, storms: q.storms });
    }
    return { time, storms: r.storms, past };
  }

  /** Baja de una vez las tormentas de toda la animación (de a cuatro, para no ahogar al servidor). */
  async precargar(horas: number[]) {
    if (!this.visible && !this.tracking) return;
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

  current(): SatStormsResponse | null {
    const f = this.frame();
    return f ? (this.byFrame.get(f.id) ?? null) : null;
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

  private geojson() {
    type F = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };
    const out: F[] = [];
    const r = this.visible ? this.current() : null;
    const f0 = this.visible ? this.frame() : null;
    for (const s of r?.storms ?? []) {
      const q = this.peligro;
      // `ns`: qué tan grande y qué tan arriba va el círculo. Con «Severo» lo que manda es el contorno (peligro-layer.ts).
      const ns = q ? 0 : s.signals.length;
      const c = q ? colorPeligro(s.pel, q) || PEL_COLORS[0] : SIG_COLORS[Math.min(3, ns)];
      // Si la dibuja el seguimiento, el texto ya lo pone él: uno solo por tormenta.
      const label = this.tracking && this.tracked.has(s.id) ? '' : q ? etiqueta(s.pel, q) : `${n1(s.perMin)} rayos/min${ns ? ` · ${ns} señal${ns > 1 ? 'es' : ''}` : ''}`;
      const sel = s.id === this.sel ? 1 : 0;
      if (sel && s.hull.length > 2) out.push({ type: 'Feature', properties: { k: 'hull', c }, geometry: { type: 'Polygon', coordinates: [[...s.hull, s.hull[0]]] } });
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
    }
    return { type: 'FeatureCollection' as const, features: out };
  }

  private sync() {
    const src = this.map.getSource(SRC) as { setData(d: unknown): void } | undefined;
    if (!src) return;
    src.setData(this.geojson());
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', this.visible ? 'visible' : 'none');
    const f = this.visible || this.tracking ? this.frame() : null;
    if (f && !this.byFrame.has(f.id) && !this.pending.has(f.id)) void this.load(false);
    if (this.box && this.sel !== null) this.renderBox();
  }

  get mapRef(): MlMap {
    return this.map;
  }

  /** La tormenta tocada: el punto a menos de ~24 px de su círculo. */
  at(px?: { x: number; y: number }): SatStorm | null {
    const r = this.visible || this.tracking ? this.current() : null;
    if (!r) return null;
    let best: SatStorm | null = null, bd = 24;
    if (px)
      for (const s of r.storms) {
        if (!this.visible && !this.tracked.has(s.id)) continue;
        const p = this.map.project([s.lon, s.lat]);
        const d = Math.hypot(p.x - px.x, p.y - px.y);
        if (d < bd) (bd = d), (best = s);
      }
    // Tocar la nube fuera del círculo lee la lluvia de ese punto (un sistema grande tapa varias provincias).
    return best;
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
      });
      this.map.getContainer().append(this.box);
    }
    this.sync();
  }

  private closeBox() {
    this.sel = null;
    this.box?.remove();
    this.box = null;
    releasePanel(this.closeMe);
  }

  private renderBox() {
    const s = this.current()?.storms.find((x) => x.id === this.sel);
    if (!this.box) return;
    if (!s) {
      this.box.innerHTML = `<div class="lf-h"><b>Tormenta</b><button type="button" data-tx aria-label="Cerrar">✕</button></div><div class="lf-s">En esta imagen ya no tiene rayos o se disipó.</div>`;
      return;
    }
    this.box.innerHTML = stormCardHtml(s.place ? s : { ...s, place: nearPlace(this.map, s.lon, s.lat) }, this.current()!, this.tornado);
  }
}

/** Nombres de lugares fuera de Argentina: la ciudad o pueblo más cercano del mapa de fondo (lo ya cargado). */
const placeCache = new Map<string, string | null>();
export function nearPlace(map: MlMap, lon: number, lat: number): string | null {
  const key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
  if (placeCache.has(key)) return placeCache.get(key)!;
  let best: string | null = null, bd = 60;
  try {
    const cos = Math.cos((lat * Math.PI) / 180);
    for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'place' })) {
      const cls = f.properties?.class;
      if (cls !== 'city' && cls !== 'town') continue;
      const g = f.geometry as { type: string; coordinates: [number, number] };
      if (g.type !== 'Point') continue;
      const d = Math.hypot((g.coordinates[0] - lon) * 111.32 * cos, (g.coordinates[1] - lat) * 111.32);
      const name = (f.properties?.['name:es'] ?? f.properties?.name) as string | undefined;
      if (name && d < bd) (bd = d), (best = `cerca de ${name}`);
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

/** Qué tipo de tormenta sería: lo más probable, qué otra cosa podría ser y por qué. */
function tipoHtml(s: SatStorm): string {
  const t = s.tipo;
  if (!t) return '';
  const mas = [t.adentro ? `${t.adentro > 1 ? 'Es probable que tenga' : 'Podría tener'} una supercelda adentro` : '', t.variante && VARIANTE[t.variante] ? `${t.adentro ? 'si la tiene, ' : 'si lo es, '}${VARIANTE[t.variante]}` : ''].filter(Boolean).join('; ');
  return `<div class="ts-tipo"><p class="ts-tn"><b>${TIPO[t.id].nombre}</b><em>${SEGURO[t.c]}</em></p><p>${TIPO[t.id].es}</p>${t.otra ? `<p>También podría ser: <b>${TIPO[t.otra].nombre.replace(/^[A-Z](?=[a-zí])/, (x) => x.toLowerCase())}</b>.</p>` : ''}${mas ? `<p>${mas.charAt(0).toUpperCase()}${mas.slice(1)}.</p>` : ''}${t.falta ? `<p>${t.falta}</p>` : ''}<details class="tr-p"><summary>¿Cómo se sabe?</summary><p>${t.ve.join('; ')}.</p>${t.ccm ? '<p>La nube ya tiene el tamaño de un complejo convectivo de mesoescala (CCM). Para serlo también tiene que durar 6 horas y ser redondeada.</p>' : ''}<p>Es una estimación de Nubento con satélite, rayos y modelos. Sin radar no se ve la rotación ni cómo está armada la lluvia.</p></details></div>`;
}

/** «Qué puede traer»: granizo con su tamaño, ráfagas, supercelda y altura, con barritas y el porqué. */
function traeHtml(s: SatStorm, tornado: boolean): string {
  const p = s.pel;
  if (!p) return '';
  const fila = (n: string, c: Chance, t: string, pal = CHANCE_TEXT[c] as string) => `<li><b>${n}</b><span class="tr-b" aria-hidden="true">${[1, 2, 3].map((i) => `<i${i <= c ? ` style="background:${PEL_COLORS[c]}"` : ''}></i>`).join('')}</span><em>${pal}</em><small>${t}</small></li>`;
  const g = TAMANO[p.granizo.tam];
  return `<ul class="tr-l" aria-label="Qué puede traer">${fila('Granizo', p.granizo.c, p.granizo.c ? `si cae, podría ser ${g.corto}, ${g.como}` : 'sin señales de granizo')}${fila('Ráfagas', p.rafagas.c, p.rafagas.c ? 'puede volar lo que esté suelto; si es alta, chapas y ramas' : 'sin señales de viento destructivo')}${fila('Supercelda', p.supercelda.c, p.supercelda.c ? 'por el ambiente y las señales; el satélite no ve la rotación' : 'sin ambiente para superceldas')}${tornado && p.tornado ? fila('Tornado', p.tornado.c, p.tornado.c ? 'es el ambiente, no una probabilidad: el satélite no puede ver un tornado y casi ninguna tormenta da uno' : 'el ambiente no ayuda', TORNADO_TEXT[p.tornado.c]) : ''}${
    p.altura !== null ? `<li><b>Tope</b><span class="tr-b"><i style="width:100%;background:${colorAltura(p.altura)}"></i></span><em>~${n1(p.altura)} km</em><small>altura estimada con la temperatura y el modelo GFS</small></li>` : ''
  }</ul>${p.abajo ? `<p class="tr-m"><b>Medido abajo:</b> ${esc(p.abajo.join('; '))}.</p>` : ''}<details class="tr-p"><summary>¿Por qué?</summary><p><b>Lo que se ve:</b> ${p.ve.length ? p.ve.join('; ') : 'ninguna señal de tormenta severa por ahora'}.</p><p><b>Lo que dan los modelos hoy ahí:</b> ${p.modelos.length ? p.modelos.join('; ') : 'sin datos'}.</p>${p.suma ? `<p><b>Además:</b> ${esc(p.suma.join('; '))}.</p>` : ''}<p>Si no hay una estación cerca o no informa, no le baja nada: solo suma cuando mide algo.</p><p>Es información no oficial: un cálculo propio de Nubento, todavía sin comparar con granizo denunciado. No reemplaza los avisos del SMN.</p></details>`;
}

/** Ficha de una tormenta: señales (sí/no), rayos, tope, movimiento y entorno. */
export function stormCardHtml(s: SatStorm, r: SatStormsResponse, tornado = false): string {
  const ns = s.signals.length;
  const end = r.time ? Date.parse(r.time) : Date.now();
  const all: SatSignal[] = ['ot', 'uv', 'salto'];
  const chips = all
    .map((k) => {
      const on = s.signals.includes(k);
      const why =
        k === 'ot'
          ? on && s.ot
            ? `${s.ot.n} tope${s.ot.n > 1 ? 's' : ''}, hasta ${Math.round(s.ot.maxDiffK)} °C más frío${s.ot.n > 1 ? 's' : ''} que el yunque`
            : 'no se ve'
          : k === 'uv'
            ? on && s.uv
              ? `zona ${s.uv.diffK} °C más cálida a ${s.uv.km} km`
              : 'no se ve'
            : on && s.jump
              ? `${hhmm(Date.parse(s.jump.at))}, subió a ${n1(s.jump.rate)}/min`
              : s.jumpOk
                ? 'no hubo en 10 min'
                : 'faltan rayos para evaluarlo';
      return `<li class="${on ? 'on' : ''}"><i>${on ? '✓' : '–'}</i><b>${SIGNAL_TEXT[k]}</b><span>${why}</span></li>`;
    })
    .join('');
  const dir = s.motion ? (s.motion.kmh === 0 ? 'casi quieta' : `${s.motion.kmh} km/h hacia el ${rumbo(s.motion.heading)}`) : 'sin dato';
  const cool = s.cool
    ? `${s.cool.dC > 0 ? '+' : ''}${n1(Math.round(s.cool.dC) || 0)} °C en ${s.cool.minutes} min · ${s.cool.dC <= -1 ? 'se enfría: crece' : s.cool.dC >= 1 ? 'se calienta: se debilita' : 'estable'}${s.cool.merged ? ' (se unió o partió con otra)' : ''}`
    : 'sin imagen anterior';
  const age = s.ageMin >= 120 ? 'más de 2 h' : s.ageMin >= 60 ? `${Math.floor(s.ageMin / 60)} h ${s.ageMin % 60} min` : `${s.ageMin} min`;
  const place = s.place ?? `${n1(Math.abs(s.lat))}° S, ${n1(Math.abs(s.lon))}° O`;
  const stat = (k: string, v: string, sub = '') => `<div class="ts-st"><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  return `<div class="lf-h"><b><i class="ts-dot" style="background:${SIG_COLORS[Math.min(3, ns)]}"></i>${(s.big ? SISTEMA_TEXT : CLASE_TEXT)[claseDe(s, s.pel)]} · ${esc(place)}</b><button type="button" data-tx aria-label="Cerrar">✕</button></div>
<div class="lf-s">${ns ? `<b>${ns} de 3</b> señales de tormenta severa` : 'Sin señales de tormenta severa'} · satélite GOES-19, ${r.time ? hhmm(Date.parse(r.time)) : ''}${s.big ? ' · del tamaño de un complejo convectivo (Maddox 1980)' : ''}</div>
${tipoHtml(s)}
${traeHtml(s, tornado)}
<ul class="ts-sig">${chips}</ul>
<div class="ts-ray"><div>${stat('Rayos', `${n1(s.perMin)}/min`, `${s.flashes10} en 10 min`)}${s.mega ? stat('Megarrayos', `${s.mega.n}`, `el más largo ${s.mega.maxKm} km`) : ''}</div>${s.rates ? spark(s.rates, s.jump ? Date.parse(s.jump.at) : null, end) : ''}</div>
<div class="ts-grid">${stat('Tope más frío', `${s.minC} °C`, cool)}${stat('Se mueve', dir, s.motion && s.motion.kmh ? `seguimiento: dónde estaría cada ${TICK_MIN} min si sigue igual (el cono es el desvío posible)` : '')}${stat('Nube fría', `${Math.round(s.areaKm2).toLocaleString('es-AR')} km²`, `a −38 °C o menos · vista hace ${age}`)}${
    s.cape ? stat('Inestabilidad cerca', `${s.cape.cape} J/kg`, `CAPE · LI ${n1(s.cape.li)} · cielo despejado a ${s.cape.km} km`) : ''
  }</div>
<div class="lf-s ts-foot">Señales con método publicado: topes que sobresalen y U/V fría (Bedka y otros 2010), salto de rayos (Schultz y otros 2009). Que haya señales no asegura granizo ni viento en el suelo: indica una tormenta que se intensifica.</div>`;
}

/** Leyenda: colores y la lista de tormentas (se pueden tocar). */
/** Qué significa el color de cada círculo, en una línea. */
export const satStormsKeyHtml = (): string =>
  `<div class="rl-types rl-clave">${SIG_COLORS.map((c, i) => `<span><i style="background:${c};border-radius:50%;width:10px;height:10px"></i>${i === 0 ? 'Tormenta' : i === 1 ? '1 señal severa' : String(i)}</span>`).join('')}</div>`;

export function satStormsLegendHtml(l: SatStormsLayer, map?: MlMap): string {
  const r = l.current();
  const st = r?.storms ?? [];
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
