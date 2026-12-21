/**
 * Radar dividido: hasta 4 paneles con distintos productos de la misma tormenta, como en los visores
 * profesionales. El panel 1 es el mapa principal (con todo: avisos, seguimiento, rayos, leyenda); los paneles
 * 2 a 4 son mapas livianos que solo muestran el radar de su producto.
 *
 * Todo va sincronizado: mover o hacer zoom en cualquiera mueve a todos, la hora es la del cuadro del principal
 * (cada panel muestra su barrido más cercano, ±10 min) y el punto tocado se marca en todos con una cruz.
 * Usan el mismo motor de teselas (workers y caché compartidos), así que no se baja nada dos veces.
 */
import type { Map as MlMap, Marker, StyleSpecification } from 'maplibre-gl';
import type { RadarFrame, RadarFramesResponse, RadarInfoResponse, RadarProduct, RadarProductId } from '../../shared/radar.ts';
import { RadarLayers, slotKey } from './layers.ts';
import { buildSlots, nearestSlot, slotWindow, hhmm, traceSlot, type Slot } from './logic.ts';
import { traceOf, type RadarOptions } from './options.ts';
import { productRange } from './paleta-ui.ts';
import { colorAt, familyOf, type Palette } from './paletas.ts';
import { selectedPalette } from './paletas-store.ts';
import { HailCores } from './poh-layer.ts';
import { logPos } from './derivados.ts';
import { setFrames } from './protocolo.ts';

export type SplitCount = 1 | 2 | 4;

export interface SplitHost {
  info: RadarInfoResponse;
  opts(): RadarOptions;
  /** Configura el motor para ese producto (si hace falta) y devuelve su variante (para las teselas). */
  ensureConfigured(p: RadarProduct): string | null;
  /** Radares a la vista ("RMA1,RMA2"). */
  radars(): string;
  basemap(): Promise<{ style: StyleSpecification; beforeId?: string }>;
  /** Se tocó un punto en un panel: lo mismo que tocar el mapa principal. */
  pick(lng: number, lat: number): void;
  /** Producto del mapa principal y hora de su cuadro (para su etiqueta). */
  main(): { product: RadarProductId; time: number | null };
}

/** A más de esto, el barrido de un panel no es "de la misma hora" que el principal. */
const MATCH_MS = 10 * 60_000;
const REFRESH_MS = 120_000;
const MAX_LAYERS = 24;

class Pane {
  el = document.createElement('div');
  map: MlMap | null = null;
  layers: RadarLayers | null = null;
  hail: HailCores | null = null;
  cross: Marker | null = null;
  product: RadarProductId;
  frames: RadarFrame[] = [];
  slots: Slot[] = [];
  codes = '';
  fetchedAt = 0;
  current: Slot | null = null;
  ready = false;
  status = '';

  constructor(product: RadarProductId) {
    this.product = product;
  }
}

export class SplitView {
  private main: MlMap;
  private host: SplitHost;
  private ml: typeof import('maplibre-gl') | null = null;
  private panes: Pane[] = [];
  private count: SplitCount = 1;
  private syncing = false;
  private time: number | null = null;
  private keepAll = false;
  private probe: [number, number] | null = null;
  /** Etiqueta del panel 1 (el mapa principal). */
  private mainChip = document.createElement('div');

  constructor(main: MlMap, host: SplitHost) {
    this.main = main;
    this.host = host;
    main.on('move', () => this.follow(main));
    this.mainChip.className = 'rpane-chip main';
    this.mainChip.dataset.n = '1';
    document.body.append(this.mainChip);
  }

  get active() {
    return this.count > 1;
  }

  /** Cantidad de paneles y producto de los paneles 2 a 4. */
  async setLayout(n: SplitCount, products: RadarProductId[]) {
    const want = n === 1 ? 0 : n - 1;
    if (n !== this.count) {
      this.count = n;
      document.documentElement.dataset.split = String(n);
      while (this.panes.length > want) this.destroy(this.panes.pop()!);
      // El mapa principal cambia de tamaño con el CSS: hay que avisarle.
      requestAnimationFrame(() => this.main.resize());
    }
    for (let i = 0; i < want; i++) {
      const prod = products[i];
      let pane = this.panes[i];
      if (!pane) {
        pane = new Pane(prod);
        this.panes.push(pane);
        await this.create(pane, i + 2);
      } else if (pane.product !== prod) {
        pane.product = prod;
        pane.frames = [];
        pane.slots = [];
        pane.codes = '';
        pane.layers?.clear();
        this.renderChip(pane);
      }
    }
    void this.refresh();
  }

  private async create(pane: Pane, n: number) {
    const ml = (this.ml ??= await import('maplibre-gl'));
    pane.el.className = 'rpane';
    pane.el.dataset.n = String(n);
    pane.el.innerHTML = `<div class="rpane-map"></div><div class="rpane-chip"></div>`;
    document.body.append(pane.el);
    const { style, beforeId } = await this.host.basemap();
    const map = new ml.Map({
      container: pane.el.querySelector<HTMLElement>('.rpane-map')!,
      style,
      center: this.main.getCenter(),
      zoom: this.main.getZoom(),
      minZoom: 2,
      maxZoom: 16,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      // Paneles chicos: menos densidad de píxeles, menos trabajo para el celular.
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      fadeDuration: 0,
      attributionControl: false,
    });
    map.touchZoomRotate.disableRotation();
    pane.map = map;
    map.on('move', (e) => {
      // Solo lo que mueve el usuario en este panel arrastra a los demás.
      if ((e as { originalEvent?: unknown }).originalEvent) this.follow(map);
    });
    map.on('click', (e) => this.host.pick(e.lngLat.lng, e.lngLat.lat));
    map.on('load', () => {
      pane.layers = new RadarLayers(map, this.host.info);
      pane.layers.attach(beforeId);
      pane.hail = new HailCores(map);
      pane.hail.attach(beforeId);
      pane.ready = true;
      this.placeCross(pane);
      this.showPane(pane);
    });
    this.renderChip(pane);
  }

  private destroy(pane: Pane) {
    pane.map?.remove();
    pane.el.remove();
  }

  /** Un mapa se movió: los demás van al mismo lugar. */
  private follow(src: MlMap) {
    if (this.syncing || !this.active) return;
    this.syncing = true;
    const cam = { center: src.getCenter(), zoom: src.getZoom() };
    for (const m of [this.main, ...this.panes.map((p) => p.map)]) if (m && m !== src) m.jumpTo(cam);
    this.syncing = false;
  }

  /** Pide los barridos del producto de cada panel (los mismos radares que el principal). */
  async refresh(force = false) {
    if (!this.active) return;
    const o = this.host.opts();
    const radars = this.host.radars();
    await Promise.all(
      this.panes.map(async (pane) => {
        const p = this.host.info.products.find((x) => x.id === pane.product);
        if (!p) return;
        const long = o.range === 'largo' && p.longRange;
        const codes = radars && `${radars}|${p.id}|${o.filter ? 1 : 0}|${long ? 'L' : 'N'}|${o.minutes}`;
        if (!codes || (!force && codes === pane.codes && Date.now() - pane.fetchedAt < REFRESH_MS)) return;
        pane.codes = codes;
        try {
          const q = new URLSearchParams({ radares: radars, producto: p.id, filtro: o.filter ? '1' : '0', alcance: long ? 'largo' : 'normal', min: String(o.minutes) });
          if (p.derived?.kind === 'acumulado' && o.acumHoras === 24) q.set('acum', '24');
          const r = await fetch(`/api/radar/cuadros?${q}`);
          if (!r.ok) throw new Error(String(r.status));
          const j = (await r.json()) as RadarFramesResponse;
          if (codes !== pane.codes) return;
          pane.frames = j.frames;
          pane.fetchedAt = Date.now();
          pane.status = j.frames.length ? '' : 'sin datos';
          setFrames(j.frames, new Map(this.host.info.radars.map((x) => [x.code, x])));
          // Acumulado: sin animación, solo la última suma.
          const trace = traceOf(p.derived?.kind, o);
          pane.slots = trace ? traceSlot(j.frames, trace) : buildSlots(j.frames, { minutes: p.derived?.kind === 'acumulado' ? 0 : o.minutes });
        } catch {
          pane.status = 'no se pudo cargar';
        }
        if (p.derived?.kind === 'granizo' && o.granizoPoh) void pane.hail?.load(radars).then((ch) => ch && this.showPane(pane));
        this.showPane(pane);
      }),
    );
  }

  /** Hora del cuadro del principal; `keepAll`: dejar cargados todos los cuadros (animación). */
  setTime(t: number | null, keepAll: boolean) {
    this.time = t;
    this.keepAll = keepAll;
    this.renderMainChip();
    for (const pane of this.panes) this.showPane(pane);
  }

  /** Paso de la animación: cambia la capa visible y corre la ventana de cuadros cargados (solo lo que cambió). */
  step(t: number) {
    this.time = t;
    this.renderMainChip();
    for (const pane of this.panes) this.showPane(pane);
  }

  private nearest(pane: Pane): Slot | null {
    if (!pane.slots.length) return null;
    return nearestSlot(pane.slots, this.time ?? pane.slots[pane.slots.length - 1].time, MATCH_MS);
  }

  private showPane(pane: Pane) {
    if (!pane.ready || !pane.layers) return;
    const o = this.host.opts();
    const p = this.host.info.products.find((x) => x.id === pane.product);
    const variant = p ? this.host.ensureConfigured(p) : null;
    const s = this.nearest(pane);
    pane.current = s;
    if (!p || variant === null) {
      pane.layers.clear();
    } else {
      const keep = this.keepAll ? slotWindow(pane.slots, s ? pane.slots.indexOf(s) : pane.slots.length - 1, MAX_LAYERS, true) : s ? [s] : [];
      pane.layers.sync(keep, s ? slotKey(s) : null, o, p, variant);
    }
    const hailOn = Boolean(o.enabled && o.granizoPoh && p?.derived?.kind === 'granizo' && !this.host.info.simulation);
    pane.hail?.setVisible(hailOn);
    if (hailOn) {
      pane.hail?.setMode(o.granizoColor);
      pane.hail?.show(s?.frames ?? []);
    }
    this.renderChip(pane);
  }

  /** Etiqueta del panel: selector de producto, hora del barrido y escala mínima. */
  private renderChip(pane: Pane) {
    const chip = pane.el.querySelector<HTMLElement>('.rpane-chip');
    if (!chip) return;
    const when = pane.current ? hhmm(Math.max(...pane.current.frames.map((f) => Date.parse(f.time)))) : pane.status || (pane.frames.length ? 'sin dato a esta hora' : 'cargando…');
    this.fillChip(chip, Number(pane.el.dataset.n), pane.product, when);
  }

  private renderMainChip() {
    if (!this.active) return;
    const m = this.host.main();
    this.fillChip(this.mainChip, 1, m.product, m.time === null ? '' : hhmm(m.time));
  }

  private fillChip(chip: HTMLElement, n: number, product: RadarProductId, when: string) {
    const o = this.host.opts();
    const products = this.host.info.products;
    const p = products.find((x) => x.id === product);
    const pal = p ? selectedPalette(p, o.palettes[familyOf(p.id)]) : null;
    const html = `<label class="rpane-sel"><span class="sr-only">Producto del panel ${n}</span><select>${products
      .map((x) => `<option value="${x.id}"${x.id === product ? ' selected' : ''}>${x.short}</option>`)
      .join('')}</select></label><span class="rpane-t">${when}</span>${p && pal ? miniScale(p, pal, o.acumHoras) : ''}`;
    // Durante la animación solo cambia la hora: no se rearma el selector (perdería el foco).
    if (chip.dataset.key === `${product}|${pal?.id}|${o.acumHoras}`) {
      const t = chip.querySelector('.rpane-t');
      if (t) t.textContent = when;
      return;
    }
    chip.dataset.key = `${product}|${pal?.id}|${o.acumHoras}`;
    chip.innerHTML = html;
    chip.querySelector('select')!.onchange = (e) => {
      const v = (e.target as HTMLSelectElement).value as RadarProductId;
      document.dispatchEvent(new CustomEvent('nb-split-product', { detail: { pane: n - 2, product: v } }));
    };
  }

  /** Producto y barridos que muestra cada panel ahora (para leer el valor del punto tocado). */
  panesNow(): { n: number; product: RadarProduct; frames: RadarFrame[] }[] {
    if (!this.active) return [];
    return this.panes.flatMap((pane) => {
      const product = this.host.info.products.find((x) => x.id === pane.product);
      return product ? [{ n: Number(pane.el.dataset.n), product, frames: pane.current?.frames ?? [] }] : [];
    });
  }

  /** Para guardar imagen/animación: el mapa de cada panel (2 a 4), su producto, paleta y cuadro. */
  captureList(): { map: MlMap; el: HTMLElement; product: RadarProduct; pal: Palette | null; slot: Slot | null }[] {
    if (!this.active) return [];
    return this.panes.flatMap((pane) => {
      const product = this.host.info.products.find((x) => x.id === pane.product);
      if (!product || !pane.map) return [];
      return [{ map: pane.map, el: pane.el, product, pal: selectedPalette(product, this.host.opts().palettes[familyOf(product.id)]), slot: pane.current }];
    });
  }

  /**
   * ¿Todos los paneles tienen un barrido de esa hora (±10 min)? Los de una sola imagen (acumulado, trazas) no cuentan:
   * no tienen historia para animar.
   */
  hasAll(t: number): boolean {
    return this.panes.every((p) => p.slots.length < 2 || nearestSlot(p.slots, t, MATCH_MS) !== null);
  }

  /** Espera (con tope) a que los paneles estén armados y con su lista de barridos bajada. */
  async prepared(maxMs = 8000) {
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs && this.panes.some((p) => !p.ready || (!p.fetchedAt && !p.status))) await new Promise((r) => setTimeout(r, 150));
  }

  /** ¿Cada panel tiene cargado el cuadro que muestra? */
  loaded(): boolean {
    return this.panes.every((p) => !p.current || !p.layers || p.layers.isLoaded(slotKey(p.current)));
  }

  /** Cambia cuando cambia lo que muestran los paneles. */
  stateKey(): string {
    return this.panes.map((p) => `${p.product}:${p.current ? slotKey(p.current) : ''}`).join(',');
  }

  /** Cruz en el punto tocado, en todos los paneles. */
  setProbe(pt: [number, number] | null) {
    this.probe = pt;
    for (const pane of this.panes) this.placeCross(pane);
  }

  private placeCross(pane: Pane) {
    if (!pane.map || !this.ml) return;
    if (!this.probe) {
      pane.cross?.remove();
      pane.cross = null;
      return;
    }
    if (!pane.cross) {
      const el = document.createElement('div');
      el.className = 'rpane-cross';
      pane.cross = new this.ml.Marker({ element: el });
    }
    pane.cross.setLngLat(this.probe).addTo(pane.map);
  }

  /** Cambio de tema o de mapa base: los paneles cambian de estilo y vuelven a poner el radar. */
  async restyle() {
    if (!this.panes.length) return;
    const { style, beforeId } = await this.host.basemap();
    for (const pane of this.panes) {
      const map = pane.map;
      if (!map) continue;
      pane.ready = false;
      map.setStyle(style, { diff: false });
      map.once('style.load', () => {
        pane.layers?.attach(beforeId);
        pane.hail?.attach(beforeId);
        pane.ready = true;
        pane.layers?.clear();
        this.showPane(pane);
      });
    }
  }

  /** Que los paneles sigan los cambios de opciones (paleta, filtro, alcance, opacidad). */
  update() {
    for (const pane of this.panes) this.showPane(pane);
  }
}

/** Escala chiquita del panel: el degradé de la paleta con los extremos. */
function miniScale(p: RadarProduct, pal: Palette, hours: 1 | 3 | 24): string {
  const [lo, hi] = productRange(p);
  // Lluvia y acumulado: escala logarítmica.
  const rain = p.derived?.kind === 'lluvia' || p.derived?.kind === 'acumulado';
  const N = 24;
  const grad = Array.from({ length: N + 1 }, (_, i) => {
    const v = rain ? lo * Math.pow(hi / lo, i / N) : lo + ((hi - lo) * i) / N;
    const c = colorAt(pal.stops, v * pal.scale);
    return `${c ? `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(2)})` : 'transparent'} ${(((rain ? logPos(v, lo, hi) : i / N)) * 100).toFixed(1)}%`;
  }).join(',');
  const f = (v: number) => (Math.abs(v) < 10 && !Number.isInteger(v) ? v.toLocaleString('es-AR', { maximumFractionDigits: 1 }) : String(Math.round(v)));
  const unit = p.derived?.kind === 'granizo' ? 'dB' : p.derived?.kind === 'acumulado' ? `mm · ${hours} h` : p.unit;
  return `<span class="rpane-scale"><i style="background:linear-gradient(90deg,${grad})"></i><span>${f(lo)}</span><span>${f(hi)} ${unit}</span></span>`;
}
