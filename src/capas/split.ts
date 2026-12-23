/**
 * Pantalla dividida: hasta 4 paneles con distintas vistas de la misma tormenta. El panel 1 es el mapa principal (con
 * todo: avisos, seguimiento, rayos, leyenda); los paneles 2 a 4 son mapas livianos que solo muestran lo suyo (lluvia,
 * acumulado, nubes, temperatura o vapor).
 *
 * Todo va sincronizado: mover o hacer zoom en cualquiera mueve a todos, la hora es la del cuadro del principal y el
 * punto tocado se marca en todos con una cruz.
 */
import { densidad } from '../map/fluidez.ts';
import type { Map as MlMap, Marker } from 'maplibre-gl';
import type { PreparedStyle } from '../map/basemaps.ts';
import { cambiarFondo } from '../map/cambiar.ts';
import type { RainFrame, RainFramesResponse } from '../../shared/lluvia.ts';
import { LluviaLayer } from './lluvia-layer.ts';
import { cercano, cuadrosDe, hhmm, ventana, type Cuadro } from './logic.ts';
import type { Opciones } from './options.ts';
import { paletteGradient } from './paleta-ui.ts';
import { ESCALA, familyOf, type Palette } from './paletas.ts';
import { selectedPalette } from './paletas-store.ts';
import { PeligroLayer } from './peligro-layer.ts';
import { PEL_COLORS, ALT_STOPS, type PeligroId } from '../../shared/peligros.ts';
import type { SatStormsResponse } from '../../shared/tormentas-sat.ts';
import { esLluvia, esPeligro, fmtMm, nombreDe, rainId, VISTAS, type NubesId, type VistaId } from './productos.ts';
import { SatLayer } from './satelite-layer.ts';
import { TrayectoriasLayer, type Trayecto } from './trayectorias-layer.ts';

export type SplitCount = 1 | 2 | 4;

export interface SplitHost {
  opts(): Opciones;
  /** Deja lista la paleta de ese producto y devuelve su variante (para las teselas). */
  variante(p: VistaId): string;
  basemap(): Promise<PreparedStyle>;
  /** Se tocó un punto en un panel: lo mismo que tocar el mapa principal. */
  pick(lng: number, lat: number): void;
  /** Se armó (o cambió de estilo) el mapa de un panel, o se va a cerrar: para el modo análisis. */
  dibujo(map: MlMap, si: boolean): void;
  /** Qué muestra el mapa principal y a qué hora (para su etiqueta). */
  main(): { vista: VistaId; time: number | null };
  /** Las tormentas de la hora que se mira (para los paneles de «Severo»). */
  storms(): SatStormsResponse | null;
}

/** A más de esto, la imagen de un panel no es "de la misma hora" que la principal. */
const MATCH_MS = 15 * 60_000;
const REFRESH_MS = 120_000;
const MAX_LAYERS = 24;

class Pane {
  el = document.createElement('div');
  map: MlMap | null = null;
  fondo: PreparedStyle | null = null;
  lluvia: LluviaLayer | null = null;
  sat: SatLayer | null = null;
  peligro: PeligroLayer | null = null;
  caminos: TrayectoriasLayer | null = null;
  cross: Marker | null = null;
  vista: VistaId;
  cuadros: Cuadro[] = [];
  key = '';
  fetchedAt = 0;
  cur: Cuadro | null = null;
  ready = false;
  status = '';

  constructor(vista: VistaId) {
    this.vista = vista;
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
  private horas: number[] = [];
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

  /** Cantidad de paneles y qué muestran los paneles 2 a 4. */
  async setLayout(n: SplitCount, vistas: VistaId[]) {
    const want = n === 1 ? 0 : n - 1;
    if (n !== this.count) {
      this.count = n;
      document.documentElement.dataset.split = String(n);
      while (this.panes.length > want) this.destroy(this.panes.pop()!);
      // El mapa principal cambia de tamaño con el CSS: hay que avisarle.
      requestAnimationFrame(() => {
        this.main.stop();
        this.main.resize();
        // El margen que dejó un viaje al lugar correría el mapa principal respecto de los paneles.
        if (n > 1) this.main.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
        this.follow(this.main);
        // Las fuentes quedan en el botón (i): desplegadas no dejan ver el panel.
        if (n > 1) setTimeout(() => this.main.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 300);
      });
    }
    for (let i = 0; i < want; i++) {
      const pane = this.panes[i];
      if (!pane) {
        const nuevo = new Pane(vistas[i]);
        this.panes.push(nuevo);
        await this.create(nuevo, i + 2);
      } else if (pane.vista !== vistas[i]) {
        pane.vista = vistas[i];
        pane.cuadros = [];
        pane.key = pane.status = '';
        pane.fetchedAt = 0;
        this.showPane(pane);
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
    const fondo = (pane.fondo = await this.host.basemap()), { style, beforeId } = fondo;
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
      pixelRatio: Math.min(densidad(), 1.5),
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
    map.once('style.load', () => {
      pane.sat = new SatLayer(map, () => this.showPane(pane));
      pane.sat.attach(beforeId);
      pane.lluvia = new LluviaLayer(map);
      pane.lluvia.attach(beforeId);
      pane.peligro = new PeligroLayer(map, true);
      pane.peligro.attach(beforeId);
      pane.caminos = new TrayectoriasLayer(map);
      pane.caminos.attach(beforeId);
      this.ponerCaminos(pane);
      this.host.dibujo(map, true);
      pane.ready = true;
      this.placeCross(pane);
      this.showPane(pane);
    });
    this.renderChip(pane);
  }

  private caminos: { tracks: Trayecto[]; on: boolean } = { tracks: [], on: false };
  /** El seguimiento de tormentas también va en los demás paneles. */
  setDesfase(min: number) {
    for (const p of this.panes) p.caminos?.setDesfase(min);
  }
  setAnimando(si: boolean) {
    for (const p of this.panes) p.caminos?.setAnimando(si);
  }

  setTracks(tracks: Trayecto[], on: boolean) {
    this.caminos = { tracks, on };
    for (const pane of this.panes) this.ponerCaminos(pane);
  }
  private ponerCaminos(pane: Pane) {
    const o = this.host.opts();
    pane.caminos?.setStyle(o.nowcastStyle, o.nowcastEtiqueta);
    pane.caminos?.setTracks(this.caminos.tracks);
    pane.caminos?.setVisible(this.caminos.on);
  }

  private destroy(pane: Pane) {
    pane.sat?.show(false, null);
    pane.peligro?.soltar();
    if (pane.map) this.host.dibujo(pane.map, false);
    pane.map?.remove();
    pane.map = null;
    pane.ready = false;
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

  /** Pide las imágenes de lluvia de cada panel (las nubes se piden solas). */
  async refresh(force = false) {
    if (!this.active) return;
    const o = this.host.opts();
    await Promise.all(
      this.panes.map(async (pane) => {
        const v = pane.vista;
        if (!esLluvia(v)) return;
        const key = `${rainId(v, o.acumHoras)}|${o.minutes}`;
        if (!force && key === pane.key && Date.now() - pane.fetchedAt < REFRESH_MS) return;
        pane.key = key;
        try {
          const r = await fetch(`/api/lluvia/cuadros?producto=${rainId(v, o.acumHoras)}&min=${o.minutes}`);
          if (!r.ok) throw new Error(String(r.status));
          const j = (await r.json()) as RainFramesResponse;
          if (key !== pane.key || v !== pane.vista) return;
          pane.fetchedAt = Date.now();
          pane.status = j.frames.length ? '' : 'sin datos';
          pane.cuadros = cuadrosDe(j.frames, o.minutes);
        } catch {
          pane.status = 'no se pudo cargar';
        }
        this.showPane(pane);
      }),
    );
  }

  /** Hora del cuadro del principal (null: lo último), las horas de la barra y si se está animando. */
  setTime(t: number | null, horas: number[], keepAll: boolean) {
    this.time = t;
    this.horas = horas;
    this.keepAll = keepAll;
    this.renderMainChip();
    for (const pane of this.panes) this.showPane(pane);
  }

  private showPane(pane: Pane) {
    if (!pane.ready || !pane.lluvia || !pane.sat) return;
    const o = this.host.opts(), v = pane.vista, pel: PeligroId | null = esPeligro(v) ? v : null;
    pane.peligro?.show(pel, pel && this.host.storms());
    if (esLluvia(v)) {
      pane.sat.show(false, null);
      const l = pane.cuadros, last = l.at(-1);
      // Un acumulado es una sola imagen: se ve siempre.
      pane.cur = l.length < 2 || this.time === null ? (last ?? null) : cercano(l, this.time, MATCH_MS);
      const keep = this.keepAll && l.length > 1 ? ventana(l, pane.cur ? l.indexOf(pane.cur) : l.length - 1, MAX_LAYERS, true) : pane.cur ? [pane.cur] : [];
      pane.lluvia.sync(keep.map((c) => c.f!), pane.cur?.f ?? null, o, rainId(v, o.acumHoras), this.host.variante(v));
    } else {
      pane.lluvia.clear();
      pane.sat.show(true, this.time, this.keepAll ? this.horas : [], pel ? o.satEstilo : (v as NubesId), this.host.variante(pel ? o.satEstilo : v), o.satOpacity);
      if (this.keepAll) pane.sat.calentar();
      const f = pane.sat.current();
      pane.cur = f ? { time: Date.parse(f.time), f: null } : null;
      pane.status = pane.sat.error ? 'sin datos' : '';
    }
    this.renderChip(pane);
  }

  /** Etiqueta del panel: selector, hora de la imagen y escala mínima. */
  private renderChip(pane: Pane) {
    const chip = pane.el.querySelector<HTMLElement>('.rpane-chip');
    if (!chip) return;
    const when = pane.cur ? hhmm(pane.cur.time) : pane.status || (pane.cuadros.length ? 'sin dato a esta hora' : 'cargando…');
    this.fillChip(chip, Number(pane.el.dataset.n), pane.vista, when);
  }

  private renderMainChip() {
    if (!this.active) return;
    const m = this.host.main();
    this.fillChip(this.mainChip, 1, m.vista, m.time === null ? '' : hhmm(m.time));
  }

  private paleta(v: VistaId): Palette | null {
    return v !== 'foto' && !esPeligro(v) ? selectedPalette(familyOf(v), this.host.opts().palettes[familyOf(v)]) : null;
  }

  private fillChip(chip: HTMLElement, n: number, vista: VistaId, when: string) {
    const h = this.host.opts().acumHoras, pal = this.paleta(vista);
    // Durante la animación solo cambia la hora: no se rearma el selector (perdería el foco).
    const key = `${vista}|${pal?.id}|${h}`;
    if (chip.dataset.key === key) {
      const t = chip.querySelector('.rpane-t');
      if (t && t.textContent !== when) t.textContent = when;
      return;
    }
    chip.dataset.key = key;
    chip.innerHTML = `<label class="rpane-sel"><span class="sr-only">Qué muestra el panel ${n}</span><select>${VISTAS.map((x) => `<option value="${x}"${x === vista ? ' selected' : ''}>${nombreDe(x).short}</option>`).join('')}</select></label><span class="rpane-t">${when}</span>${pal ? miniScale(vista, pal, h) : esPeligro(vista) ? clave(vista) : ''}`;
    chip.querySelector('select')!.onchange = (e) =>
      document.dispatchEvent(new CustomEvent('nb-split-vista', { detail: { pane: n - 2, vista: (e.target as HTMLSelectElement).value as VistaId } }));
  }

  /** Para guardar imagen/animación: el mapa de cada panel (2 a 4), qué muestra, su paleta y la hora. */
  captureList(): { map: MlMap; vista: VistaId; pal: Palette | null; time: number | null }[] {
    return this.panes.flatMap((p) => (p.map ? [{ map: p.map, vista: p.vista, pal: this.paleta(p.vista), time: p.cur?.time ?? null }] : []));
  }

  /** ¿Todos los paneles de lluvia tienen imagen de esa hora? Los acumulados son una sola: no tienen historia para animar. */
  hasAll(t: number): boolean {
    return this.panes.every((p) => p.cuadros.length < 2 || cercano(p.cuadros, t, MATCH_MS) !== null);
  }

  /** Espera (con tope) a que los paneles estén armados y con su lista de imágenes. */
  async prepared(maxMs = 8000) {
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs && this.panes.some((p) => !p.ready || (!p.cur && !p.status))) await new Promise((r) => setTimeout(r, 150));
  }

  /** ¿Cada panel ya tiene la imagen de esa hora? (para no pasar de cuadro antes de tiempo) */
  listo(t: number): boolean {
    return this.panes.every((p) => {
      if (!p.ready) return false;
      if (!esLluvia(p.vista)) return p.sat!.listo(t);
      const c = p.cuadros.length > 1 ? cercano(p.cuadros, t, MATCH_MS) : null;
      return !c || p.lluvia!.isLoaded(c.f);
    });
  }

  /** Pasar de una hora a la otra en los paneles de satélite y lluvia (`f` de 0 a 1); null: cada uno con su imagen quieta. */
  entre(x: { de: number; a: number; f: number } | null): boolean {
    let algo = false;
    for (const p of this.panes) {
      if (!p.ready) continue;
      const cua = (t: number) => (p.cuadros.length > 1 ? (cercano(p.cuadros, t, MATCH_MS)?.f ?? null) : null);
      algo = (esLluvia(p.vista) ? p.lluvia!.entre(x && { de: cua(x.de), a: cua(x.a), f: x.f }) : p.sat!.entre(x)) || algo;
    }
    return algo;
  }

  /** ¿Cada panel tiene cargado lo que muestra? */
  loaded(): boolean {
    return this.panes.every((p) => !p.cur || (p.cur.f ? (p.lluvia?.isLoaded(p.cur.f as RainFrame) ?? true) : (p.map?.areTilesLoaded() ?? true)));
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

  /** Cambio de tema o de mapa base: los paneles cambian de estilo y vuelven a poner sus capas. */
  async restyle(soloFondo = false) {
    if (!this.panes.length) return;
    const fondo = await this.host.basemap(), { style, beforeId } = fondo;
    for (const pane of this.panes) {
      const map = pane.map;
      if (!map) continue;
      const viejo = pane.fondo;
      pane.fondo = fondo;
      if (soloFondo && pane.ready && viejo && cambiarFondo(map, viejo, fondo)) continue;
      pane.ready = false;
      map.setStyle(style, { diff: false });
      map.once('style.load', () => {
        pane.sat?.attach(beforeId);
        pane.lluvia?.attach(beforeId);
        pane.peligro?.attach(beforeId);
        pane.caminos?.attach(beforeId);
        this.host.dibujo(map, true);
        pane.ready = true;
        this.showPane(pane);
      });
    }
  }
}

/** Los colores de un peligro, de menos a más. */
const clave = (q: PeligroId) => {
  const cs = q === 'altura' ? ALT_STOPS.map(([, c]) => c) : PEL_COLORS.slice(1), [a, b] = q === 'altura' ? ['8', '18 km'] : ['baja', 'alta'];
  return `<span class="rpane-scale"><i style="background-image:linear-gradient(90deg,${cs.map((c, i) => `${c} ${(i / cs.length) * 100}% ${((i + 1) / cs.length) * 100}%`).join()})"></i><span>${a}</span><span>${b}</span></span>`;
};

/** Escala chiquita del panel: el degradé de la paleta con los extremos. */
function miniScale(v: VistaId, pal: Palette, hours: number): string {
  const { range: [lo, hi], unit } = ESCALA[pal.family], f = (x: number) => (esLluvia(v) ? fmtMm(x) : String(x));
  return `<span class="rpane-scale"><i style="background-image:${paletteGradient(pal, 24)}"></i><span>${f(lo)}</span><span>${f(hi)} ${unit}${v === 'acumulado' ? ` · ${hours} h` : ''}</span></span>`;
}
