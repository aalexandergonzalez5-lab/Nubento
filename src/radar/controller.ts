/**
 * Radar en el mapa: qué radares pedir según la vista, actualización periódica, animación,
 * barra de control, panel de opciones y leyenda.
 */
import type { IControl, Map as MlMap } from 'maplibre-gl';
import type { RadarFrame, RadarFramesResponse, RadarInfoResponse, RadarProduct } from '../../shared/radar.ts';
import type { SourceStatus } from '../../shared/warnings.ts';
import { esc } from '../ui/panel.ts';
import { ago, buildSlots, capSlots, dbzWords, hhmm, radarsInView, spaced, type Slot } from './logic.ts';
import { RadarLayers } from './layers.ts';
import { loadOptions, saveOptions, SPEED_MS, type RadarOptions } from './options.ts';

const REFRESH_MS = 120_000;
/** Tope de capas raster (radares × cuadros): cuida la memoria de los celulares. */
const MAX_LAYERS = 36;
const MAX_RADARS = 8;

export class RadarController {
  private map: MlMap;
  private getBeforeId: () => string | undefined;
  private onChange: () => void;
  private bar: HTMLElement;
  private dialog: HTMLElement;
  private legend = new RadarLegendControl();
  opts: RadarOptions = loadOptions();
  info: RadarInfoResponse | null = null;
  private layers: RadarLayers | null = null;
  private frames: RadarFrame[] = [];
  private slots: Slot[] = [];
  private index = 0;
  private playing = false;
  /** Una vez que se animó, se mantienen cargados todos los cuadros para volver a animar sin esperas. */
  private animated = false;
  private timer: number | undefined;
  private codes = '';
  private lastFetch = 0;
  private loading = false;
  error: string | null = null;
  status: SourceStatus | null = null;

  constructor(map: MlMap, getBeforeId: () => string | undefined, onChange: () => void) {
    this.map = map;
    this.getBeforeId = getBeforeId;
    this.onChange = onChange;
    this.bar = document.getElementById('radar-bar')!;
    this.dialog = document.getElementById('radar-opts')!;
    this.bindUi();
    map.addControl(this.legend, 'bottom-left');
    this.render();
  }

  async init() {
    this.loading = true;
    this.render();
    try {
      const r = await fetch('/api/radar');
      if (!r.ok) throw new Error(`el servidor respondió ${r.status}`);
      this.info = (await r.json()) as RadarInfoResponse;
      this.status = this.info.status;
      this.layers = new RadarLayers(this.map, this.info);
      this.layers.attach(this.getBeforeId());
      this.legend.update(this.info, this.product, this.opts);
    } catch (e) {
      this.error = `No se pudo cargar el radar (${(e as Error).message}).`;
      this.loading = false;
      this.render();
      return;
    }
    let t: number | undefined;
    this.map.on('moveend', () => {
      clearTimeout(t);
      t = window.setTimeout(() => void this.refresh(), 300);
    });
    setInterval(() => {
      if (!document.hidden) void this.refresh(true);
    }, REFRESH_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - this.lastFetch > REFRESH_MS) void this.refresh(true);
    });
    await this.refresh(true);
  }

  /** Tras un cambio de estilo del mapa (tema claro/oscuro) las capas se pierden: se vuelven a poner. */
  reattach() {
    if (!this.layers) return;
    this.layers.attach(this.getBeforeId());
    this.apply();
  }

  /** Producto elegido (si el servidor no lo ofrece, el primero). */
  get product(): RadarProduct | null {
    return this.info?.products.find((p) => p.id === this.opts.product) ?? this.info?.products[0] ?? null;
  }

  private viewBounds(): [number, number, number, number] {
    const b = this.map.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }

  async refresh(force = false) {
    const p = this.product;
    if (!this.info || !p || !this.opts.enabled) return;
    const radars = radarsInView(this.info.radars, this.viewBounds(), MAX_RADARS).sort().join(',');
    // La consulta incluye producto y filtro: si cambian, los cuadros anteriores ya no sirven.
    const codes = radars && `${radars}|${p.id}|${this.opts.filter ? 1 : 0}`;
    if (!force && codes === this.codes && Date.now() - this.lastFetch < REFRESH_MS) return;
    this.codes = codes;
    if (!codes) {
      this.frames = [];
      this.rebuild();
      return;
    }
    this.loading = true;
    this.render();
    try {
      const q = new URLSearchParams({ radares: radars, producto: p.id, filtro: this.opts.filter ? '1' : '0' });
      const r = await fetch(`/api/radar/cuadros?${q}`);
      if (!r.ok) throw new Error(`el servidor respondió ${r.status}`);
      const j = (await r.json()) as RadarFramesResponse;
      if (codes !== this.codes) return; // llegó tarde: el usuario ya se movió
      this.frames = j.frames;
      this.status = j.status;
      this.error = j.status.ok || j.frames.length ? null : (j.status.error ?? 'sin datos');
      this.lastFetch = Date.now();
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.loading = false;
    }
    this.rebuild();
    this.onChange();
  }

  private rebuild() {
    const wasLast = this.index >= this.slots.length - 1;
    this.slots = capSlots(buildSlots(this.frames, { minutes: this.opts.minutes }), MAX_LAYERS);
    if (wasLast || this.index >= this.slots.length) this.index = Math.max(0, this.slots.length - 1);
    this.apply();
  }

  private apply() {
    const p = this.product;
    if (!this.layers || !p) return this.render();
    const cur = this.slots[this.index];
    const keep = !this.opts.enabled ? [] : this.animated ? this.slots.flatMap((s) => s.frames) : (cur?.frames ?? []);
    const unique = [...new Map(keep.map((f) => [f.id, f])).values()];
    this.layers.sync(unique, new Set(cur?.frames.map((f) => f.id) ?? []), this.opts, p);
    this.layers.setCoverage(this.opts.enabled && this.opts.coverage, p.rangeKm);
    this.legend.update(this.info, p, this.opts);
    this.render();
  }

  // ---------- animación ----------
  private play() {
    if (this.slots.length < 2) return;
    this.playing = true;
    this.animated = true;
    if (this.index >= this.slots.length - 1) this.index = 0;
    this.apply();
    let hold = 0;
    const tick = () => {
      if (!this.playing) return;
      if (this.index >= this.slots.length - 1) {
        // Pausa en el último cuadro (el más reciente) antes de volver a empezar.
        if (++hold < 3) return void (this.timer = window.setTimeout(tick, SPEED_MS[this.opts.speed]));
        hold = 0;
        this.index = 0;
      } else this.index++;
      this.apply();
      this.timer = window.setTimeout(tick, SPEED_MS[this.opts.speed]);
    };
    this.timer = window.setTimeout(tick, SPEED_MS[this.opts.speed]);
  }

  private pause() {
    this.playing = false;
    clearTimeout(this.timer);
    this.render();
  }

  private setOption<K extends keyof RadarOptions>(k: K, v: RadarOptions[K]) {
    this.opts = { ...this.opts, [k]: v };
    saveOptions(this.opts);
    if (k === 'enabled' && !v) {
      this.pause();
      this.animated = false;
    }
    if (k === 'product' || k === 'filter') {
      // Otros barridos: se descartan los cuadros actuales y se piden los del producto nuevo.
      this.pause();
      this.animated = false;
      this.frames = [];
      this.slots = [];
      this.index = 0;
      this.apply();
      void this.refresh(true);
    } else if (k === 'minutes') this.rebuild();
    else if (k === 'enabled' && v) void this.refresh(true).then(() => this.apply());
    else this.apply();
    this.renderDialog();
    this.onChange();
  }

  // ---------- interfaz ----------
  private bindUi() {
    this.bar.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-r]')?.dataset.r;
      if (a === 'play') this.playing ? this.pause() : this.play();
      if (a === 'opts') this.openDialog(true);
      if (a === 'on') this.setOption('enabled', true);
    });
    this.bar.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.r !== 'seek') return;
      this.pause();
      this.animated = true;
      this.index = Number(el.value);
      this.apply();
    });
    this.dialog.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === this.dialog || t.closest('[data-r="close"]')) return this.openDialog(false);
      const seg = t.closest<HTMLButtonElement>('[data-seg]');
      if (seg) {
        const k = seg.dataset.seg as 'minutes' | 'speed' | 'product';
        if (String(this.opts[k]) !== seg.value) this.setOption(k, (k === 'minutes' ? Number(seg.value) : seg.value) as never);
      }
    });
    this.dialog.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      const k = el.name as keyof RadarOptions;
      if (el.type === 'checkbox') this.setOption(k, el.checked as never);
    });
    this.dialog.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.name === 'opacity') this.setOption('opacity', Number(el.value) / 100);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.dialog.hidden) this.openDialog(false);
    });
  }

  openDialog(open: boolean) {
    this.dialog.hidden = !open;
    if (open) {
      this.renderDialog();
      this.dialog.querySelector<HTMLElement>('[data-r="close"]')?.focus();
    }
  }

  /** Estructura de la barra: se arma una vez y después solo se actualiza (no se corta el arrastre del deslizador). */
  private skeleton(kind: 'on' | 'off') {
    if (this.bar.dataset.kind === kind) return;
    this.bar.dataset.kind = kind;
    const gear = `<button type="button" class="rbtn" data-r="opts" aria-label="Opciones del radar" title="Opciones del radar"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg></button>`;
    this.bar.className = kind === 'off' ? 'rbar off' : 'rbar';
    this.bar.innerHTML =
      kind === 'off'
        ? `<button type="button" class="rchip" data-r="on">Radar apagado · <strong>Activar</strong></button>${gear}`
        : `<button type="button" class="rbtn play" data-r="play"></button>
           <div class="rmain"><div class="rtext" aria-live="polite"></div>
           <input type="range" data-r="seek" min="0" max="0" value="0" aria-label="Momento del radar"></div>${gear}`;
  }

  private render() {
    if (!this.opts.enabled) return this.skeleton('off');
    this.skeleton('on');
    const sim = this.info?.simulation ? '<span class="sim">SIMULACIÓN</span>' : '';
    const cur = this.slots[this.index];
    let text: string;
    if (this.error && !cur) text = `<span class="warn">Radar no disponible</span><span class="muted"> · ${esc(this.error)}</span>`;
    else if (!this.info || (this.loading && !cur)) text = '<span class="muted">Cargando radar…</span>';
    else if (!this.codes) text = '<span class="muted">No hay radares que cubran esta zona</span>';
    else if (!cur || !cur.frames.length) text = '<span class="muted">Sin barridos recientes en esta zona</span>';
    else {
      const p = this.product!;
      const max = Math.max(...cur.frames.map((f) => f.max ?? -Infinity));
      const min = Math.min(...cur.frames.map((f) => f.min ?? Infinity));
      let hint = '';
      if (p.unit === 'dBZ' && Number.isFinite(max) && max >= 11) hint = ` · máx. ${Math.round(max)} dBZ`;
      if (p.unit === 'm/s' && Number.isFinite(max) && Number.isFinite(min)) hint = ` · hasta ${Math.round(Math.max(max, -min))} m/s`;
      const raw = p.filterable && !this.opts.filter ? ' · sin filtrar' : '';
      text = `<strong>${esc(p.short)} ${hhmm(cur.time)}</strong><span class="muted"> · ${ago(cur.time, Date.now())}${hint}${raw}</span>`;
    }
    const warn = this.error && cur ? ` <span class="warn" title="${esc(this.error)}">⚠</span>` : '';
    this.bar.querySelector('.rtext')!.innerHTML = sim + text + warn;

    const n = this.slots.length;
    const play = this.bar.querySelector<HTMLButtonElement>('.play')!;
    play.disabled = n < 2;
    play.setAttribute('aria-label', this.playing ? 'Pausar animación' : 'Animar los últimos minutos');
    play.innerHTML = this.playing
      ? '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l12-7.5z"/></svg>';
    const seek = this.bar.querySelector<HTMLInputElement>('[data-r="seek"]')!;
    seek.hidden = n < 2;
    seek.max = String(Math.max(0, n - 1));
    if (document.activeElement !== seek || this.playing) seek.value = String(this.index);
    seek.setAttribute('aria-valuetext', cur ? hhmm(cur.time) : '');
  }

  /** Selector de producto, su explicación y el filtro de ruido. */
  private productOptions(): string {
    const ps = this.info?.products ?? [];
    const p = this.product;
    if (!ps.length || !p) return '';
    const items = ps
      .map((x) => `<button type="button" data-seg="product" value="${x.id}" aria-pressed="${x.id === p.id}" title="${esc(x.name)}">${esc(x.short)}</button>`)
      .join('');
    const filterHelp = p.filterable
      ? 'Usa el filtro de WebMet: saca ecos de terreno, insectos y ruido. Apagado muestra el dato crudo, con todo eso.'
      : 'WebMet publica este producto solo sin filtrar.';
    return `
      <div class="opt col"><strong>Qué mostrar</strong>
        <div class="seg seg4" role="group" aria-label="Producto de radar">${items}</div>
        <p class="phelp"><strong>${esc(p.name)}.</strong> ${esc(p.help)}${p.note ? ` <span class="muted">${esc(p.note)}</span>` : ''}</p></div>
      <label class="opt"><span><strong>Filtrar ruido</strong><br><span class="muted">${filterHelp}</span></span>
      <input type="checkbox" class="switch" name="filter" ${this.opts.filter && p.filterable ? 'checked' : ''} ${p.filterable ? '' : 'disabled'}></label>`;
  }

  private renderDialog() {
    if (this.dialog.hidden) return;
    const o = this.opts;
    const sw = (name: keyof RadarOptions, label: string, help: string) => `
      <label class="opt"><span><strong>${label}</strong><br><span class="muted">${help}</span></span>
      <input type="checkbox" class="switch" name="${name}" ${o[name] ? 'checked' : ''}></label>`;
    const seg = (k: 'minutes' | 'speed' | 'product', items: [string, string][]) =>
      `<div class="seg" role="group">${items
        .map(([v, l]) => `<button type="button" data-seg="${k}" value="${v}" aria-pressed="${String(o[k]) === v}">${l}</button>`)
        .join('')}</div>`;
    const sim = this.info?.simulation
      ? '<p class="simnote"><strong>Modo simulación:</strong> las tormentas son inventadas para probar la interfaz. No son datos reales.</p>'
      : '';
    this.dialog.innerHTML = `
      <div class="sheet" role="document">
        <div class="sheet-head"><h2>Radar</h2><button type="button" class="link" data-r="close">Cerrar</button></div>
        ${sim}
        ${sw('enabled', 'Mostrar radar', 'Lo que observan los radares meteorológicos ahora.')}
        ${this.productOptions()}
        ${sw('hiRes', 'Hi-Res', 'Más detalle (~1 km por píxel en vez de ~2 km). Usa unas 4 veces más datos.')}
        ${sw('smooth', 'Suavizado', 'Bordes redondeados en vez de cuadraditos. Es solo visual: no agrega información.')}
        ${sw('coverage', 'Alcance de los radares', 'Dibuja hasta dónde ve cada radar. Fuera de esos círculos no hay dato de radar.')}
        <label class="opt col"><strong>Opacidad <span class="muted">${Math.round(o.opacity * 100)} %</span></strong>
          <input type="range" name="opacity" min="20" max="100" step="5" value="${Math.round(o.opacity * 100)}"></label>
        <div class="opt col"><strong>Animación</strong>${seg('minutes', [['30', '30 min'], ['60', '1 hora'], ['90', '1 h 30']])}</div>
        <div class="opt col"><strong>Velocidad</strong>${seg('speed', [['lenta', 'Lenta'], ['normal', 'Normal'], ['rapida', 'Rápida']])}</div>
        <p class="muted small">El radar muestra lo que ya está pasando, no un pronóstico. Las palabras de la escala son
        orientativas: el radar mide reflectividad, velocidad y forma de los ecos, no milímetros de lluvia.
        Fuente: ${this.info ? this.info.attribution : 'WebMet · OHMC'}.</p>
      </div>`;
  }
}

/** Leyenda del radar: escala de colores real de las teselas del producto elegido, con palabras orientativas. */
class RadarLegendControl implements IControl {
  private el = document.createElement('div');
  onAdd() {
    this.el.className = 'maplibregl-ctrl legend rlegend';
    this.el.hidden = true;
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
  update(info: RadarInfoResponse | null, p: RadarProduct | null, o: RadarOptions) {
    const l = p?.legend;
    this.el.hidden = !o.enabled || !l;
    if (!l || !p || !o.enabled) return;
    // Con el filtro, por debajo de cierto valor no hay dato (p. ej. 10 dBZ): la escala arranca ahí.
    const lo = o.filter && p.filterable && p.filteredFrom !== null ? p.filteredFrom : l.vmin;
    const hi = l.vmax;
    const color = (v: number) => l.colors[Math.round(((v - l.vmin) / (l.vmax - l.vmin)) * (l.colors.length - 1))];
    const stops = Array.from({ length: 25 }, (_, i) => lo + ((hi - lo) * i) / 24);
    const grad = stops.map((d, i) => `${color(d)} ${((i / 24) * 100).toFixed(1)}%`).join(',');
    // Los textos en los extremos se alinean hacia adentro para que no se corten.
    const pos = (d: number) => {
      const x = ((d - lo) / (hi - lo)) * 100;
      return `${x.toFixed(1)}%${x < 6 ? ';transform:none' : x > 94 ? ';transform:translateX(-100%)' : ''}`;
    };
    const inRange = (v: number) => v >= lo && v <= hi;
    const raw = p.filterable && !o.filter ? ' · sin filtrar' : '';
    const words = spaced(p.words.filter((w) => inRange(w.at)), (w) => ((w.at - lo) / (hi - lo)) * 100, (w) => w.text.length);
    const ticks = spaced(p.ticks.filter(inRange), (d) => ((d - lo) / (hi - lo)) * 100, (d) => String(d).length);
    this.el.innerHTML = `
      <div class="rl-title">${esc(p.short)} · ${esc(p.unit)}${raw}${info?.simulation ? ' · <span class="sim">SIMULACIÓN</span>' : ''}</div>
      <div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div>
      <div class="rl-ticks">${ticks.map((d) => `<span style="left:${pos(d)}">${d}</span>`).join('')}</div>
      <div class="rl-words">${words
        .map((w) => `<span style="left:${pos(w.at)}"${p.unit === 'dBZ' ? ` title="${dbzWords(w.at)}"` : ''}>${esc(w.text)}</span>`)
        .join('')}</div>`;
    this.el.setAttribute(
      'aria-label',
      `Escala de ${p.name}, de ${lo} a ${hi} ${p.unit}: ${words.map((w) => `${w.text} cerca de ${w.at}`).join(', ')}`,
    );
  }
}
