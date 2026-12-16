/**
 * Radar en el mapa: qué radares pedir según la vista, actualización periódica, animación,
 * barra de control, panel de opciones y leyenda.
 */
import type { IControl, Map as MlMap } from 'maplibre-gl';
import type { RadarFrame, RadarFramesResponse, RadarInfoResponse } from '../../shared/radar.ts';
import type { SourceStatus } from '../../shared/warnings.ts';
import { esc } from '../ui/panel.ts';
import { ago, buildSlots, capSlots, dbzWords, hhmm, radarsInView, type Slot } from './logic.ts';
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
      this.legend.update(this.info, this.opts.enabled);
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

  private viewBounds(): [number, number, number, number] {
    const b = this.map.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }

  async refresh(force = false) {
    if (!this.info || !this.opts.enabled) return;
    const codes = radarsInView(this.info.radars, this.viewBounds(), MAX_RADARS).sort().join(',');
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
      const r = await fetch(`/api/radar/cuadros?radares=${encodeURIComponent(codes)}`);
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
    if (!this.layers) return this.render();
    const cur = this.slots[this.index];
    const keep = !this.opts.enabled ? [] : this.animated ? this.slots.flatMap((s) => s.frames) : (cur?.frames ?? []);
    const unique = [...new Map(keep.map((f) => [f.id, f])).values()];
    this.layers.sync(unique, new Set(cur?.frames.map((f) => f.id) ?? []), this.opts);
    this.layers.setCoverage(this.opts.enabled && this.opts.coverage);
    this.legend.update(this.info, this.opts.enabled);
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
    if (k === 'minutes') this.rebuild();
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
        const k = seg.dataset.seg as 'minutes' | 'speed';
        this.setOption(k, (k === 'minutes' ? Number(seg.value) : seg.value) as never);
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
      const max = Math.max(...cur.frames.map((f) => f.dbzMax ?? -Infinity));
      const hint = Number.isFinite(max) && max >= 11 ? ` · máx. ${Math.round(max)} dBZ` : '';
      text = `<strong>Radar ${hhmm(cur.time)}</strong><span class="muted"> · ${ago(cur.time, Date.now())}${hint}</span>`;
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

  private renderDialog() {
    if (this.dialog.hidden) return;
    const o = this.opts;
    const sw = (name: keyof RadarOptions, label: string, help: string) => `
      <label class="opt"><span><strong>${label}</strong><br><span class="muted">${help}</span></span>
      <input type="checkbox" class="switch" name="${name}" ${o[name] ? 'checked' : ''}></label>`;
    const seg = (k: 'minutes' | 'speed', items: [string, string][]) =>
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
        ${sw('enabled', 'Mostrar radar', 'Reflectividad observada por los radares (dBZ).')}
        ${sw('hiRes', 'Hi-Res', 'Más detalle (~1 km por píxel en vez de ~2 km). Usa unas 4 veces más datos.')}
        ${sw('smooth', 'Suavizado', 'Bordes redondeados en vez de cuadraditos. Es solo visual: no agrega información.')}
        ${sw('coverage', 'Alcance de los radares', 'Dibuja hasta dónde ve cada radar. Fuera de esos círculos no hay dato de radar.')}
        <label class="opt col"><strong>Opacidad <span class="muted">${Math.round(o.opacity * 100)} %</span></strong>
          <input type="range" name="opacity" min="20" max="100" step="5" value="${Math.round(o.opacity * 100)}"></label>
        <div class="opt col"><strong>Animación</strong>${seg('minutes', [['30', '30 min'], ['60', '1 hora'], ['90', '1 h 30']])}</div>
        <div class="opt col"><strong>Velocidad</strong>${seg('speed', [['lenta', 'Lenta'], ['normal', 'Normal'], ['rapida', 'Rápida']])}</div>
        <p class="muted small">El radar muestra lo que ya está pasando (lluvia detectada), no un pronóstico. La intensidad en
        palabras es orientativa: el radar mide reflectividad, no milímetros de lluvia. Fuente: ${this.info ? this.info.attribution : 'WebMet · OHMC'}.</p>
      </div>`;
  }
}

/** Leyenda del radar: escala de colores real de las teselas, con la intensidad en palabras. */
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
  update(info: RadarInfoResponse | null, enabled: boolean) {
    const l = info?.legend;
    this.el.hidden = !enabled || !l;
    if (!l || !enabled) return;
    const lo = 10;
    const hi = l.vmax;
    const color = (dbz: number) => l.colors[Math.round(((dbz - l.vmin) / (l.vmax - l.vmin)) * (l.colors.length - 1))];
    const stops = Array.from({ length: 13 }, (_, i) => lo + ((hi - lo) * i) / 12);
    const grad = stops.map((d, i) => `${color(d)} ${((i / 12) * 100).toFixed(1)}%`).join(',');
    const pos = (d: number) => (((d - lo) / (hi - lo)) * 100).toFixed(1);
    const words: [number, string][] = [
      [15, 'débil'],
      [35, 'moderada'],
      [50, 'fuerte'],
      [62, 'granizo?'],
    ];
    this.el.innerHTML = `
      <div class="rl-title">Radar · ${esc(info!.product.unit)}${info!.simulation ? ' · <span class="sim">SIMULACIÓN</span>' : ''}</div>
      <div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div>
      <div class="rl-ticks">${[20, 30, 40, 50, 60].map((d) => `<span style="left:${pos(d)}%">${d}</span>`).join('')}</div>
      <div class="rl-words">${words.map(([d, w]) => `<span style="left:${pos(d)}%" title="${dbzWords(d)}">${w}</span>`).join('')}</div>`;
    this.el.setAttribute('aria-label', 'Escala del radar: de lluvia débil (verde) a tormenta muy intensa con posible granizo (magenta)');
  }
}
