/**
 * Nubes del satélite GOES-19: de día el canal visible (como en una foto), de noche el infrarrojo (por temperatura del
 * tope); también los topes fríos en colores o el vapor de agua. Una fuente raster por imagen (cada 10 min), debajo de la
 * lluvia. En tema claro las nubes van en gris pizarra (blancas no se verían). Se muestra la imagen del momento de la
 * barra de tiempo (la última que empezó antes o hasta 5 min después). Para animar no se recargan teselas: las imágenes
 * quedan cargadas y se cambia la opacidad.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { FOTO_ZMAX, IR_STOPS, irWord, SAT_REGION, SAT_ZMAX, type SatFrame } from '../../shared/satelite.ts';

import { liviano } from '../map/fluidez.ts';
import { Fluir, movimientoEntre } from './fluir.ts';
import { cuadroDe } from '../../shared/historia.ts';
import { historia, pedirCuadros } from './cuadros-sat.ts';
import { ventana } from './logic.ts';
import { paletteGradient } from './paleta-ui.ts';
import { ESCALA, posEscala, type Palette } from './paletas.ts';
import { lutNoche, lutTemp } from './pintar.ts';
import { prepararVariante } from './pintor.ts';
import type { NubesId as SatStyle } from './productos.ts';

export type { SatStyle };

/** Deja lista la tabla de colores de una vista del satélite y devuelve su variante. Con más zoom, el doble de puntos. */
export function varianteSat(style: SatStyle, pal: Palette, version: number): string {
  const claro = document.documentElement.dataset.theme === 'claro', t = claro ? 'c' : 'o';
  if (style === 'foto') return prepararVariante(`foto.${t}`, claro ? 'fotoc' : 'foto', () => lutNoche(claro));
  const k = `${style}.${pal.id}.${version}.${t}`;
  if (style === 'combo') return prepararVariante(k, 'combo', () => lutTemp(pal, false));
  return prepararVariante(k, 'temp2', () => lutTemp(pal, claro));
}


/** Las nubes van debajo de los bordes de los avisos (y de la lluvia, que se pone después). */
const ABOVE = ['nb-alert-line'];
const REFRESH_MS = 120_000;
const ANCHOR = 'nb-sat-anchor';
/** Lo que va debajo de las nubes (el ambiente de «Severo»). */
export const FONDO = 'nb-fondo-anchor';
const src = (id: string) => `nb-sat-${id}`;
const FLUIR = 'nb-satf';
/** Imágenes cargadas a la vez: con las 24 h (48) no entran en la memoria de un celular; se van cargando las que siguen. */
const maxCargadas = () => (liviano() ? 12 : 24);

export class SatLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private frames: SatFrame[] = [];
  private shown = new Set<string>();
  private visibleId: string | null = null;
  private visible = false;
  private quieta = false;
  /** Mientras se pasa de una imagen a la otra la dibuja esta capa, y las dos fuentes quedan transparentes. */
  private fluir: Fluir | null = null;
  private fluyendo = false;
  private time: number | null = null;
  /** Las horas de la barra de tiempo (la animación): solo se bajan esas imágenes. */
  private horas: number[] = [];
  private hv = historia.v;
  private lastFetch = 0;
  private fetching: Promise<void> | null = null;
  /** Tema y visible con que se armó cada fuente: si cambian, se rehace. */
  private keyOf = new Map<string, string>();
  /** Las otras imágenes (para animar) se piden unos segundos después de la que se ve: primero lo importante. */
  private warm = false;
  private warmTimer: ReturnType<typeof setTimeout> | null = null;
  error: string | null = null;
  /** «color» (infrarrojo), «foto» (visible de día, infrarrojo de noche), «combo» (las dos) o «vapor» (canal 9). */
  style: SatStyle = 'color';
  /** Tabla de colores (varianteSat). */
  private pal = '';
  private opacity = 0.9;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if (this.visible && !document.hidden) void this.load();
    }, REFRESH_MS);
  }

  /** Marca dónde va (debajo de la lluvia). Después de un cambio de estilo las capas se pierden: se vuelven a poner. */
  attach(fallbackBeforeId: string | undefined) {
    this.shown.clear();
    this.keyOf.clear();
    this.visibleId = null;
    if (!this.map.getLayer(ANCHOR)) {
      const before = ABOVE.find((l) => this.map.getLayer(l)) ?? fallbackBeforeId;
      this.map.addLayer({ id: ANCHOR, type: 'background', layout: { visibility: 'none' }, paint: { 'background-opacity': 0 } }, before);
      this.map.addLayer({ id: FONDO, type: 'background', layout: { visibility: 'none' }, paint: { 'background-opacity': 0 } }, ANCHOR);
    }
    this.fluyendo = false;
    if (!this.map.getLayer(FLUIR)) this.map.addLayer((this.fluir = new Fluir(this.map, FLUIR)), ANCHOR);
    this.sync();
  }

  /** Prender o apagar; `t`: hora del cuadro que se mira (null = lo último). */
  show(on: boolean, t: number | null, horas: number[] = this.horas, style: SatStyle = this.style, pal = this.pal, opacity = this.opacity) {
    const otraOpacidad = opacity !== this.opacity;
    this.opacity = opacity;
    // Al cambiar de vista o de colores, primero la imagen que se mira; las demás (para animar) después.
    if ((pal !== this.pal || style !== this.style)) {
      if (this.warmTimer) clearTimeout(this.warmTimer);
      this.warmTimer = null;
      this.warm = false;
    }
    this.pal = pal;
    const toVapor = style === 'vapor' && this.style !== 'vapor';
    this.style = style;
    // El vapor de agua el servidor lo baja recién cuando alguien lo pide.
    if (on && toVapor) {
      this.lastFetch = 0;
      this.fetching = null;
    }
    this.visible = on;
    this.time = t;
    this.horas = horas;
    if (on && (Date.now() - this.lastFetch > REFRESH_MS || this.hv !== historia.v)) void this.load();
    this.sync();
    if (otraOpacidad && this.visibleId && this.map.getLayer(src(this.visibleId))) this.map.setPaintProperty(src(this.visibleId), 'raster-opacity', this.op);
  }

  /**
   * Pasar de la imagen de una hora a la de otra (`f` de 0 a 1); null: la imagen real, quieta. false: no hay con qué (alguna
   * no está cargada o es la misma) y queda la que está.
   */
  entre(p: { de: number; a: number; f: number } | null): boolean {
    const x = p && this.visible ? this.current(p.de) : null, y = p && this.visible ? this.current(p.a) : null;
    const si = !!p && !!x && !!y && x !== y && this.shown.has(x.id) && this.shown.has(y.id);
    this.fluir?.poner(si ? { a: src(x.id), b: src(y.id), f: p.f, op: this.opacity, mov: movimientoEntre(Date.parse(x.time), Date.parse(y.time)) ?? null } : null);
    if (si !== this.fluyendo) {
      this.fluyendo = si;
      if (this.visibleId && this.map.getLayer(src(this.visibleId))) this.map.setPaintProperty(src(this.visibleId), 'raster-opacity', this.op);
    }
    return si;
  }
  /** ¿Ya se sabe cómo se movieron las nubes entre esas dos horas? (Si no se puede saber, también es «sí».) */
  movListo(de: number, a: number): boolean {
    const x = this.visible ? this.current(de) : null, y = this.visible ? this.current(a) : null;
    return !x || !y || x === y || movimientoEntre(Date.parse(x.time), Date.parse(y.time)) !== undefined;
  }
  private get op() {
    return this.fluyendo ? 0 : this.opacity;
  }

  /** Para animar: bajar ya todas las imágenes de la barra, sin esperar. */
  calentar() {
    if (this.warm || !this.visible) return;
    if (this.warmTimer) clearTimeout(this.warmTimer);
    this.warmTimer = null;
    this.warm = true;
    this.sync();
  }

  /** ¿La imagen de esa hora ya está entera en pantalla? (Si no hay ninguna de esa hora no hay nada que esperar.) */
  listo(t: number): boolean {
    if (!this.visible) return true;
    const f = this.current(t);
    return !f || (this.shown.has(f.id) && this.map.isSourceLoaded(src(f.id)));
  }

  /** Mientras se mueve el mapa las imágenes que no se ven no bajan ni acomodan teselas: solo trabaja la que se ve. */
  congelar(si: boolean) {
    if (si === this.quieta) return;
    this.quieta = si;
    this.ocultas(this.visibleId);
  }
  private ocultas(menos: string | null) {
    for (const id of this.shown) if (this.map.getLayer(src(id))) this.map.setLayoutProperty(src(id), 'visibility', this.quieta && id !== menos ? 'none' : 'visible');
  }

  /** Espera a tener la lista de imágenes de toda la barra (al alargarla se pide de nuevo). */
  async lista() {
    for (let i = 0; i < 3 && this.visible && (this.fetching || this.hv !== historia.v); i++) await this.load();
  }

  /** Las horas de las imágenes que hay (para la barra de tiempo si falta la lluvia). */
  times(): number[] {
    return this.frames.map((f) => Date.parse(f.time));
  }

  /** La imagen que corresponde a la hora pedida (null: no hay imágenes tan viejas). */
  current(t = this.time): SatFrame | null {
    // Vapor de agua: solo las imágenes que ya lo tienen (la última hora).
    const fs = this.vapor() ? this.frames.filter((f) => f.wv) : this.frames;
    return cuadroDe(fs, t);
  }

  /** Para animar: las imágenes de las horas de la barra (si son muchas, la que se ve y las que siguen). */
  private cargar(cur: SatFrame | null): SatFrame[] {
    const xs = [...new Set([...this.horas.map((t) => this.current(t)), cur])].filter((f) => f !== null).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    return ventana(xs, cur ? xs.indexOf(cur) : xs.length - 1, maxCargadas(), true);
  }

  private vapor(): boolean {
    return this.style === 'vapor';
  }

  private load(): Promise<void> {
    this.fetching ??= (async () => {
      this.lastFetch = Date.now();
      this.hv = historia.v;
      try {
        const j = await pedirCuadros(this.vapor());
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
    })().finally(() => {
      this.fetching = null;
      // Cambió hasta dónde llega la barra mientras se pedía.
      if (this.visible && this.hv !== historia.v) void this.load();
    });
    return this.fetching;
  }

  private sync() {
    if (!this.map.getLayer(ANCHOR)) return;
    const cur = this.visible ? this.current() : null;
    const want = this.visible && this.warm ? this.cargar(cur) : cur ? [cur] : [];
    // Con la historia larga no se baja nada de más: recién al animar.
    // Tampoco en un equipo modesto.
    if (cur && !this.warm && !this.warmTimer && this.horas.length <= 40 && !liviano())
      this.warmTimer = setTimeout(() => {
        this.warm = true;
        this.sync();
      }, 4000);
    const vapor = this.vapor();
    const path = this.style === 'color' ? 'ir' : vapor ? 'wv' : 'foto';
    // `v=1` cuando ya hay visible: así no sale una tesela vieja del caché.
    const keyFor = (f: SatFrame) => `v=${path === 'foto' && f.vis ? 1 : 0}&k=${encodeURIComponent(this.pal)}`;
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
        tiles: [`nbval://satelite/teselas/${path}/${f.id}/{z}/{x}/{y}.png?${keyFor(f)}`],
        tileSize: 256,
        // Más zoom no agrega detalle: se amplían las mismas teselas (muchos menos pedidos).
        maxzoom: path === 'foto' ? FOTO_ZMAX : SAT_ZMAX,
        bounds: [SAT_REGION.w, SAT_REGION.s, SAT_REGION.e, SAT_REGION.n],
        attribution: vapor ? 'Vapor de agua: NOAA GOES-19' : 'Nubes: NOAA GOES-19',
      });
      this.map.addLayer({ id: src(f.id), type: 'raster', source: src(f.id), paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0, delay: 0 }, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, ANCHOR);
      this.shown.add(f.id);
      this.keyOf.set(f.id, keyFor(f));
    }
    const id = cur?.id ?? null;
    if (this.quieta) this.ocultas(id);
    if (id === this.visibleId) return;
    if (this.visibleId && this.map.getLayer(src(this.visibleId))) this.map.setPaintProperty(src(this.visibleId), 'raster-opacity', 0);
    if (id) this.map.setPaintProperty(src(id), 'raster-opacity', this.op);
    this.visibleId = id;
  }

}

/** Leyenda: la escala de la paleta elegida; la foto de día no necesita (de noche, los grises del infrarrojo). */
export function satLegendHtml(when: string, vis: boolean, style: SatStyle, pal: Palette): string {
  if (style !== 'foto') {
    const wv = style === 'vapor', { range, ticks } = ESCALA[pal.family];
    const pos = (c: number) => posEscala(pal.family, range, c) * 100;
    const title = wv ? 'Vapor de agua · °C' : 'Temperatura del tope · °C';
    const src = wv ? 'GOES-19 canal 9' : 'GOES-19 infrarrojo';
    const words = wv
      ? `<div class="rl-words"><span style="left:${pos(-14)}%">seco</span><span style="left:${pos(-72)}%;transform:translateX(-100%)">húmedo / nubes</span></div><div class="rl-words rl-static">Humedad en los niveles medios de la atmósfera, aunque no haya nubes. Sirve para ver frentes, ondas y la corriente en chorro.</div>`
      : `<div class="rl-words"><span style="left:${pos(4)}%">bajas</span><span style="left:${pos(-86)}%;transform:translateX(-100%)">muy altas, de tormenta</span></div>${style === 'combo' && !vis ? '<div class="rl-words rl-static">Sin foto a esta hora: se ve solo el infrarrojo.</div>' : ''}`;
    return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">${title} <span class="muted">(${src}${when ? ` · ${when}` : ''})</span></span></div><div class="rl-bar" style="background-image:${paletteGradient(pal, 64)}"></div><div class="rl-ticks">${ticks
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

export { irWord };
