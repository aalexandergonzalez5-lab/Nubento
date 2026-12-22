/**
 * Radar en el mapa: qué radares pedir según la vista, actualización periódica, animación,
 * barra de control, panel de opciones y leyenda.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { HISTORY_MIN, type RadarFrame, type RadarFramesResponse, type RadarInfoResponse, type RadarProduct, type RadarProductId } from '../../shared/radar.ts';
import type { SourceStatus } from '../../shared/warnings.ts';
import { esc } from '../ui/panel.ts';
import { ago, around, buildSlots, slotWindow, dbzWords, hhmm, radarsInView, spaced, traceSlot, type Slot } from './logic.ts';
import { RadarLayers, slotKey } from './layers.ts';
import { canMakeVideo, copyLink, saveAnimation, saveImage, shareLink, type CaptureInfo, type CaptureSource } from './captura.ts';
import { NOWCAST_DBZ, Nowcaster, trackText, type NowcastTrack } from './nowcast-layer.ts';
import { headingShort } from './nowcast.ts';
import { satTracks } from './seguimiento-sat.ts';
import { coresForFrames, groupAt, groupCores, stormMotion, type StormMotion } from './nucleos.ts';
import { card, num, section, type Tile } from './lectura.ts';
import { cosZenith } from '../../shared/sol.ts';
import { closePanel } from './panel.ts';
import { SatStormsLayer, satStormsLegendHtml } from './tormentas-sat-layer.ts';
import { LongFlashLayer, longFlashLegendHtml, longFlashText } from './largos-layer.ts';
import { SatLayer, irWord, satLegendHtml, satRainLegendHtml, type SatStyle } from './satelite-layer.ts';
import { wvWord } from '../../shared/satelite.ts';
import { CapeLayer, capeLegendHtml } from './cape-layer.ts';
import { liWord, type DsiInfo } from '../../shared/inestabilidad.ts';
import { SatTopsLayer, otLegendHtml } from './topes-sat-layer.ts';
import { mixWord, noiseReasons, satHeadline, stormClass, stormWhy, type PointCtx } from './mezcla.ts';
import { otHeightKm } from '../../shared/topes.ts';
import type { SatRainInfo } from '../../shared/lluvia-sat.ts';
import { PTYPE_WORD } from '../../shared/tipo-precip.ts';
import { TOP_CLASSES, TopsLayer } from './topes-layer.ts';
import { fmtKm, HAIL_SIZES, HailCores, meshText, POH_CLASSES, pohWord, type HailClass } from './poh-layer.ts';
import { ageClassesFor, boltSvg, DENS_CLASSES, fmt, Lightning, type LightningStats } from './rayos.ts';
import { infoBtn, infoText, installInfo, optCol, optRow } from '../ui/info.ts';
import { accWord, divWord, fmtMm, fmtRate, HAIL_CAP_DBZ, hailWord, ROT_MIN_DBZ, ROT_RANGE, rotWord, HAIL_MIN_DBZ, HDR_RANGE, logPos, rainRate, rateWord, RR_MIN, ZR_PARAMS } from './derivados.ts';
import { FRAME_MS, loadOptions, saveOptions, traceOf, type RadarOptions } from './options.ts';
import { colorAt, familyOf, PalError, parsePal, toPal, type Palette } from './paletas.ts';
import { deleteCustom, OFFICIAL_ID, saveCustom, selectedPalette } from './paletas-store.ts';
import { escenaImg, pintarEscenas } from './escena.ts';
import { CATEGORIAS, CAPAS, FRASE, SUB, type Categoria } from './menu.ts';
import { SplitView, type SplitHost } from './split.ts';
import { configure, registerProtocol, sampleAt, setFrames } from './protocolo.ts';
import { ACC_RANGE, accSrc } from '../../shared/acumulado.ts';
import { BIN_MIN, BINS, CellData, JUMP_MIN_RATE, cellRates, cellRefOf, lightningJump, stormFromCores } from './celdas.ts';
import {
  draftFrom,
  draftGradient,
  draftPalette,
  editorView,
  importView,
  paletteSection,
  productRange,
  setStopColor,
  type Draft,
} from './paleta-ui.ts';

const REFRESH_MS = 120_000;

type SwFn = (name: keyof RadarOptions, label: string, help: string, disabled?: boolean) => string;
type SegFn = (k: SegKey, items: [string, string, boolean?][], cls?: string) => string;
type SegKey = 'acumHoras' | 'rotacionTraza' | 'granizoTraza' | 'divergenciaTraza' | 'rotacionSentido' | 'minutes' | 'product' | 'merge' | 'nowcastMin' | 'range' | 'nowcastThr' | 'nowcastStyle' | 'rayosMin' | 'rayosSimbolo' | 'rayosTam' | 'rayosTiempo' | 'rayosGuardar' | 'lluviaZR' | 'granizoColor' | 'split';
/** Tope de capas raster (radares × cuadros): cuida la memoria de los celulares. */
const MAX_LAYERS = 36;
const MAX_RADARS = 8;

const LS_TRAY = 'nb.bandeja';

/** Un bloque de opciones con su título. Vacío: no se dibuja. */
const grupo = (titulo: string, html: string) => (html.trim() ? `<section class="og">${titulo ? `<h3>${titulo}</h3>` : ''}${html}</section>` : '');

const svg = (d: string) => `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO: Record<Categoria | 'guardar' | 'opciones', string> = {
  radar: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12 18 5.5"/>'),
  satelite: svg('<path d="M7 17.5h9.5a3.8 3.8 0 0 0 .3-7.6 5.6 5.6 0 0 0-10.7 1.3A3.2 3.2 0 0 0 7 17.5z"/>'),
  rayos: svg('<path d="M13 2.5 5.5 13.5H11l-1 8 7.5-11H12z"/>'),
  tormentas: svg('<path d="M4 5h16M6.5 9.5h12M9.5 14h7M12 18.5h3"/>'),
  mas: svg('<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M12 4v16M3.5 12h17"/>'),
  guardar: svg('<path d="M12 15V4M8 7.8 12 4l4 3.8M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>'),
  opciones: svg('<path d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle cx="15" cy="7" r="2.4"/><circle cx="9" cy="17" r="2.4"/>'),
};

/** Selector para volver a enfocar el mismo control después de rearmar el HTML. */
function focusSelector(el: HTMLElement): string | null {
  const q = (k: string, v: string | undefined | null) => (v ? `[${k}="${CSS.escape(v)}"]` : '');
  if (el.dataset.seg) return `[data-seg="${CSS.escape(el.dataset.seg)}"]${q('value', (el as HTMLButtonElement).value)}`;
  const n = el.getAttribute('name');
  if (n) return `[name="${CSS.escape(n)}"]${el instanceof HTMLInputElement && el.type === 'radio' ? q('value', el.value) : ''}`;
  for (const k of ['data-q', 'data-tab', 'data-r', 'data-pal', 'data-pe']) if (el.getAttribute(k)) return q(k, el.getAttribute(k));
  return null;
}

export class RadarController {
  private map: MlMap;
  private getBeforeId: () => string | undefined;
  private onChange: () => void;
  private bar: HTMLElement;
  private dialog: HTMLElement;
  private legend: RadarLegend;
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
  /** Pantalla del diálogo de opciones: principal, importar paleta o editor. */
  private view: 'main' | 'import' | 'edit' = 'main';
  private draft: Draft | null = null;
  private palError: string | null = null;
  /** Sube cada vez que se guarda una paleta propia: obliga a repintar aunque el id sea el mismo. */
  private palVersion = 0;
  /** Variante con la que se configuró el motor, por producto (el principal y los de los paneles). */
  private confKeys = new Map<string, string>();
  private split: SplitView | null = null;
  private splitHooks: Pick<SplitHost, 'basemap' | 'pick'> | null = null;
  private nowcaster: Nowcaster | null = null;
  private cores: HailCores | null = null;
  private tops: TopsLayer | null = null;
  /** Movimiento de las tormentas para la velocidad relativa (SRV): undefined = todavía no se midió; null = no se pudo. */
  private motion: StormMotion | null | undefined = undefined;
  /** Alcance de los barridos que se están mostrando (lo confirma el servidor). */
  private range: 'normal' | 'largo' = 'normal';
  private nowTimer: number | undefined;
  private cellData = new CellData();
  private cellKey = '';
  private rayos: Lightning | null = null;
  private sat: SatLayer | null = null;
  private satRr: SatLayer | null = null;
  private satOt: SatTopsLayer | null = null;
  private largos: LongFlashLayer | null = null;
  private tsat: SatStormsLayer | null = null;
  private cape: CapeLayer | null = null;
  private satLegendKey = '';
  /** Pestaña del menú del radar. */
  private tab: 'elegir' | 'radar' | 'imagen' | 'tormentas' | 'rayos' = 'radar';
  /** Estado de la fuente de rayos (para la lista de fuentes). */
  get lightningStatus(): SourceStatus | null {
    return this.rayos?.status ?? null;
  }

  /** `legendHost`: dónde va la escala del radar (la tarjeta de referencias del mapa). */
  constructor(map: MlMap, getBeforeId: () => string | undefined, onChange: () => void, legendHost: HTMLElement) {
    this.map = map;
    this.getBeforeId = getBeforeId;
    this.onChange = onChange;
    this.bar = document.getElementById('radar-bar')!;
    this.dialog = document.getElementById('radar-opts')!;
    installInfo();
    this.bindUi();
    this.legend = new RadarLegend(legendHost);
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
      await registerProtocol();
      // El satélite primero: marca su lugar debajo del radar.
      this.sat = new SatLayer(this.map, () => this.lightningUpdated());
      this.sat.attach(this.getBeforeId());
      // La lluvia estimada, encima de las nubes y debajo del radar.
      this.satRr = new SatLayer(this.map, () => this.lightningUpdated(), 'lluvia');
      this.satRr.attach(this.getBeforeId());
      // Inestabilidad (CAPE): debajo de la lluvia estimada y del radar, encima de las nubes.
      this.cape = new CapeLayer(this.map, () => this.lightningUpdated());
      this.cape.attach('nb-satrr-anchor');
      this.layers = new RadarLayers(this.map, this.info);
      this.layers.attach(this.getBeforeId());
      this.cores = new HailCores(this.map);
      this.cores.attach(this.getBeforeId());
      this.tops = new TopsLayer(this.map);
      this.tops.attach(this.getBeforeId());
      this.nowcaster = new Nowcaster(this.map);
      // Para revisar desde la consola por qué no se sigue una tormenta: localStorage nb.debug = 1 → nbNowcast.audit.
      if (localStorage.getItem('nb.debug') === '1') (window as unknown as { nbNowcast: Nowcaster }).nbNowcast = this.nowcaster;
      this.nowcaster.attach(this.getBeforeId());
      this.rayos = new Lightning(this.map, () => this.opts, () => this.lightningUpdated());
      this.rayos.attach(this.getBeforeId());
      // Tormentas fuertes por satélite: encima de todo (son pocos anillos).
      this.satOt = new SatTopsLayer(this.map, () => this.lightningUpdated());
      this.satOt.attach(this.getBeforeId());
      this.largos = new LongFlashLayer(this.map, () => this.lightningUpdated());
      this.largos.attach(this.getBeforeId());
      this.tsat = new SatStormsLayer(this.map, () => this.lightningUpdated());
      this.tsat.attach(this.getBeforeId());
      this.legend.srvNote = this.motionText();
    this.legend.sat = this.satNote();
    this.legend.satRr = this.satRrNote();
    this.legend.ot = this.otNote();
    this.legend.largos = this.opts.megarrayos ? this.largos : null;
    this.legend.tsat = this.opts.tormentasSat ? this.tsat : null;
    this.legend.cape = this.capeNote();
      this.legend.update(this.info, this.product, this.palette, this.opts, null, null);
      // Al mover el mapa cambian los rayos «en pantalla».
      this.map.on('moveend', () => (this.rayosOn || this.satTrackOn) && this.lightningUpdated());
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
    this.sat?.attach(this.getBeforeId());
    this.satRr?.attach(this.getBeforeId());
    this.cape?.attach('nb-satrr-anchor');
    this.layers.attach(this.getBeforeId());
    this.cores?.attach(this.getBeforeId());
    this.tops?.attach(this.getBeforeId());
    this.nowcaster?.attach(this.getBeforeId());
    this.rayos?.attach(this.getBeforeId());
    this.satOt?.attach(this.getBeforeId());
    this.largos?.attach(this.getBeforeId());
    this.tsat?.attach(this.getBeforeId());
    void this.split?.restyle();
    this.apply();
  }

  /** Producto elegido (si el servidor no lo ofrece, el primero). */
  get product(): RadarProduct | null {
    return this.info?.products.find((p) => p.id === this.opts.product) ?? this.info?.products[0] ?? null;
  }

  /** Paleta elegida para la familia del producto actual (reflectividad, velocidad o ZDR). */
  get palette(): Palette | null {
    const p = this.product;
    return p ? selectedPalette(p, this.opts.palettes[familyOf(p.id)]) : null;
  }

  private viewBounds(): [number, number, number, number] {
    const b = this.map.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }

  /** Se está grabando un video: no cambiar la lista de cuadros. */
  private capturing = false;

  private infoAt = Date.now();

  /** La fuente del radar no contestó al entrar: se vuelve a preguntar cada 5 minutos, sin recargar la página. */
  private async reintentarInfo() {
    if (Date.now() - this.infoAt > 5 * 60_000) {
      this.infoAt = Date.now();
      try {
        const r = await fetch('/api/radar', { cache: 'no-cache' });
        if (r.ok) Object.assign(this.info!, await r.json());
      } catch {
        /* sin internet: queda el aviso */
      }
    }
    this.status = this.info!.status;
    if (this.info!.radars.length) {
      // El alcance se había dibujado sin radares: que se rehaga.
      this.layers?.setCoverage(false, -1);
      return true;
    }
    this.error = 'WebMet no da datos';
    this.loading = false;
    this.rebuild();
    this.onChange();
    return false;
  }

  async refresh(force = false) {
    const p = this.product;
    if (!this.info || !p || this.capturing) return;
    if (!this.info.radars.length && !(await this.reintentarInfo())) return;
    const long = this.opts.range === 'largo' && p.longRange;
    // Con largo alcance cada radar llega más lejos: más radares tocan la vista.
    const sites = long ? this.info.radars.map((r) => ({ ...r, extent: around(r.lat, r.lon, p.longRangeKm ?? 446) })) : this.info.radars;
    const radars = radarsInView(sites, this.viewBounds(), MAX_RADARS).sort().join(',');
    // La consulta incluye producto y filtro: si cambian, los cuadros anteriores ya no sirven.
    const acc24 = p.derived?.kind === 'acumulado' && this.opts.acumHoras === 24;
    const codes = radars && `${radars}|${p.id}|${this.opts.filter ? 1 : 0}|${long ? 'L' : 'N'}|${this.opts.minutes}${acc24 ? '|24' : ''}`;
    if (!force && codes === this.codes && Date.now() - this.lastFetch < REFRESH_MS) return;
    this.codes = codes;
    if (!codes) {
      this.frames = [];
      this.error = null;
      this.loading = false;
      this.rebuild();
      return;
    }
    this.loading = true;
    this.render();
    try {
      const q = new URLSearchParams({ radares: radars, producto: p.id, filtro: this.opts.filter ? '1' : '0', alcance: long ? 'largo' : 'normal', min: String(this.opts.minutes) });
      if (acc24) q.set('acum', '24');
      const r = await fetch(`/api/radar/cuadros?${q}`);
      if (!r.ok) throw new Error(`el servidor respondió ${r.status}`);
      const j = (await r.json()) as RadarFramesResponse;
      if (codes !== this.codes) return; // llegó tarde: el usuario ya se movió
      this.frames = j.frames;
      this.range = j.range ?? 'normal';
      setFrames(j.frames, new Map(this.info.radars.map((r) => [r.code, r])));
      this.status = j.status;
      this.error = j.status.ok || j.frames.length ? null : (j.status.error ?? 'sin datos');
      this.lastFetch = Date.now();
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.loading = false;
    }
    this.rebuild();
    void this.split?.refresh(force);
    this.onChange();
  }

  private rebuild() {
    const wasLast = this.index >= this.slots.length - 1;
    // Acumulado: sin animación (cada cuadro sería otra suma entera), solo el último.
    const minutes = this.product?.derived?.kind === 'acumulado' ? 0 : this.opts.minutes;
    this.slots = this.traceMin ? traceSlot(this.frames, this.traceMin) : buildSlots(this.frames, { minutes });
    if (wasLast || this.index >= this.slots.length) this.index = Math.max(0, this.slots.length - 1);
    this.apply();
  }

  private lastVariant = '';

  /** Solo la opacidad de las capas: sin rehacer leyenda, seguimiento ni panel (va mientras se arrastra). */
  private applyOpacity() {
    const p = this.product;
    const cur = this.slots[this.index];
    if (!this.layers || !p || !this.opts.enabled) return;
    const keep = this.animated ? this.loadedSlots() : cur ? [cur] : [];
    this.layers.sync(keep, cur ? slotKey(cur) : null, this.opts, p, this.lastVariant);
  }

  private apply() {
    const p = this.product;
    if (!this.layers || !p) return this.render();
    const cur = this.slots[this.index];
    const keep = !this.opts.enabled ? [] : this.animated ? this.loadedSlots() : cur ? [cur] : [];
    const pal = this.palette;
    const variant = this.variantFor(p, pal);
    this.ensureConfigured(p);
    this.lastVariant = variant;
    this.layers.sync(keep, cur ? slotKey(cur) : null, this.opts, p, variant);
    this.layers.setCoverage(this.opts.enabled && this.opts.coverage, this.rangeKm(p));
    this.applyNowcast();
    this.applyRayos();
    this.applyCores();
    this.applyTops();
    this.applyMotion();
    this.applySplit();
    this.legend.srvNote = this.motionText();
    this.legend.sat = this.satNote();
    this.legend.satRr = this.satRrNote();
    this.legend.ot = this.otNote();
    this.legend.largos = this.opts.megarrayos ? this.largos : null;
    this.legend.tsat = this.opts.tormentasSat ? this.tsat : null;
    this.legend.cape = this.capeNote();
    this.legend.update(this.info, p, pal, this.opts, this.nowcastState(), this.rayosStats());
    this.render();
    // El valor del punto elegido cambia con el cuadro (durante la animación no, para no rehacer el panel a cada paso).
    if (!this.playing) this.onChange();
  }

  /** Cuadros que quedan cargados en el mapa: una ventana alrededor del actual (hacia adelante si se reproduce). */
  private loadedSlots(): Slot[] {
    return slotWindow(this.slots, this.index, MAX_LAYERS, this.playing);
  }

  /** Rotación, granizo o divergencia con traza: minutos que junta el único cuadro (0: sin traza). */
  private get traceMin(): number {
    return traceOf(this.product?.derived?.kind, this.opts);
  }

  /** Identifica cómo se pinta un producto: si cambia, las teselas se rehacen. */
  private variantFor(p: RadarProduct, pal: Palette | null): string {
    const o = this.opts;
    return `${p.id}|${pal?.id}|${document.documentElement.dataset.theme}|${o.hiRes ? 1 : 0}|${o.merge}|${o.keepPeaks ? 1 : 0}|${this.palVersion}|${
      p.derived?.kind === 'srv' ? `${this.motionKey()}` : ''
    }|${
      p.derived ? `${o.lluviaZR}${o.lluviaTope ? 1 : 0}${o.acumHoras}${o.granizoEco ? 1 : 0}${o.granizoFondo ? 1 : 0}${o.rotacionEco ? 1 : 0}${o.rotacionFondo ? 1 : 0}${o.rotacionSentido}${document.documentElement.dataset.theme}` : ''
    }`;
  }

  /** Arma la tabla de colores del producto solo si cambió algo (no en cada cuadro). null: no se puede pintar. */
  private ensureConfigured(p: RadarProduct): string | null {
    const pal = selectedPalette(p, this.opts.palettes[familyOf(p.id)]);
    if (!pal) return null;
    const v = this.variantFor(p, pal);
    if (this.confKeys.get(p.id) !== v) {
      const o = this.opts;
      const dark = document.documentElement.dataset.theme === 'oscuro';
      const src = p.derived?.kind === 'acumulado' ? accSrc(o.acumHoras, o.lluviaZR, o.lluviaTope, true) : undefined;
      const rot = p.derived?.kind === 'rotacion' || p.derived?.kind === 'divergencia';
      const minZ = rot ? (o.rotacionEco ? ROT_MIN_DBZ : -Infinity) : o.granizoEco ? HAIL_MIN_DBZ : -Infinity;
      const ctx = (rot ? o.rotacionFondo : o.granizoFondo) ? { dark } : null;
      if (!configure(p, pal, o.hiRes, o.merge, o.keepPeaks, this.info?.nativeZoom ?? 7, this.transform(p), this.pairOf(p), minZ, ctx, src, p.derived?.kind === 'rotacion' && o.rotacionSentido === 'ambas', p.derived?.kind === 'srv' ? this.motionMs() : undefined)) return null;
      this.confKeys.set(p.id, v);
    }
    return v;
  }

  /** main.ts da el mapa base y qué hacer al tocar un punto en un panel (lo mismo que en el mapa). */
  setSplitHooks(h: Pick<SplitHost, 'basemap' | 'pick'>) {
    this.splitHooks = h;
    this.applySplit();
  }

  /** Cruz del punto elegido en los paneles. */
  /** Toque en el mapa: un megarrayo o una tormenta abren su cartel y nada más; si no, se cierra el que hubiera. */
  tap(lng: number, lat: number, px: { x: number; y: number }): boolean {
    if (this.opts.megarrayos && this.largos?.tap(lng, lat)) return true;
    if ((this.opts.tormentasSat || this.satTrackOn) && this.tsat?.tap(lng, lat, px)) return true;
    closePanel();
    return false;
  }

  setProbe(pt: [number, number] | null) {
    this.split?.setProbe(pt);
  }

  private applySplit() {
    if (!this.info || !this.splitHooks) return;
    const n = this.opts.enabled ? this.opts.split : 1;
    if (!this.split && n === 1) return;
    if (!this.split) {
      const info = this.info;
      this.split = new SplitView(this.map, {
        info,
        opts: () => this.opts,
        ensureConfigured: (p) => this.ensureConfigured(p),
        radars: () => this.codes.split('|')[0],
        basemap: () => this.splitHooks!.basemap(),
        pick: (lng, lat) => this.splitHooks!.pick(lng, lat),
        main: () => ({ product: this.product?.id ?? this.opts.product, time: this.slots[this.index]?.time ?? null }),
      });
    }
    void this.split.setLayout(n, this.opts.splitProducts);
    const cur = this.slots[this.index];
    this.split.setTime(cur?.time ?? null, this.animated);
  }

  /** Productos calculados: de la unidad de la fuente (dBZ) a la del producto (mm/h). */
  private transform(p: RadarProduct): ((v: number) => number) | undefined {
    if (p.derived?.kind !== 'lluvia') return undefined;
    const { lluviaZR: zr, lluviaTope: cap } = this.opts;
    return (dbz) => rainRate(dbz, zr, cap);
  }

  /** Granizo y rotación: el producto de Z 0,5° que se cruza con ZDR o con la velocidad. */
  private pairOf(p: RadarProduct): RadarProduct | undefined {
    const d = p.derived;
    return d && 'pair' in d ? this.info?.products.find((x) => x.id === d.pair) : undefined;
  }

  /** Alcance de lo que se muestra (km): el largo si el servidor devolvió barridos de vigilancia. */
  private rangeKm(p: RadarProduct) {
    return this.range === 'largo' ? (p.longRangeKm ?? 446) : p.rangeKm;
  }

  /** Las trayectorias estimadas se ven solo en reflectividad, en el último cuadro y sin animación corriendo. */
  private get nowcastOn(): boolean {
    const p = this.product;
    return Boolean(this.opts.enabled && this.opts.nowcast && p && familyOf(p.id) === 'z' && !this.playing && this.slots.length && this.index === this.slots.length - 1);
  }

  /**
   * Seguimiento por satélite: con el radar apagado, todas las tormentas; con el radar en reflectividad, solo donde no
   * llega ningún radar. Como el del radar: en el momento más nuevo y sin animación.
   */
  private get satTrackOn(): boolean {
    if (!this.opts.nowcast || !this.tsat || this.playing || (this.slots.length && this.index < this.slots.length - 1)) return false;
    return !this.opts.enabled || Boolean(this.product && familyOf(this.product.id) === 'z');
  }

  /** Pasa las tormentas del satélite a la capa de seguimiento (mismo dibujo que las del radar). */
  private applySatTracks() {
    const nc = this.nowcaster;
    const ts = this.tsat;
    if (!nc || !ts) return;
    const on = this.satTrackOn;
    ts.setTracking(on);
    const d = on ? ts.trackData() : null;
    this.legend.satTrack = on ? { time: d?.time ?? null, count: 0, error: ts.error, everywhere: !this.opts.enabled } : null;
    if (!d) {
      ts.setTracked([]);
      return nc.setExtra([]);
    }
    const p = this.product;
    const sites = new Map(this.info?.radars.map((r) => [r.code, r]));
    const areas = this.opts.enabled && p ? newestPerRadar(this.slots[this.index]?.frames ?? []).flatMap((f) => (sites.has(f.radar) ? [{ r: sites.get(f.radar)!, km: f.rangeKm ?? this.rangeKm(p) }] : [])) : [];
    const covered = (lon: number, lat: number) =>
      areas.some(({ r, km }) => Math.hypot((lon - r.lon) * 111.2 * Math.cos((lat * Math.PI) / 180), (lat - r.lat) * 111.2) <= km);
    const tracks = satTracks(d.storms, d.past, d.time, this.opts.nowcastMin, covered);
    ts.setTracked(tracks.map((t) => t.sat!.id));
    nc.setExtra(tracks);
    // La leyenda cuenta las que están en pantalla (el satélite ve todo el sur de Sudamérica).
    const [w, s, e, n] = this.viewBounds();
    this.legend.satTrack!.count = tracks.filter((t) => t.lon >= w && t.lon <= e && t.lat >= s && t.lat <= n).length;
  }

  private nowcastState() {
    if (!this.nowcastOn || !this.nowcaster) return null;
    return { count: this.nowcaster.tracks.length, note: this.nowcaster.note, horizon: this.opts.nowcastMin, discarded: discardedText(this.nowcaster.discarded) };
  }

  private get rayosOn() {
    return Boolean(this.opts.rayos && this.rayos);
  }

  /** Muestra u oculta los rayos (ellos se piden solos cada 30 s mientras se ven) y les pasa la hora del cuadro. */
  private applyRayos() {
    const cs = this.slots[this.index];
    this.sat?.show(Boolean(this.opts.satelite), cs && this.index < this.slots.length - 1 ? cs.time : null, this.slots[0]?.time ?? null, this.opts.satEstilo);
    this.satRr?.show(Boolean(this.opts.lluviaSat), cs && this.index < this.slots.length - 1 ? cs.time : null, this.slots[0]?.time ?? null, undefined, !this.opts.enabled);
    this.satOt?.show(Boolean(this.opts.tormentasSat), cs && this.index < this.slots.length - 1 ? cs.time : null);
    this.largos?.show(Boolean(this.opts.megarrayos), cs && this.index < this.slots.length - 1 ? cs.time : null);
    this.tsat?.show(Boolean(this.opts.tormentasSat), cs && this.index < this.slots.length - 1 ? cs.time : null);
    this.cape?.show(Boolean(this.opts.capeSat));
    const r = this.rayos;
    if (!r) return;
    r.setActive(this.rayosOn);
    const cur = this.slots[this.index];
    r.setRadarTime(cur && this.index < this.slots.length - 1 ? cur.time : null);
  }

  private rayosStats(): LightningStats | null {
    return this.rayosOn ? (this.rayos?.stats() ?? null) : null;
  }

  /** Llegaron rayos nuevos, se movió el mapa o cambió la hora: leyenda, menú y lectura del punto. */
  private lightningUpdated() {
    this.applySatTracks();
    this.legend.srvNote = this.motionText();
    this.legend.sat = this.satNote();
    this.legend.satRr = this.satRrNote();
    this.legend.ot = this.otNote();
    this.legend.largos = this.opts.megarrayos ? this.largos : null;
    this.legend.tsat = this.opts.tormentasSat ? this.tsat : null;
    this.legend.cape = this.capeNote();
    this.legend.update(this.info, this.product, this.palette, this.opts, this.nowcastState(), this.rayosStats());
    if (!this.dialog.hidden && this.tab === 'rayos' && this.view === 'main') this.renderDialog();
    // La lista de fuentes y la lectura del punto ("rayos cerca") pueden cambiar.
    this.reading.key = this.reading.asked = '';
    if (!this.playing) this.onChange();
  }

  /** Granizo por tormenta (POH): solo en el producto Granizo, con datos reales del OHMC. */
  private get coresOn(): boolean {
    const p = this.product;
    // Con traza no: los núcleos son de un momento y la traza junta muchos.
    return Boolean(this.opts.enabled && this.opts.granizoPoh && p?.derived?.kind === 'granizo' && !this.traceMin && this.info && !this.info.simulation);
  }

  /** Topes de las tormentas: los núcleos del OHMC del cuadro que se ve (en el último, el volumen más reciente). */
  private applyTops() {
    const t = this.tops;
    if (!t) return;
    const on = Boolean(this.opts.enabled && this.opts.topes && this.info && !this.info.simulation);
    t.setVisible(on);
    if (!on) return;
    // Con traza el cuadro junta muchos barridos: los topes son los del más reciente de cada radar.
    const frames = () => {
      const fs = this.slots[this.index]?.frames ?? [];
      return this.traceMin ? newestPerRadar(fs) : fs;
    };
    const last = () => this.index === this.slots.length - 1;
    t.show(this.cellData.topes(), frames(), last());
    void this.cellData.refresh(this.codes.split('|')[0]).then((changed) => {
      if (!changed || !this.opts.topes) return;
      t.show(this.cellData.topes(), frames(), last());
      this.reading.key = this.reading.asked = '';
      if (!this.playing) this.onChange();
    });
  }

  /** SRV: mide el movimiento con los núcleos del OHMC (cada ~60 s); si cambió, se repinta. */
  private applyMotion() {
    const o = this.opts;
    const wanted = this.product?.derived?.kind === 'srv' || (o.split > 1 && o.splitProducts.slice(0, o.split - 1).includes('srv'));
    if (!wanted || !o.enabled) return;
    void this.cellData.refresh(this.codes.split('|')[0]).then(() => {
      const tops = this.cellData.topes();
      if (!tops) return;
      const before = this.motionKey();
      const first = this.motion === undefined;
      this.motion = stormMotion(tops.records);
      if (first || this.motionKey() !== before) this.apply();
    });
  }

  /** Movimiento redondeado (2,5 km/h): no se repinta todo por cambios chicos. */
  private motionKey(): string {
    const m = this.motion;
    return m ? `${Math.round(m.u / 2.5)},${Math.round(m.v / 2.5)}` : String(m);
  }

  /** El movimiento en m/s [este, norte] (redondeado como motionKey); sin medir: [0, 0]. */
  private motionMs(): [number, number] {
    const m = this.motion;
    return m ? [(Math.round(m.u / 2.5) * 2.5) / 3.6, (Math.round(m.v / 2.5) * 2.5) / 3.6] : [0, 0];
  }

  /** Texto del movimiento restado, para la barra, la leyenda y la lectura. */
  motionText(): string {
    const m = this.motion;
    if (m === undefined) return 'midiendo el movimiento de las tormentas…';
    if (!m) return 'sin tormentas para medir el movimiento: es la velocidad común';
    return m.kmh < 5 ? 'tormentas casi quietas' : `restando ${headingShort(m.heading)} ${Math.round(m.kmh / 5) * 5} km/h`;
  }

  private applyCores() {
    const c = this.cores;
    if (!c) return;
    const on = this.coresOn;
    c.setVisible(on);
    if (!on) return;
    c.setMode(this.opts.granizoColor);
    const last = () => this.index === this.slots.length - 1;
    c.show(this.slots[this.index]?.frames ?? [], last());
    void c.load(this.codes.split('|')[0]).then((changed) => {
      if (!changed || !this.coresOn) return;
      c.show(this.slots[this.index]?.frames ?? [], last());
      this.reading.key = this.reading.asked = '';
      if (!this.playing) this.onChange();
    });
  }

  /**
   * La tormenta en el punto tocado: lo que calcula el OHMC con el volumen completo (núcleos, tope, máximo) más el
   * granizo estimado por Nubento, y del seguimiento el movimiento, la tendencia y los rayos. Si varios núcleos se
   * tocan es un sistema: se muestra lo peor de todos.
   */
  private async stormParts(lng: number, lat: number, frames: RadarFrame[], t: NowcastTrack | null): Promise<{ html: string; notes: string[] }> {
    if (!this.opts.nowcastCeldas) return { html: '', notes: [] };
    await this.cellData.refresh(this.codes.split('|')[0]);
    const tops = this.cellData.topes();
    const kmPerPx = (40075 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** this.map.getZoom());
    const g = tops ? groupAt(groupCores(coresForFrames(tops.records, frames, this.index === this.slots.length - 1)), lng, lat, Math.max(3, 14 * kmPerPx)) : null;
    if (!g && !t) return { html: '', notes: [] };
    const tiles: Tile[] = [];
    const notes: string[] = [];
    const maxDbz = Math.max(g?.maxDbz ?? -Infinity, t?.max ?? -Infinity);
    if (Number.isFinite(maxDbz)) tiles.push({ k: 'Máximo', v: `${Math.round(maxDbz)} <small>dBZ</small>`, sub: esc(dbzWords(maxDbz)) });
    if (g?.topM != null) tiles.push({ k: 'Tope del eco', v: `${fmtKm(g.topM)} <small>km</small>`, sub: g.topAsl ? 'sobre el nivel del mar' : 'sobre el radar' });
    if (g?.h45 != null) tiles.push({ k: 'Eco 45 dBZ', v: `${fmtKm(g.h45)} <small>km</small>`, sub: g.h0 != null ? `de altura · 0 °C a ${fmtKm(g.h0)} km` : 'de altura', est: true });
    if (g?.poh != null && g.poh >= 0.1)
      tiles.push({ k: 'Granizo', v: g.poh >= 0.9 ? '90 % +' : `${Math.floor(g.poh * 10) * 10} %`, sub: esc(pohWord(g.poh)), est: true, warn: g.poh >= 0.7 });
    if (g?.meshMm != null && g.meshMm >= 5) tiles.push({ k: 'Tamaño', v: esc(meshText(g.meshMm).split(' · ')[0]), sub: esc(meshText(g.meshMm).split(' · ')[1] ?? ''), est: true, warn: g.meshMm >= 20 });
    if (g?.vild != null) tiles.push({ k: 'Dens. VIL', v: `${num(g.vild, 1)} <small>g/m³</small>`, sub: g.vild >= 3.5 ? 'alta: granizo grande' : g.vild >= 2 ? 'moderada' : 'baja', est: true, warn: g.vild >= 3.5 });
    if (t) {
      tiles.push({ k: 'Rumbo', v: t.kmh < 5 ? 'Casi quieta' : `${headingShort(t.heading)} <small>${Math.round(t.kmh / 5) * 5} km/h</small>`, sub: `${Math.round(((t.heading % 360) + 360) % 360)}°${t.source === 'vecinas' ? ' · de tormentas vecinas' : ''}`, est: true });
      if (t.trend)
        tiles.push({ k: 'Tendencia', v: t.trend === 'crece' ? 'Crece ↑' : t.trend === 'debilita' ? 'Debilita ↓' : 'Estable', sub: t.prevMax !== null ? `${Math.round(t.prevMax)} → ${Math.round(t.max)} dBZ${t.trend === 'debilita' && t.max >= t.prevMax ? ', se achica' : t.trend === 'crece' && t.max <= t.prevMax ? ', se agranda' : ''}` : '', warn: t.trend === 'crece' && t.max >= 55 });
      const l = t.lightning;
      if (l) {
        const now = l.rates.at(-1) ?? 0;
        const before = l.rates.at(-6);
        tiles.push({
          k: 'Rayos',
          v: `${fmtRate(now)} <small>/min</small>`,
          sub: l.jump ? `<b>Salto de rayos ${hhmm(l.jump.at)}</b>` : before !== undefined ? `hace 10 min: ${fmtRate(before)}/min` : '',
          warn: Boolean(l.jump),
        });
        if (l.jump) notes.push(`<b>Salto de rayos</b> a las ${hhmm(l.jump.at)}: el ritmo subió de golpe, a ${fmtRate(l.jump.rate)}/min. Suele adelantarse 10–30 min a granizo, viento fuerte o un tornado: la tormenta se está intensificando.`);
        else if (!l.complete) notes.push('Rayos: falta parte de los últimos 20 min; el salto de rayos no se puede evaluar todavía.');
      }
      const w = (t.box[2] - t.box[0]) * 111.32 * Math.cos((t.lat * Math.PI) / 180);
      const h = (t.box[3] - t.box[1]) * 110.57;
      tiles.push({ k: 'Extensión', v: `${Math.round(w)} × ${Math.round(h)} <small>km</small>`, sub: 'núcleo de ' + NOWCAST_DBZ + ' dBZ o más' });
      notes.push(`<b>Movimiento:</b> ${esc(trackText(t))} Comparado con el barrido de las ${hhmm(t.prevTime)}.`);
    }
    const n = g?.cores.length ?? 1;
    const title = n > 1 ? `Sistema · ${n} núcleos` : 'Tormenta';
    if (g)
      notes.push(
        `Núcleos, máximo y tope: OHMC con el volumen completo del radar ${esc(g.radars.join(' y '))} de las ${hhmm(Date.parse(g.time))}.${g.poh != null ? ' Granizo (POH, MESH, densidad de VIL): estimado por Nubento con el núcleo, el tope y las isotermas del modelo GFS; orientativo, puede quedarse corto.' : ''}`,
      );
    if (t?.lightning) notes.push('Rayos: satélite GOES-19 (NOAA).');
    return { html: section(title, tiles, g ? `vol. ${hhmm(Date.parse(g.time))}` : ''), notes };
  }

  /** Muestra u oculta las trayectorias y, si hace falta, las recalcula (con una pequeña espera: no en cada paso). */
  private applyNowcast() {
    const nc = this.nowcaster;
    if (!nc) return;
    const on = this.nowcastOn;
    nc.setStyle(this.opts.nowcastStyle, this.opts.nowcastEtiqueta);
    nc.setVisible(on, this.satTrackOn);
    this.applySatTracks();
    clearTimeout(this.nowTimer);
    if (!on || !this.info) return;
    const p = this.product!;
    const cur = this.slots[this.index];
    const sites = new Map(this.info.radars.map((r) => [r.code, r]));
    this.nowTimer = window.setTimeout(async () => {
      try {
        let changed = await nc.update(p.id, cur.frames, this.frames, sites, this.viewBounds(), this.map.getZoom(), this.opts.nowcastMin, this.opts.nowcastThr, this.opts.nowcastQc);
        if (this.opts.nowcastCeldas) changed = (await this.annotateCells(nc, cur.time, changed)) || changed;
        else if (this.cellKey) {
          this.cellKey = '';
          nc.setCellInfo(null);
          changed = true;
        }
        if (changed && this.product?.id === p.id) {
          this.legend.srvNote = this.motionText();
    this.legend.sat = this.satNote();
    this.legend.satRr = this.satRrNote();
    this.legend.ot = this.otNote();
    this.legend.largos = this.opts.megarrayos ? this.largos : null;
    this.legend.tsat = this.opts.tormentasSat ? this.tsat : null;
    this.legend.cape = this.capeNote();
          this.legend.update(this.info, p, this.palette, this.opts, this.nowcastState(), this.rayosStats());
          this.onChange();
        }
      } catch {
        nc.clear('No se pudo calcular el movimiento estimado.');
      }
    }, 400);
  }

  /**
   * Datos de cada tormenta del seguimiento: rayos por minuto y salto de rayos (GOES-19), tope y granizo del OHMC.
   * Los rayos y núcleos se piden cada ~60 s; se recalcula si cambiaron o si cambiaron las tormentas.
   */
  private async annotateCells(nc: Nowcaster, time: number, tracksChanged: boolean): Promise<boolean> {
    if (!nc.tracks.length) return false;
    const fresh = await this.cellData.refresh(this.codes.split('|')[0]);
    if (!fresh && !tracksChanged && this.cellKey) return false;
    const fl = this.cellData.flashes();
    const tops = this.cellData.topes();
    const refs = nc.tracks.map((t) => cellRefOf(t, time));
    const end = fl?.latest ?? 0;
    const rates = fl ? cellRates(fl.list, refs, end) : null;
    const complete = Boolean(fl && fl.coveredFrom <= end - BINS * BIN_MIN * 60_000);
    nc.setCellInfo(
      refs.map((r, i) => ({
        lightning: rates ? { rates: rates[i], end, complete, jump: complete ? lightningJump(rates[i], end) : null } : null,
        storm: tops ? stormFromCores(tops, r) : null,
      })),
    );
    this.cellKey = `${end}|${tops?.generatedAt ?? ''}`;
    return true;
  }

  /**
   * Lo que mide el radar en un punto, en el cuadro que se está viendo, como HTML para el panel. Se lee de las
   * teselas ya cargadas (no baja nada). Reflectividad: el máximo de los radares que cubren el punto. Velocidad
   * y ZDR: el radar más cercano (la velocidad es relativa a cada radar, no se pueden mezclar).
   */
  readingHtml(lng: number, lat: number): string {
    const p = this.product;
    const cur = this.slots[this.index];
    const off = !this.opts.enabled;
    if (!off && (!this.info || !p || !cur?.frames.length)) return '';
    // Los valores los tienen los workers del motor: la respuesta llega un instante después. Mientras tanto se
    // muestra la lectura anterior de ese mismo punto (si la hay) y al llegar se vuelve a dibujar el panel.
    const key = off
      ? `off,${lng},${lat},${cur?.time ?? ''},${this.opts.lluviaSat},${this.satRr?.rain?.v ?? ''}`
      : `${lng},${lat},${p!.id},${this.lastVariant},${slotKey(cur!)},${this.nowcaster?.tracks.length ?? 0},${this.cellKey},${this.nowcastOn},${this.split?.stateKey() ?? ''},${this.opts.lluviaSat}`;
    const point = `${lng},${lat}`;
    if (this.reading.key !== key && this.reading.asked !== key) {
      this.reading.asked = key;
      void (off ? this.offReading(lng, lat) : this.computeReading(lng, lat, 0)).then((html) => {
        if (this.reading.asked !== key) return;
        const changed = html !== this.reading.html;
        this.reading = { key, asked: key, point, html };
        if (changed) this.onChange();
      });
    }
    return this.reading.point === point ? this.reading.html : '';
  }

  private reading = { key: '', asked: '', point: '', html: '' };

  /** Radar apagado: lo que dicen el satélite y los rayos en el punto. */
  private async offReading(lng: number, lat: number): Promise<string> {
    const ctx = await this.ctxAt(lng, lat);
    const h = satHeadline(ctx);
    const tiles = this.ctxTiles(ctx, lng, lat);
    if (!h && !tiles.length) return '';
    return card({ kick: 'Radar apagado · satélite GOES-19', value: h ? esc(h.value) : '', word: h?.word ? esc(h.word) : undefined, sections: [section('En este punto', tiles)], notes: h?.notes ?? [], open: this.moreOpen });
  }

  /** Lo que se sabe del punto fuera del radar (servidor): pedidos guardados ~1 min (o fijos para cuadros viejos). */
  private ctxs = new Map<string, { at: number; p: Promise<PointCtx | null> }>();
  private ctxAt(lng: number, lat: number): Promise<PointCtx | null> {
    const cur = this.slots[this.index];
    const t = cur && this.index < this.slots.length - 1 ? cur.time : null;
    const k = `${lng.toFixed(2)}/${lat.toFixed(2)}/${t ?? 'ahora'}`;
    let hit = this.ctxs.get(k);
    if (!hit || (t === null && Date.now() - hit.at > 60_000)) {
      hit = {
        at: Date.now(),
        p: fetch(`/api/satelite/punto?lon=${lng.toFixed(3)}&lat=${lat.toFixed(3)}${t !== null ? `&t=${t}` : ''}`)
          .then((r) => (r.ok ? (r.json() as Promise<PointCtx>) : null))
          .catch(() => null),
      };
      this.ctxs.set(k, hit);
      if (this.ctxs.size > 100) this.ctxs.delete(this.ctxs.keys().next().value!);
    }
    // Si el servidor tarda (rayos recién pedidos), la tarjeta sale igual; al volver a tocar ya está.
    return Promise.race([hit.p, new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
  }

  /** Recuadros de lo que no es radar: tope que sobresale, rayos, lluvia por satélite y tope de la nube. */
  private ctxTiles(ctx: PointCtx | null, lng: number, lat: number): Tile[] {
    const out: Tile[] = [];
    if (ctx?.ot) {
      const [a, b] = otHeightKm(ctx.ot);
      out.push({ k: 'Tope saliente', v: `${Math.round(ctx.ot.btK - 273.15)} °C`, sub: `~${num(a, 1)}–${num(b, 1)} km sobre el yunque · a ${ctx.ot.km} km`, warn: true });
      if (ctx.ot.uv) out.push({ k: 'U/V fría', v: 'Sí', sub: `zona ${Math.round(ctx.ot.uv.diffK)} °C más cálida a ${Math.round(ctx.ot.uv.km)} km del tope`, warn: true });
    }
    const lf = this.opts.megarrayos ? this.largos?.near(lng, lat) : null;
    if (lf) out.push({ ...longFlashText(lf, this.largos!.data?.latest ?? null, this.largos!.data?.megaKm), warn: lf.km >= (this.largos!.data?.megaKm ?? 100) });
    const dn = this.rayosOn ? this.rayos?.densAt(lng, lat) : null;
    if (dn != null) out.push({ k: 'Densidad de rayos', v: `${dn}`, sub: `en este cuadro de ~10 km · ${this.opts.rayosMin} min`, warn: dn >= 30 });
    if (ctx?.rayos) {
      const { n, windowMin: w, lastMin } = ctx.rayos;
      out.push({ k: 'Rayos a 10 km', v: n ? `${n}` : 'Ninguno', sub: n ? `en ${w} min · último hace ${Math.max(1, Math.round(lastMin ?? 0))} min` : `en los últimos ${w} min`, warn: n >= 10 });
    } else if (ctx) out.push({ k: 'Rayos a 10 km', v: '—', sub: 'sin datos de esa hora' });
    const rr = this.satRrTile(lng, lat);
    if (rr) out.push(rr);
    if (ctx?.tC !== null && ctx?.tC !== undefined) out.push({ k: 'Tope de nube', v: `${Math.round(ctx.tC)} °C`, sub: irWord(ctx.tC), warn: ctx.tC <= -65 });
    if (ctx?.tend) {
      const { dC, minutes } = ctx.tend;
      const word = dC <= -1 ? 'se enfría: la nube crece' : dC >= 1 ? 'se calienta: se debilita o se aleja' : 'sin cambio';
      out.push({ k: 'Tope de nube, cambio', v: `${Math.round(dC) > 0 ? '+' : ''}${num(Math.round(dC) || 0, 0)} °C`, sub: `en ${minutes} min · ${word}` });
    }
    if (ctx?.wvC !== null && ctx?.wvC !== undefined) out.push({ k: 'Vapor de agua', v: `${Math.round(ctx.wvC)} °C`, sub: wvWord(ctx.wvC) });
    if (ctx?.dsi) out.push({ k: 'Inestabilidad', v: `${ctx.dsi.cape} J/kg`, sub: `CAPE · LI ${num(ctx.dsi.li, 1)} (${liWord(ctx.dsi.li)}) · satélite, cielo despejado`, warn: ctx.dsi.li <= -6 });
    return out;
  }

  /** Lo que necesita el guardado (imagen, animación). */
  private captureSource(): CaptureSource {
    const wait = async () => {
      const t0 = Date.now();
      const maps = [this.map, ...(this.split?.captureList() ?? []).map((x) => x.map)];
      const slot = this.slots[this.index];
      // Un cuadro recién puesto dice «cargado» hasta que el mapa dibuja y pide sus teselas: se dibuja antes de cada
      // consulta y vale recién con tres «cargado» seguidos en todos los paneles.
      for (let ok = 0; ok < 3 && Date.now() - t0 < 10_000; ) {
        for (const m of maps) m.redraw();
        await new Promise((r) => setTimeout(r, 100));
        const main = !slot || !this.layers || this.layers.isLoaded(slotKey(slot));
        ok = main && (this.split?.loaded() ?? true) ? ok + 1 : 0;
      }
      if (!this.map.loaded()) await new Promise<void>((r) => { const to = setTimeout(r, 3000); this.map.once('idle', () => { clearTimeout(to); r(); }); });
      // El mapa pasa de un cuadro al otro con un fundido de 300 ms: antes de eso se verían dos barridos mezclados.
      await new Promise((r) => setTimeout(r, Math.max(50, 400 - (Date.now() - t0))));
    };
    const names = new Map((this.info?.radars ?? []).map((r) => [r.code, r.name]));
    const radarsOf = (fs: RadarFrame[]) => {
      const rs = [...new Set(fs.map((f) => names.get(f.radar) ?? f.radar))];
      return rs.length ? `Radar${rs.length > 1 ? 'es' : ''}: ${rs.slice(0, 4).join(', ')}${rs.length > 4 ? ` y ${rs.length - 4} más` : ''}` : 'Sin radar';
    };
    const infoOf = (p: RadarProduct | null, slot: Slot | null | undefined, pal: Palette | null): CaptureInfo => ({
      title: p?.name ?? 'Radar',
      time: slot?.time ?? null,
      radars: radarsOf(slot?.frames ?? []),
      unit: p?.unit ?? '',
      pal,
      ticks: p?.ticks ?? [],
      derived: Boolean(p?.derived),
    });
    return {
      count: () => this.slots.length,
      index: () => this.index,
      begin: async () => {
        this.capturing = true;
        this.pause();
        for (let t = 0; t < 40 && this.loading; t++) await new Promise((r) => setTimeout(r, 150));
        await this.split?.prepared();
      },
      end: () => {
        this.capturing = false;
        void this.refresh();
      },
      complete: (i) => this.slots[i]!.frames.length > 0 && (this.split?.hasAll(this.slots[i]!.time) ?? true),
      go: async (i) => {
        this.stepTo(i);
        await wait();
      },
      product: () => this.product?.id ?? 'radar',
      panels: () => [
        { map: this.map, info: infoOf(this.product, this.slots[this.index], this.opts.enabled ? this.palette : null) },
        ...(this.split?.captureList() ?? []).map((x) => ({ map: x.map, info: infoOf(x.product, x.slot, x.pal) })),
      ],
    };
  }

  private openSave() {
    document.querySelector('.cap-menu')?.remove();
    const m = document.createElement('div');
    m.className = 'cap-menu';
    m.innerHTML = `<div class="cap-box" role="dialog" aria-label="Guardar">
      <b>Guardar o compartir</b>
      <button type="button" data-c="imgv">🖼️ Imagen vertical (celu)</button>
      ${matchMedia('(pointer: coarse)').matches && !canMakeVideo() ? '' : `<button type="button" data-c="anim"${this.slots.length < 2 ? ' disabled' : ''}>🎞️ Animación (video)</button>`}
      <button type="button" data-c="link">🔗 Link de esta vista</button>
      <small>Con el producto, la hora local y UTC, los radares, la escala de colores y de km. Con la pantalla dividida sale con todos los paneles.</small>
      <p class="cap-msg" aria-live="polite"></p>
      <button type="button" class="cap-x" data-c="x">Cerrar</button></div>`;
    document.body.append(m);
    const msg = m.querySelector<HTMLElement>('.cap-msg')!;
    let busy = false;
    m.addEventListener('click', async (e) => {
      const c = (e.target as HTMLElement).closest<HTMLElement>('[data-c]')?.dataset.c;
      if (e.target === m || c === 'x') return busy ? undefined : m.remove();
      if (!c || busy) return;
      busy = true;
      try {
        if (c === 'imgv') {
          msg.textContent = 'Armando la imagen…';
          await saveImage(this.captureSource(), 'v');
          msg.textContent = 'Listo ✅';
        } else if (c === 'anim') {
          await saveAnimation(this.captureSource(), (f) => (msg.textContent = `Grabando la animación… ${Math.round(f * 100)} %`));
          msg.textContent = 'Listo ✅';
        } else if (c === 'link') {
          const r = await copyLink(shareLink(this.map, this.product?.id ?? 'reflectividad'));
          msg.textContent = r === 'copiado' ? 'Link copiado ✅' : r === 'compartido' ? 'Listo ✅' : '';
        }
      } catch (err) {
        msg.textContent = `No se pudo: ${(err as Error).message}`;
      } finally {
        busy = false;
      }
    });
  }

  /** Prende (o apaga) una capa desde afuera: los botones de la pantalla de inicio. */
  capa(k: 'enabled' | 'satelite' | 'rayos' | 'tormentasSat', on: boolean) {
    if (this.opts[k] !== on) this.setOption(k, on);
  }
  capaPrendida(k: 'enabled' | 'satelite' | 'rayos' | 'tormentasSat') {
    return this.opts[k];
  }

  /** Abre un link compartido: el producto (si existe). */
  openShared(product: string) {
    const ok = this.info?.products.some((x) => x.id === product);
    if (!ok) return;
    if (!this.opts.enabled) this.setOption('enabled', true);
    if (product !== this.opts.product) this.setOption('product', product as RadarProductId);
  }

  /**
   * ¿El eco está quieto en este punto? Mira hasta 6 barridos anteriores del mismo radar: todos con eco y con una
   * fuerza parecida (desvío ≤ 4 dB). La lluvia se mueve y cambia; el terreno y las antenas, no.
   */
  private async stillAt(product: string, f: RadarFrame, lng: number, lat: number, v: number): Promise<boolean> {
    const prev: RadarFrame[] = [];
    for (let i = this.index - 1; i >= 0 && prev.length < 6; i--) {
      const g = this.slots[i]?.frames.find((x) => x.radar === f.radar && x.id !== f.id && !prev.some((y) => y.id === x.id));
      if (g) prev.push(g);
    }
    if (prev.length < 4) return false;
    const vs = (await Promise.all(prev.map((g) => sampleAt(product, g.id, lng, lat, this.info!.nativeZoom)))).map((s) => s?.v ?? null);
    if (vs.some((x) => x === null)) return false;
    const all = [v, ...(vs as number[])];
    const m = all.reduce((a, b) => a + b, 0) / all.length;
    return Math.sqrt(all.reduce((a, b) => a + (b - m) ** 2, 0) / all.length) <= 4;
  }

  private async computeReading(lng: number, lat: number, tries: number): Promise<string> {
    const p = this.product;
    const cur = this.slots[this.index];
    if (!this.info || !p || !this.opts.enabled || !cur?.frames.length) return '';
    const ctxP = this.ctxAt(lng, lat);
    const fam = familyOf(p.id);
    const site = new Map(this.info.radars.map((r) => [r.code, r]));
    const km = (code: string) => {
      const r = site.get(code);
      if (!r) return Infinity;
      const dy = (lat - r.lat) * 111.2;
      const dx = (lng - r.lon) * 111.2 * Math.cos((lat * Math.PI) / 180);
      return Math.hypot(dx, dy);
    };
    let best: { v: number | null; f: RadarFrame; d: number; blockKm: number | null } | null = null;
    const near = cur.frames.filter((f) => km(f.radar) <= (f.rangeKm ?? this.rangeKm(p)));
    const covered = near.length > 0;
    const samples = await Promise.all(near.map((f) => sampleAt(p.id, f.id, lng, lat, this.info!.nativeZoom)));
    for (const [i, f] of near.entries()) {
      const d = km(f.radar);
      const s = samples[i];
      if (s === undefined) continue;
      const v = s.v;
      const better =
        !best ||
        (fam === 'z' || fam === 'acc' || fam === 'rot' ? (v ?? -Infinity) > (best.v ?? -Infinity) : (v !== null && best.v === null) || ((v === null) === (best.v === null) && d < best.d));
      if (better) best = { v, f, d, blockKm: s.blockKm };
    }
    const radarTxt = (f: RadarFrame) => `${esc(site.get(f.radar)?.name ?? f.radar)} a ${Math.round(km(f.radar))} km`;
    const kick = (f: RadarFrame) =>
      fam === 'acc' ? `${esc(accWhen(f, this.opts.acumHoras))} · ${radarTxt(f)}` : `${esc(p.short)} · ${hhmm(Date.parse(f.time))}${p.derived ? ' (calculado)' : ''} · ${radarTxt(f)}`;
    const open = this.moreOpen;
    const ctx = await ctxP;
    const around = (): string => section('Alrededor', this.ctxTiles(ctx, lng, lat));
    if (!covered) {
      // ¿Hay un radar que cubre el punto pero no tiene barrido reciente? (caído o atrasado): decirlo así.
      const silent = this.info.radars
        .map((r) => ({ r, d: km(r.code) }))
        .filter((x) => x.d <= this.rangeKm(p))
        .sort((a, b) => a.d - b.d)[0];
      if (silent) {
        const last = this.frames.filter((f) => f.radar === silent.r.code).map((f) => Date.parse(f.time)).sort((a, b) => b - a)[0];
        const since = last ? ` desde las ${hhmm(last)}` : '';
        return card({ kick: `${esc(p.short)} · radar ${esc(silent.r.name)}`, value: 'Sin dato reciente', sub: `El radar no publica barridos${since}. No se muestra un dato viejo.`, sections: [around()], notes: [], open });
      }
      // Sin radar, pero con rayos o un tope que sobresale: es una tormenta igual.
      const h = satHeadline(ctx);
      if (h && stormClass(ctx)) return card({ kick: `${esc(p.short)} · sin radar acá`, value: esc(h.value), word: esc(h.word), sub: `Ningún radar cubre este punto para ${esc(p.short)}: lo dicen los rayos y el satélite.`, sections: [around()], notes: h.notes, open });
      return card({ kick: esc(p.short), value: 'Fuera de alcance', sub: `Ningún radar cubre este punto para ${esc(p.short)}.`, sections: [around()], notes: [], open });
    }
    if (!best) {
      // Todavía no se cargó la tesela de ese lugar: se prueba de nuevo en un rato (pocas veces).
      if (tries >= 3) return '';
      await new Promise((r) => setTimeout(r, 1500));
      return this.computeReading(lng, lat, tries + 1);
    }
    const t = this.nowcastOn ? this.nowcaster?.trackAt(lng, lat) ?? null : null;
    const [storm, panes] = await Promise.all([this.stormParts(lng, lat, this.traceMin ? newestPerRadar(cur.frames) : cur.frames, t), this.panesTiles(lng, lat)]);
    const v = best.v;
    let o: { value: string; unit?: string; word?: string; est?: boolean };
    if (v === null)
      o = {
        value: fam === 'hdr' ? 'Sin señal' : fam === 'acc' ? 'Sin lluvia' : fam === 'rot' ? (p.id === 'divergencia' ? 'Sin divergencia' : 'Sin rotación') : 'Sin eco',
        word: fam === 'hdr' ? (this.traceMin ? `de granizo en los últimos ${this.traceMin} min` : storm.html ? 'en el barrido más bajo' : 'de granizo') : fam === 'acc' ? (this.opts.acumHoras === 1 ? 'en la última hora' : `en las últimas ${this.opts.acumHoras} horas`) : fam === 'rot' && this.traceMin ? `en los últimos ${this.traceMin} min` : '',
      };
    else if (fam === 'rr') {
      const r = rainRate(v, this.opts.lluviaZR, this.opts.lluviaTope);
      o = r < RR_MIN ? { value: 'Sin lluvia', word: `apreciable · ${Math.round(v)} dBZ` } : { value: `~${fmtRate(r)}`, unit: 'mm/h', word: `lluvia ${rateWord(r)}${this.opts.lluviaTope && v > HAIL_CAP_DBZ ? ', posible granizo' : ''}`, est: true };
    } else if (fam === 'acc') o = v < ACC_RANGE[0] ? { value: '< 0,5', unit: 'mm', est: true } : { value: `~${fmtMm(v)}`, unit: 'mm', word: accWord(v), est: true };
    else if (fam === 'rot')
      o = { value: num(v, 1), unit: '×10⁻³ s⁻¹', word: p.id === 'divergencia' ? divWord(v) : `${rotWord(v)}${this.opts.rotacionSentido === 'ambas' ? '' : ' ciclónica'}`, est: true };
    else if (fam === 'hdr') o = { value: `+${Math.round(v)}`, unit: 'dB', word: hailWord(v), est: true };
    else if (fam === 'z') o = { value: String(Math.round(v)), unit: 'dBZ', word: dbzWords(v) };
    else if (fam === 'v') {
      const rel = p.id === 'srv' ? ', respecto de la tormenta' : '';
      o = Math.abs(v) < 1
        ? { value: '~0', unit: 'm/s', word: `casi sin movimiento hacia o desde el radar${rel}`, est: Boolean(rel) }
        : { value: String(Math.round(Math.abs(v))), unit: 'm/s', word: `${v > 0 ? 'se aleja del radar' : 'se acerca al radar'}${rel}`, est: Boolean(rel) };
    }
    else o = { value: num(v, 1), unit: 'dB', word: 'ZDR' };
    // Si no es lluvia (nieve, aguanieve, hielo), decirlo: tipo según el perfil de temperatura del GFS.
    const tipo = (fam === 'z' || fam === 'rr') && v !== null && v >= 15 ? (ctx?.tipo ?? null) : null;
    const otherType = tipo && tipo !== 'lluvia' ? tipo : null;
    if (otherType) o = { ...o, word: `${PTYPE_WORD[otherType]}${o.word ? ` · ${o.word.replace(/^lluvia /, '')}` : ''}`, est: true };
    // Todo junto: con rayos cerca es tormenta aunque el radar la vea débil; con tope que sobresale, fuerte.
    let mixNotes: string[] = [];
    if (fam === 'z' || fam === 'rr') {
      // ¿Ruido? Eco quieto (mismo lugar y fuerza en los barridos anteriores de ese radar) o sin nube encima, y sin rayos.
      const noise = v !== null && !stormClass(ctx) ? noiseReasons(ctx, await this.stillAt(p.id, best.f, lng, lat, v)) : null;
      if (v !== null && noise) {
        o = { value: 'Probable ruido', word: `eco falso, no es lluvia · ${Math.round(v)} dBZ`, est: true };
        mixNotes = noise;
      } else if (v !== null) {
        const m = mixWord(o.word ?? '', v, ctx);
        o = { ...o, word: m.word };
        mixNotes = m.notes;
      } else if (stormClass(ctx)) {
        o = { ...o, word: 'pero hay rayos o un tope de tormenta cerca' };
        mixNotes = ctx ? stormWhy(ctx) : [];
      }
    }
    return card({
      kick: kick(best.f),
      ...o,
      word: o.word ? esc(o.word) : undefined,
      sub: best.blockKm && v !== null ? `Lo más ${fam === 'v' ? 'fuerte' : 'alto'} en ~${Math.round(best.blockKm)} km a la redonda: acercá el mapa para el punto exacto.` : '',
      sections: [storm.html, section('Paneles', panes), around()],
      notes: [
        ...mixNotes,
        ...storm.notes,
        `${esc(p.short)}: ${p.derived ? 'calculado por Nubento del' : 'observado en el'} barrido de las ${hhmm(Date.parse(best.f.time))} del radar ${radarTxt(best.f)} (WebMet · OHMC). ${best.blockKm ? '' : 'Valor de la celda (~1 km).'}`,
        p.derived?.kind === 'srv' ? `Velocidad relativa a la tormenta: ${esc(this.motionText())}${this.motion ? ` (mediana de ${this.motion.n} desplazamientos de núcleos del OHMC, ${hhmm(this.motion.from)}–${hhmm(this.motion.to)})` : ''}.` : '',
        this.rayosOn && this.rayos?.store.latest ? 'Rayos cerca: satélite GOES-19 (NOAA), ubicación aproximada, ±10 km.' : '',
        otherType ? 'Tipo de precipitación: según el perfil de temperatura del modelo GFS (método de Bourgouin, 2000, el de NOAA). Es lo que espera el modelo, no una medición.' : '',
      ],
      open,
    });
  }

  /** Si el «Detalle y fuentes» de la tarjeta quedó abierto (se mantiene al redibujar). */
  moreOpen = false;

  /** Pantalla dividida: el valor de cada panel en el punto tocado, en una línea por panel. */
  private async panesTiles(lng: number, lat: number): Promise<Tile[]> {
    const panes = this.split?.panesNow() ?? [];
    if (!panes.length || !this.info) return [];
    const site = new Map(this.info.radars.map((r) => [r.code, r]));
    const km = (code: string) => {
      const r = site.get(code);
      return r ? Math.hypot((lng - r.lon) * 111.2 * Math.cos((lat * Math.PI) / 180), (lat - r.lat) * 111.2) : Infinity;
    };
    const rows = await Promise.all(
      panes.map(async ({ n, product: p, frames }) => {
        const fam = familyOf(p.id);
        const near = frames.filter((f) => km(f.radar) <= (f.rangeKm ?? this.rangeKm(p))).sort((a, b) => km(a.radar) - km(b.radar));
        const k = `${n} · ${esc(p.short)}`;
        if (!near.length) return { k, v: 'fuera de alcance' };
        const ss = await Promise.all(near.map((f) => sampleAt(p.id, f.id, lng, lat, this.info!.nativeZoom)));
        const vals = ss.filter((x) => x !== undefined).map((x) => x!.v);
        if (!vals.length) return { k, v: 'cargando…' };
        // Reflectividad y derivados: el máximo de los radares; velocidad y ZDR: el radar más cercano con dato.
        const v = fam === 'z' || fam === 'rr' || fam === 'hdr' || fam === 'acc' || fam === 'rot' ? vals.reduce<number | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null) : (vals.find((x) => x !== null) ?? null);
        let t: string;
        if (v === null) t = fam === 'hdr' || fam === 'rot' ? 'sin señal' : fam === 'acc' ? 'sin lluvia' : 'sin eco';
        else if (fam === 'rot') t = `<strong>${esc(p.id === 'divergencia' ? divWord(v) : rotWord(v))}</strong>`;
        else if (fam === 'acc') t = v < ACC_RANGE[0] ? 'menos de 0,5 mm' : `<strong>~${fmtMm(v)} mm</strong> en ${this.opts.acumHoras} h`;
        else if (fam === 'z') t = `<strong>${Math.round(v)} dBZ</strong>`;
        else if (fam === 'v') t = Math.abs(v) < 1 ? '<strong>~0 m/s</strong>' : `<strong>${Math.round(Math.abs(v))} m/s</strong> ${v > 0 ? 'se aleja' : 'se acerca'}`;
        else if (fam === 'rr') {
          const r = rainRate(v, this.opts.lluviaZR, this.opts.lluviaTope);
          t = r < RR_MIN ? 'sin lluvia apreciable' : `<strong>~${fmtRate(r)} mm/h</strong>`;
        } else if (fam === 'hdr') t = `<strong>${esc(hailWord(v))}</strong>`;
        else t = `<strong>${v.toFixed(1)} dB</strong>`;
        return { k, v: t };
      }),
    );
    return rows;
  }

  /** Rayos cerca del punto tocado (observado por satélite). */
  /** Nota de la leyenda de nubes (null: capa apagada). */
  private satNote(): { when: string; vis: boolean; style: SatStyle } | null {
    if (!this.sat || !this.opts.satelite) return null;
    const f = this.sat.current();
    // «Foto» solo si es de día en el centro de lo que se mira (de noche el servidor pinta el infrarrojo).
    const c = this.map.getCenter();
    const vis = !!f?.vis && cosZenith(c.lat, c.lng, Date.parse(f.time)) > 0.05;
    const style = this.opts.satEstilo;
    const when = f ? hhmm(Date.parse(f.time)) : this.sat.error ? 'sin datos' : style === 'vapor' ? 'bajando…' : 'cargando…';
    return { when, vis: vis && style === 'foto', style };
  }

  /** Leyenda de la lluvia por satélite (null: capa apagada). */
  private satRrNote(): { info: SatRainInfo | null; when: string; everywhere: boolean } | null {
    if (!this.satRr || !this.opts.lluviaSat) return null;
    const f = this.satRr.current();
    return { info: this.satRr.rain, when: f ? hhmm(Date.parse(f.time)) : '', everywhere: !this.opts.enabled };
  }

  /** Lluvia estimada por satélite en el punto tocado (solo donde no hay radar). */
  private satRrTile(lng: number, lat: number): Tile | null {
    if (!this.satRr?.rain?.ok || !this.opts.lluviaSat) return null;
    const v = this.satRr.valueAt(lng, lat);
    if (v === undefined) return { k: 'Lluvia por satélite', v: '…', sub: 'estimada' };
    if (v === null) return null;
    if (v < this.satRr.rain.minMm) return { k: 'Precipitación por satélite', v: 'Nada', sub: this.opts.enabled ? 'estimada, sin radar acá' : 'estimada' };
    const tipo = this.satRr.typeAt(lng, lat) ?? 'lluvia';
    // Nieve y demás: los mm/h son de agua (lo que daría derretida).
    return tipo === 'lluvia'
      ? { k: 'Lluvia por satélite', v: `~${fmtRate(v)} mm/h`, sub: `${rateWord(v)} · estimada${this.opts.enabled ? ', sin radar acá' : ''}`, warn: v >= 10 }
      : { k: 'Precipitación por satélite', v: PTYPE_WORD[tipo], sub: `~${fmtRate(v)} mm/h de agua · estimada${this.opts.enabled ? ', sin radar acá' : ''}`, warn: true };
  }



  /** Leyenda de la inestabilidad (null: capa apagada). */
  private capeNote(): { info: DsiInfo | null; when: string; error: string | null } | null {
    if (!this.cape || !this.opts.capeSat) return null;
    const t = this.cape.info?.time;
    return { info: this.cape.info, when: t ? hhmm(Date.parse(t)) : '', error: this.cape.error };
  }

  /** Leyenda de tormentas fuertes por satélite (null: capa apagada). */
  private otNote(): { r: ReturnType<SatTopsLayer['current']>; when: string } | null {
    if (!this.satOt || !this.opts.tormentasSat) return null;
    const r = this.satOt.current();
    const t = this.satOt.frameTime();
    return { r, when: t ? hhmm(Date.parse(t)) : '' };
  }





  // ---------- animación ----------
  /** Ir a un cuadro (arrastrando la barra o con ‹ ›): se mueve todo, radar, rayos, seguimiento y paneles. */
  private stepTo(i: number) {
    const n = this.slots.length;
    if (n < 2) return;
    this.pause();
    this.animated = true;
    this.index = Math.min(n - 1, Math.max(0, i));
    this.apply();
  }

  private play() {
    if (this.slots.length < 2) return;
    this.playing = true;
    this.animated = true;
    if (this.index >= this.slots.length - 1) this.index = 0;
    this.apply();
    let hold = 0;
    let waited = 0;
    const tick = () => {
      if (!this.playing) return;
      const step = FRAME_MS;
      const last = this.index >= this.slots.length - 1;
      // Pausa en el último cuadro (el más reciente) antes de volver a empezar.
      if (last && ++hold < 3) return void (this.timer = window.setTimeout(tick, step));
      const next = last ? 0 : this.index + 1;
      const slot = this.slots[next];
      // No se pasa a un cuadro que todavía se está cargando (se vería a medias): se espera un poco, con tope.
      if (slot && this.opts.enabled && this.layers && !this.layers.isLoaded(slotKey(slot)) && waited < 3000) {
        waited += 150;
        if (waited >= 600) this.setLoadingHint(true);
        return void (this.timer = window.setTimeout(tick, 150));
      }
      waited = 0;
      hold = 0;
      this.setLoadingHint(false);
      this.index = next;
      this.showFrame();
      this.timer = window.setTimeout(tick, step);
    };
    this.timer = window.setTimeout(tick, FRAME_MS);
  }

  /** Paso liviano de la animación: cambia dos capas y el texto de la barra; nada más. */
  private showFrame() {
    const cur = this.slots[this.index];
    if (!cur || !this.layers || !this.product) return this.apply();
    // La ventana de cuadros cargados avanza con la animación: se suma el que viene y se suelta el que pasó.
    this.layers.sync(this.opts.enabled ? this.loadedSlots() : [], slotKey(cur), this.opts, this.product, this.lastVariant);
    const last = this.index === this.slots.length - 1;
    if (this.coresOn && this.opts.enabled) this.cores?.show(cur.frames, last);
    if (this.opts.enabled && this.opts.topes) this.tops?.show(this.cellData.topes(), cur.frames, last);
    if (this.split?.active) this.split.step(cur.time);
    // Los rayos acompañan al cuadro (si se eligió «con el radar»).
    this.rayos?.setRadarTime(this.index < this.slots.length - 1 ? cur.time : null);
    this.sat?.show(Boolean(this.opts.satelite), this.index < this.slots.length - 1 ? cur.time : null, this.slots[0]?.time ?? null, this.opts.satEstilo);
    this.satRr?.show(Boolean(this.opts.lluviaSat), this.index < this.slots.length - 1 ? cur.time : null, this.slots[0]?.time ?? null, undefined, !this.opts.enabled);
    this.satOt?.show(Boolean(this.opts.tormentasSat), this.index < this.slots.length - 1 ? cur.time : null);
    this.largos?.show(Boolean(this.opts.megarrayos), this.index < this.slots.length - 1 ? cur.time : null);
    this.tsat?.show(Boolean(this.opts.tormentasSat), this.index < this.slots.length - 1 ? cur.time : null);
    this.cape?.show(Boolean(this.opts.capeSat));
    // La hora de la imagen del satélite en la referencia acompaña a la animación.
    if (this.opts.satelite || this.opts.lluviaSat || this.opts.tormentasSat || this.opts.capeSat || this.opts.megarrayos) {
      const k = `${this.sat?.current()?.id}|${this.satRr?.current()?.id}|${this.satOt?.current()?.frame}`;
      if (k !== this.satLegendKey) {
        this.satLegendKey = k;
        this.legend.sat = this.satNote();
        this.legend.satRr = this.satRrNote();
        this.legend.ot = this.otNote();
        this.legend.largos = this.opts.megarrayos ? this.largos : null;
        this.legend.tsat = this.opts.tormentasSat ? this.tsat : null;
    this.legend.tsat = this.opts.tormentasSat ? this.tsat : null;
    this.legend.largos = this.opts.megarrayos ? this.largos : null;
    this.legend.tsat = this.opts.tormentasSat ? this.tsat : null;
    this.legend.cape = this.capeNote();
        this.legend.update(this.info, this.product, this.palette, this.opts, this.nowcastState(), this.rayosStats());
      }
    }
    this.render();
  }

  private setLoadingHint(on: boolean) {
    this.bar.classList.toggle('waiting', on);
  }

  private pause() {
    this.playing = false;
    this.setLoadingHint(false);
    clearTimeout(this.timer);
    this.render();
  }

  private setOption<K extends keyof RadarOptions>(k: K, v: RadarOptions[K], rerender = true) {
    this.opts = { ...this.opts, [k]: v };
    saveOptions(this.opts);
    if (k === 'filter' || k === 'range' || k === 'minutes' || k === 'acumHoras' || k === 'splitProducts' || k === 'rotacionTraza' || k === 'granizoTraza' || k === 'divergenciaTraza') void this.split?.refresh(true);
    if (k === 'product' || k === 'filter' || k === 'range') {
      // Otros barridos: se descartan los cuadros actuales y se piden los del producto nuevo.
      this.pause();
      this.animated = false;
      this.frames = [];
      this.slots = [];
      this.index = 0;
      this.apply();
      void this.refresh(true);
    } else if (k === 'opacity' && !rerender) return this.applyOpacity();
    else if (k === 'minutes' || k === 'acumHoras') void this.refresh(true);
    else if (k === 'rotacionTraza' || k === 'granizoTraza' || k === 'divergenciaTraza') this.rebuild();
    else if (k === 'enabled' && v) void this.refresh(true).then(() => this.apply());
    else this.apply();
    if (k === 'rayosMin' || k === 'rayosTiempo' || k === 'minutes') this.rayos?.kick();
    if (k === 'rayosGuardar') this.rayos?.retentionChanged();
    if (k === 'rayosDensidad') this.rayos?.render();
    // La opacidad mientras se arrastra no cambia nada del panel: no se lo rearma (sería 60 veces por segundo).
    if (!rerender) return;
    this.renderDialog();
    this.onChange();
  }

  // ---------- interfaz ----------
  /** Un toque en cualquier botón del menú (bandeja o galería): producto, capa, estilo de nubes, pantalla dividida… */
  private elegir(q: string) {
    if (q === 'guardar') return this.openSave();
    if (q === 'galeria' || q === 'opts') {
      this.tab = q === 'galeria' ? 'elegir' : 'radar';
      return this.openDialog(true);
    }
    if (q.startsWith('p:')) {
      const id = q.slice(2) as RadarProductId;
      // Tocar el producto que ya se ve apaga el radar; elegir uno con el radar apagado lo prende.
      if (id === this.opts.product) return this.setOption('enabled', !this.opts.enabled);
      if (!this.opts.enabled) this.setOption('enabled', true, false);
      return this.setOption('product', id);
    }
    if (q.startsWith('split:')) {
      const n = Number(q.slice(6)) as RadarOptions['split'];
      return this.setOption('split', this.opts.split === n ? 1 : n);
    }
    if (q.startsWith('estilo:')) {
      const v = q.slice(7) as RadarOptions['satEstilo'];
      if (this.opts.satelite && this.opts.satEstilo === v) return this.setOption('satelite', false);
      if (!this.opts.satelite) this.setOption('satelite', true, false);
      return this.setOption('satEstilo', v);
    }
    if (q === 'alertas') return void document.dispatchEvent(new CustomEvent('nb-alertas', { detail: !this.alertsShown }));
    if (q === 'rayosDensidad') {
      // Prender la densidad prende los rayos; apagarla vuelve a cada rayo.
      const on = !(this.opts.rayos && this.opts.rayosDensidad);
      if (on && !this.opts.rayos) this.setOption('rayos', true, false);
      return this.setOption('rayosDensidad', on);
    }
    if (q === 'rayos' && this.opts.rayos && this.opts.rayosDensidad) return this.setOption('rayosDensidad', false);
    const k = q as 'rayos' | 'nowcast' | 'topes' | 'satelite' | 'lluviaSat' | 'tormentasSat' | 'capeSat' | 'megarrayos' | 'enabled' | 'coverage';
    this.setOption(k, !this.opts[k]);
  }

  private bindUi() {
    this.bar.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-r]')?.dataset.r;
      if (a === 'play') this.playing ? this.pause() : this.play();
      if (a === 'opts') this.openDialog(true);
      if (a === 'on') this.setOption('enabled', true);
      if (a === 'prev' || a === 'next') this.stepTo(this.index + (a === 'next' ? 1 : -1));
      if (a === 'hist') {
        const i = HISTORY_MIN.indexOf(this.opts.minutes);
        this.setOption('minutes', HISTORY_MIN[(i + 1) % HISTORY_MIN.length]);
      }
      const q = (e.target as HTMLElement).closest<HTMLElement>('[data-q]')?.dataset.q;
      const cat = (e.target as HTMLElement).closest<HTMLElement>('[data-cat]')?.dataset.cat;
      if (cat) return this.toggleTray(cat as Categoria);
      if (a === 'live') return this.stepTo(this.slots.length - 1);
      if (q) this.elegir(q);
    });
    // En el celu, tocar el mapa cierra las fotos: queda más lugar para mirar.
    document.addEventListener('pointerdown', (e) => {
      if (this.tray && document.documentElement.dataset.modo === 'celu' && (e.target as Element).closest?.('.maplibregl-canvas-container')) this.toggleTray(this.tray);
    });
    // El selector de producto de un panel de la pantalla dividida.
    document.addEventListener('nb-split-product', (e) => {
      const { pane, product } = (e as CustomEvent<{ pane: number; product: RadarProductId }>).detail;
      // Panel 1: es el mapa principal.
      if (pane < 0) return this.setOption('product', product);
      const list = [...this.opts.splitProducts];
      list[pane] = product;
      this.setOption('splitProducts', list);
    });
    this.bar.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.r === 'seek') this.stepTo(Number(el.value));
    });
    this.dialog.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === this.dialog || t.closest('[data-r="close"]')) return this.openDialog(false);
      const q = t.closest<HTMLElement>('[data-q]')?.dataset.q;
      if (q) return this.elegir(q);
      const pal = t.closest<HTMLElement>('[data-pal]')?.dataset.pal;
      if (pal) return this.paletteAction(pal);
      const pe = t.closest<HTMLElement>('[data-pe]')?.dataset.pe;
      if (pe === 'add' || pe === 'del') return this.editDraft(t, pe);
      const tab = t.closest<HTMLButtonElement>('[data-tab]')?.dataset.tab;
      if (tab) {
        this.tab = tab as typeof this.tab;
        this.renderDialogHtml();
        this.dialog.querySelector('.rs-body')?.scrollTo(0, 0);
        return;
      }
      if (t.closest('[data-r="ray-hist"]')) {
        this.openDialog(false);
        return this.rayos?.openHistory();
      }
      const seg = t.closest<HTMLButtonElement>('[data-seg]');
      if (seg) {
        const k = seg.dataset.seg as SegKey;
        const num = k === 'split' || k === 'acumHoras' || k === 'rotacionTraza' || k === 'granizoTraza' || k === 'divergenciaTraza' || k === 'minutes' || k === 'nowcastMin' || k === 'nowcastThr' || k === 'rayosMin' || k === 'rayosGuardar';
        if (String(this.opts[k]) !== seg.value) this.setOption(k, (num ? Number(seg.value) : seg.value) as never);
      }
    });
    this.dialog.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.pal === 'file') return void this.readFile(el);
      if (el.dataset.pe) return this.editDraft(el, el.dataset.pe);
      if (el.name === 'palette') return this.choosePalette(el.value);
      const k = el.name as keyof RadarOptions;
      if (el.type === 'checkbox' && k in this.opts) this.setOption(k, el.checked as never);
    });
    this.dialog.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.name === 'opacity') {
        // Mientras se arrastra no se rearma el diálogo (perdía el scroll y el dedo): solo el número.
        const v = Number(el.value);
        const out = el.closest('label')?.querySelector('.muted');
        if (out) out.textContent = `${v} %`;
        this.setOption('opacity', v / 100, false);
      }
      if (el.dataset.pe === 'v' || el.dataset.pe === 'c') this.editDraft(el, el.dataset.pe, false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.dialog.hidden) return;
      if (this.view !== 'main') this.showView('main');
      else this.openDialog(false);
    });
  }

  // ---------- paletas ----------
  private choosePalette(id: string) {
    const p = this.product;
    if (!p) return;
    this.setOption('palettes', { ...this.opts.palettes, [familyOf(p.id)]: id });
  }

  private showView(v: 'main' | 'import' | 'edit') {
    this.view = v;
    this.palError = null;
    this.renderDialog();
    this.dialog.querySelector<HTMLElement>('.sheet')?.scrollTo(0, 0);
    this.dialog.querySelector<HTMLElement>(v === 'main' ? '[name="palette"]' : '[data-pal="back"]')?.focus();
  }

  private paletteAction(a: string) {
    const p = this.product;
    const pal = this.palette;
    if (!p || !pal) return;
    const range = productRange(p);
    if (a === 'back') return this.showView('main');
    if (a === 'import') return this.showView('import');
    if (a === 'new' || a === 'edit') {
      this.draft = draftFrom(pal, range, a === 'new' || !pal.custom);
      return this.showView('edit');
    }
    if (a === 'export') {
      const url = URL.createObjectURL(new Blob([pal.custom && pal.text ? pal.text : toPal(pal)], { type: 'text/plain' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: `${pal.name.replace(/[^\w\-áéíóúñ ]+/gi, '').trim() || 'paleta'}.pal` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (a === 'delete' && pal.custom) {
      if (!confirm(`¿Borrar la paleta "${pal.name}"? Solo está guardada en este navegador.`)) return;
      deleteCustom(pal.id);
      this.palVersion++;
      return this.choosePalette(OFFICIAL_ID);
    }
    if (a === 'save-import') return this.saveImport();
    if (a === 'save-edit') return this.saveDraft();
  }

  private async readFile(el: HTMLInputElement) {
    const file = el.files?.[0];
    if (!file) return;
    if (file.size > 200_000) {
      this.palError = 'El archivo es demasiado grande para ser una paleta.';
      return this.renderDialog();
    }
    const ta = this.dialog.querySelector<HTMLTextAreaElement>('[name="paltext"]')!;
    ta.value = await file.text();
    const name = this.dialog.querySelector<HTMLInputElement>('[name="palname"]')!;
    if (!name.value) name.value = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
  }

  private saveImport() {
    const p = this.product!;
    const text = this.dialog.querySelector<HTMLTextAreaElement>('[name="paltext"]')?.value ?? '';
    const name = this.dialog.querySelector<HTMLInputElement>('[name="palname"]')?.value.trim() || 'Paleta importada';
    try {
      const parsed = parsePal(text, { id: 'x', name, family: familyOf(p.id) });
      const id = saveCustom({ name, family: parsed.family, text });
      this.palVersion++;
      this.view = 'main';
      if (parsed.family !== familyOf(p.id)) {
        // Es para otro producto: queda elegida para ese y se avisa.
        this.opts = { ...this.opts, palettes: { ...this.opts.palettes, [parsed.family]: id } };
        saveOptions(this.opts);
        alert(`La paleta es de ${parsed.family === 'v' ? 'velocidad' : parsed.family === 'zdr' ? 'ZDR' : 'reflectividad'}: se va a usar cuando elijas ese producto.`);
        return this.renderDialog();
      }
      this.choosePalette(id);
    } catch (e) {
      this.palError = e instanceof PalError ? e.message : 'No se pudo leer la paleta.';
      // Se vuelve a dibujar conservando lo que escribió el usuario.
      this.renderDialog();
      this.dialog.querySelector<HTMLTextAreaElement>('[name="paltext"]')!.value = text;
      this.dialog.querySelector<HTMLInputElement>('[name="palname"]')!.value = name;
    }
  }

  /** Cambios en el editor. `redraw` false: solo se actualiza la vista previa (no se pierde el foco al escribir). */
  private editDraft(el: HTMLElement, what: string, redraw = true) {
    const d = this.draft;
    const p = this.product;
    if (!d || !p) return;
    const range = productRange(p);
    const name = this.dialog.querySelector<HTMLInputElement>('[name="palname"]');
    if (name) d.name = name.value;
    const i = Number(el.closest<HTMLElement>('[data-i]')?.dataset.i);
    const s = d.stops[i];
    if (what === 'add') {
      const last = d.stops[d.stops.length - 1];
      d.stops.push({ v: last ? Math.min(range[1], +(last.v + (range[1] - range[0]) / 10).toFixed(1)) : range[0], c: last ? [...last.c] : [0, 200, 0, 255] });
    } else if (what === 'del' && s) d.stops.splice(i, 1);
    else if (what === 'v' && s) s.v = Number((el as HTMLInputElement).value);
    else if (what === 'c' && s) setStopColor(s, (el as HTMLInputElement).value);
    else if (what === 'solid' && s) s.solid = (el as HTMLInputElement).checked;
    if (redraw && (what === 'add' || what === 'del')) return this.renderDialog();
    const prev = this.dialog.querySelector<HTMLElement>('.pal-prev');
    if (prev) prev.style.background = draftGradient(d, range);
  }

  private saveDraft() {
    const d = this.draft;
    const p = this.product;
    if (!d || !p) return;
    d.name = this.dialog.querySelector<HTMLInputElement>('[name="palname"]')?.value.trim() || 'Mi paleta';
    const valid = d.stops.filter((s) => Number.isFinite(s.v));
    if (valid.length < 2) {
      this.palError = 'Hacen falta al menos dos colores con su valor.';
      return this.renderDialog();
    }
    d.stops = valid;
    const id = saveCustom({ id: d.id, name: d.name, family: d.family, text: toPal(draftPalette(d)) });
    this.palVersion++;
    this.draft = null;
    this.view = 'main';
    this.choosePalette(id);
  }

  openDialog(open: boolean) {
    this.dialog.hidden = !open;
    if (!open) this.view = 'main';
    if (open) {
      this.renderDialog();
      this.dialog.querySelector<HTMLElement>('[data-r="close"]')?.focus({ preventScroll: true });
    }
  }

  /** Estructura de la barra: se arma una vez y después solo se actualiza (no se corta el arrastre del deslizador). */
  private skeleton() {
    if (this.bar.dataset.kind === 'on') return;
    this.bar.dataset.kind = 'on';
    this.bar.className = 'rbar';
    this.bar.innerHTML = `
      <div class="rb-top">
        <button type="button" class="rb-prod" data-q="galeria" aria-label="Elegir qué ver en el mapa"><span class="rb-img"></span><span class="rb-txt"><strong class="rb-name"></strong><span class="rtext" aria-live="polite"></span></span></button>
        <button type="button" class="rb-live" data-r="live" hidden>Ahora</button>
        <button type="button" class="rb-ico" data-q="guardar" aria-label="Guardar o compartir" title="Guardar o compartir">${ICO.guardar}</button>
      </div>
      <div class="rseek"><button type="button" class="rbtn play" data-r="play"></button>
        <button type="button" class="rstep" data-r="prev" aria-label="Cuadro anterior">‹</button>
        <div class="rb-line"><input type="range" data-r="seek" min="0" max="0" value="0" aria-label="Momento del radar"><p class="rb-hs"><span></span><span></span></p></div>
        <button type="button" class="rstep" data-r="next" aria-label="Cuadro siguiente">›</button>
        <button type="button" class="rmini" data-r="hist"></button></div>
      <div class="rb-tray" hidden></div>
      <div class="rtabs" role="toolbar" aria-label="Qué ver en el mapa">${CATEGORIAS.map((c) => `<button type="button" data-cat="${c.id}" aria-expanded="false">${ICO[c.id]}<span>${c.nombre}</span></button>`).join('')}</div>`;
    this.quickKey = '';
    // Lo que va debajo de la barra (p. ej. el historial de rayos) se acomoda a su alto.
    this.barObs ??= new ResizeObserver(() => document.documentElement.style.setProperty('--rbar-b', `${Math.round(this.bar.getBoundingClientRect().bottom)}px`));
    this.barObs.observe(this.bar);
  }

  private quickKey = '';
  private barObs: ResizeObserver | null = null;
  /** Alertas del SMN dibujadas en el mapa (las maneja main.ts; acá solo el botón rápido). */
  private alertsShown = false;

  setAlertsShown(on: boolean) {
    this.alertsShown = on;
    this.renderQuick();
  }

  /** Categoría desplegada debajo de la barra. En la compu arranca abierta (hay lugar). */
  private tray: Categoria | null = ((v) => (v === null ? (document.documentElement.dataset.modo === 'compu' ? 'radar' : null) : CATEGORIAS.some((c) => c.id === v) ? (v as Categoria) : null))(localStorage.getItem(LS_TRAY));

  private toggleTray(c: Categoria) {
    this.tray = this.tray === c ? null : c;
    localStorage.setItem(LS_TRAY, this.tray ?? '');
    this.renderQuick();
  }

  /** ¿Está prendido lo que hace este botón? */
  private prendido(q: string): boolean {
    const o = this.opts;
    if (q.startsWith('p:')) return o.enabled && o.product === q.slice(2);
    if (q.startsWith('estilo:')) return o.satelite && o.satEstilo === q.slice(7);
    if (q.startsWith('split:')) return o.split === Number(q.slice(6));
    if (q === 'alertas') return this.alertsShown;
    if (q === 'rayos') return o.rayos && !o.rayosDensidad;
    if (q === 'rayosDensidad') return o.rayos && o.rayosDensidad;
    return Boolean(o[q as keyof RadarOptions]);
  }

  /** Todo lo que se puede ver, por categoría: los productos del radar y las capas. */
  private opciones(c: Categoria): { q: string; esc: string; nombre: string; frase: string; calc?: boolean }[] {
    if (c === 'radar') return (this.info?.products ?? []).map((x) => ({ q: `p:${x.id}`, esc: x.id, nombre: x.short, frase: FRASE[x.id] ?? x.name, calc: Boolean(x.derived) }));
    return CAPAS[c];
  }

  private paletaDe = (id: string): Palette | null => {
    const x = this.info?.products.find((p) => p.id === id);
    return x ? selectedPalette(x, this.opts.palettes[familyOf(x.id)]) : null;
  };

  /** Bandeja y pestañas: se rearman solo si cambió algo (render() corre en cada paso de la animación). */
  private renderQuick() {
    const host = this.bar.querySelector<HTMLElement>('.rb-tray');
    if (!host || !this.info?.products.length) return;
    const o = this.opts;
    const todas = CATEGORIAS.map((c) => ({ c: c.id, on: this.opciones(c.id).filter((x) => this.prendido(x.q)) }));
    const tema = document.documentElement.dataset.theme;
    const key = `${this.tray}|${tema}|${o.enabled}|${o.product}|${JSON.stringify(o.palettes)}|${this.palVersion}|${todas.map((t) => t.on.map((x) => x.q)).join()}`;
    if (key === this.quickKey) return;
    this.quickKey = key;
    for (const b of this.bar.querySelectorAll<HTMLElement>('[data-cat]')) {
      b.setAttribute('aria-expanded', String(b.dataset.cat === this.tray));
      b.classList.toggle('hay', todas.find((t) => t.c === b.dataset.cat)!.on.length > 0);
    }
    this.bar.querySelector('.rb-img')!.innerHTML = o.enabled ? escenaImg(o.product, true) : ICO.radar;
    host.hidden = !this.tray;
    document.documentElement.classList.toggle('rb-abierta', Boolean(this.tray));
    // Conservar adónde se deslizó.
    const x = host.dataset.de === this.tray ? (host.firstElementChild?.scrollLeft ?? 0) : 0;
    host.dataset.de = this.tray ?? '';
    host.innerHTML = this.tray
      ? `<div class="rb-tiles" role="group">${this.opciones(this.tray)
          .map((t) => `<button type="button" class="rt" data-q="${t.q}" aria-pressed="${this.prendido(t.q)}" title="${esc(t.frase)}">${escenaImg(t.esc, true)}<span>${esc(t.nombre)}</span></button>`)
          .join('')}${this.tray === 'mas' ? `<button type="button" class="rt rt-ico" data-q="opts">${ICO.opciones}<span>Opciones</span></button>` : ''}</div>`
      : '';
    if (host.firstElementChild) host.firstElementChild.scrollLeft = x;
    pintarEscenas(this.bar, this.paletaDe);
  }

  private render() {
    this.skeleton();
    const sim = this.info?.simulation ? '<span class="sim">SIMULACIÓN</span>' : '';
    const cur = this.slots[this.index];
    let text = '';
    if (!this.opts.enabled) text = cur ? `<strong>${hhmm(cur.time)}</strong> · ${ago(cur.time, Date.now())}` : 'Tocá para elegir qué ver';
    else if (this.error && !cur) text = `<span class="warn">Radar no disponible</span><span class="muted"> · ${esc(this.error)}</span>`;
    else if (!this.info || (this.loading && !cur)) text = '<span class="muted">Cargando radar…</span>';
    else if (!this.codes) text = '<span class="muted">No hay radares que cubran esta zona</span>';
    else if (!cur || !cur.frames.length) text = '<span class="muted">Sin barridos recientes en esta zona</span>';
    else {
      const p = this.product!;
      const max = Math.max(...cur.frames.map((f) => f.max ?? -Infinity));
      const min = Math.min(...cur.frames.map((f) => f.min ?? Infinity));
      let hint = '';
      if (p.derived?.kind === 'granizo') hint = this.traceMin ? ` · traza de ${this.traceMin} min` : ' · solo radares RMA';
      if (p.derived?.kind === 'rotacion' || p.derived?.kind === 'divergencia') hint = this.traceMin ? ` · traza de ${this.traceMin} min` : ' · hasta ~117 km de cada radar';
      else if (p.unit === 'dBZ' && Number.isFinite(max) && max >= 11) hint = ` · máx. ${Math.round(max)} dBZ`;
      if (p.derived?.kind === 'lluvia' && Number.isFinite(max) && max >= 11) hint = ` · hasta ~${fmtRate(rainRate(max, this.opts.lluviaZR, this.opts.lluviaTope))} mm/h`;
      if (p.unit === 'm/s' && Number.isFinite(max) && Number.isFinite(min)) hint = ` · hasta ${Math.round(Math.max(max, -min))} m/s`;
      if (p.derived?.kind === 'srv') hint = ` · ${esc(this.motionText())}`;
      if (p.derived?.kind === 'acumulado') {
        const h = this.opts.acumHoras;
        const low = cur.frames.some((f) => (f.acc?.[h]?.coverage ?? 1) < 0.8);
        hint = low ? ' · <span class="warn">faltan barridos: puede quedar corto</span>' : '';
        text = `<strong>${h} h hasta las ${hhmm(cur.time)}</strong><span class="muted"> · ${ago(cur.time, Date.now())}${hint}${this.opts.filter ? '' : ' · sin filtrar'}</span>`;
        hint = '';
      }
      const raw = (p.filterable && !this.opts.filter ? ' · sin filtrar' : '') + (this.range === 'largo' ? ' · largo alcance' : '');
      if (p.derived?.kind !== 'acumulado') text = `<strong>${hhmm(cur.time)}</strong><span class="muted"> · ${ago(cur.time, Date.now())}${hint}${raw}</span>`;
    }
    const warn = this.error && cur ? ` <span class="warn" title="${esc(this.error)}">⚠</span>` : '';
    const rtext = this.bar.querySelector('.rtext')!;
    rtext.innerHTML = sim + text + warn;
    const nombre = this.opts.enabled ? (this.product?.name ?? 'Radar') : 'Radar apagado';
    const nm = this.bar.querySelector('.rb-name')!;
    if (nm.textContent !== nombre) nm.textContent = nombre;
    this.renderQuick();
    // Durante la animación no se anuncia cada cuadro con el lector de pantalla.
    rtext.setAttribute('aria-live', this.playing ? 'off' : 'polite');

    const n = this.slots.length;
    const play = this.bar.querySelector<HTMLButtonElement>('.play')!;
    play.disabled = n < 2;
    play.setAttribute('aria-label', this.playing ? 'Pausar animación' : 'Animar los últimos minutos');
    // El ícono se reescribe solo si cambió (render() corre en cada paso de la animación).
    if (play.dataset.state !== String(this.playing)) {
      play.dataset.state = String(this.playing);
      play.innerHTML = this.playing
        ? '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>'
        : '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l12-7.5z"/></svg>';
    }
    const seek = this.bar.querySelector<HTMLInputElement>('[data-r="seek"]')!;
    const row = this.bar.querySelector<HTMLElement>('.rseek')!;
    row.hidden = n < 2 && !this.loading;
    this.bar.querySelector<HTMLElement>('[data-r="live"]')!.hidden = n < 2 || this.playing || this.index >= n - 1;
    const hs = row.querySelectorAll('.rb-hs span');
    hs[0].textContent = n > 1 ? hhmm(this.slots[0].time) : '';
    hs[1].textContent = n > 1 ? hhmm(this.slots[n - 1].time) : '';
    for (const b of row.querySelectorAll<HTMLButtonElement>('.rstep')) b.disabled = n < 2 || (b.dataset.r === 'prev' ? this.index <= 0 : this.index >= n - 1);
    const hb = row.querySelector<HTMLButtonElement>('[data-r="hist"]')!;
    const m = this.opts.minutes;
    const hTxt = m < 60 ? `${m} min` : `${m / 60} h`;
    if (hb.textContent !== hTxt) {
      hb.textContent = hTxt;
      hb.title = hb.ariaLabel = `La barra llega ${hTxt} para atrás. Tocá para cambiar (hasta 6 h).`;
    }
    // Acumulado y traza de rotación son un solo cuadro: no hay para dónde ir.
    hb.hidden = this.product?.derived?.kind === 'acumulado' || this.traceMin > 0;
    seek.max = String(Math.max(0, n - 1));
    if (document.activeElement !== seek || this.playing) seek.value = String(this.index);
    // Cuánto va pintado y una marca por cada barrido.
    seek.style.setProperty('--p', String(n > 1 ? this.index / (n - 1) : 1));
    seek.style.setProperty('--n', String(Math.max(1, n - 1)));
    seek.setAttribute('aria-valuetext', cur ? hhmm(cur.time) : '');
  }

  /** Rearma el diálogo sin perder dónde estaba: posición del scroll y control enfocado. */
  private renderDialog() {
    if (this.dialog.hidden) return;
    const sheet = this.dialog.querySelector<HTMLElement>('.rs-body, .sheet');
    const top = sheet?.scrollTop ?? 0;
    const a = document.activeElement as HTMLElement | null;
    const sel = a && this.dialog.contains(a) ? focusSelector(a) : null;
    this.renderDialogHtml();
    const next = this.dialog.querySelector<HTMLElement>('.rs-body, .sheet');
    if (next && sheet) next.scrollTop = top;
    if (sel) this.dialog.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  }

  private renderDialogHtml() {
    const p = this.product;
    if (this.view === 'import' && p) return void (this.dialog.innerHTML = importView(p, this.palError));
    if (this.view === 'edit' && p && this.draft) return void (this.dialog.innerHTML = editorView(this.draft, productRange(p), p.unit, this.palError));
    const o = this.opts;
    const sw = (name: keyof RadarOptions, label: string, help: string, disabled = false) =>
      optRow(`r-${name}`, SUB[name] ? `${label}<small>${SUB[name]}</small>` : label, help, `<input type="checkbox" class="switch" name="${name}" ${o[name] && !disabled ? 'checked' : ''} ${disabled ? 'disabled' : ''}>`, 'label');
    const seg = (k: SegKey, items: [string, string, boolean?][], cls = '') =>
      `<div class="seg ${cls}" role="group">${items
        .map(([v, l, off]) => `<button type="button" data-seg="${k}" value="${v}" aria-pressed="${String(o[k]) === v}" ${off ? 'disabled' : ''}>${l}</button>`)
        .join('')}</div>`;
    const sim = this.info?.simulation
      ? '<p class="simnote"><strong>Modo simulación:</strong> las tormentas son inventadas para probar la interfaz. No son datos reales.</p>'
      : '';
    const tabs: [typeof this.tab, string][] = [['elegir', 'Qué ver'], ['radar', 'Radar'], ['imagen', 'Imagen'], ['tormentas', 'Tormentas'], ['rayos', 'Rayos']];
    const body = { elegir: () => this.tabElegir(), radar: () => this.tabRadar(sw, seg), imagen: () => this.tabImagen(sw, seg), tormentas: () => this.tabTormentas(sw, seg), rayos: () => this.tabRayos(sw, seg) }[this.tab]();
    this.dialog.innerHTML = `
      <div class="rsheet" role="document">
        <header class="rs-top"><h2>${this.tab === 'elegir' ? '¿Qué querés ver?' : 'Opciones'}</h2><button type="button" class="rs-x" data-r="close">Listo</button>
          <div class="rs-tabs" role="tablist">${tabs.map(([id, l]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${this.tab === id}">${l}</button>`).join('')}</div></header>
        <div class="rs-body">${sim}${body}</div>
      </div>`;
    pintarEscenas(this.dialog, this.paletaDe);
  }

  /** Galería: todo lo que se puede poner en el mapa, con una foto de cómo se ve y qué es en una frase. */
  private tabElegir(): string {
    return `${CATEGORIAS.map(
      (c) => `<section class="ga"><h3>${c.titulo}</h3><p>${c.bajada}</p><div class="ga-g">${this.opciones(c.id)
        .map(
          (t) => `<button type="button" class="ga-c" data-q="${t.q}" aria-pressed="${this.prendido(t.q)}">${escenaImg(t.esc)}<b>${esc(t.nombre)}</b><span>${esc(t.frase)}${t.calc ? ' <i>Estimado por Nubento.</i>' : ''}</span></button>`,
        )
        .join('')}</div></section>`,
    ).join('')}<p class="muted small ga-pie">Las fotos son una tormenta inventada sobre el AMBA, siempre la misma, para comparar cómo se ve cada cosa: no son datos reales. Mapa © OpenMapTiles, © OpenStreetMap.</p>`;
  }

  private tabRadar(sw: SwFn, seg: SegFn): string {
    const p = this.product;
    const pal = this.palette;
    const prod = p
      ? `<figure class="hero">${escenaImg(p.id)}<figcaption><b>${esc(p.name)}</b><span>${esc(FRASE[p.id] ?? '')}</span><button type="button" class="chipbtn" data-tab="elegir">Cambiar</button></figcaption></figure>
        <details class="mas-info"><summary>Cómo se lee y sus límites</summary><p>${esc(p.help)}</p>${p.note ? `<p class="muted">${esc(p.note)}</p>` : ''}${p.derived ? '<p class="muted">Lo calcula Nubento con los datos del radar: es una estimación.</p>' : ''}<p class="muted">La foto es una tormenta de ejemplo, inventada.</p></details>`
      : '';
    const range = p
      ? optCol(
          'r-range',
          'Alcance',
          p.longRange
            ? 'Largo usa el barrido de vigilancia de los radares: ve casi el doble de lejos pero con menos detalle (los núcleos se ven más gruesos). Sirve para ver tormentas que todavía están lejos. Normal es el de siempre, con más detalle.'
            : 'El largo alcance existe solo para reflectividad (Z máx y Z 0,5°): este producto usa el normal.',
          seg('range', [['normal', 'Normal · 240 km'], ['largo', `Largo · ~${p.longRangeKm ?? 450} km`, !p.longRange]]),
        )
      : '';
    return `
      ${prod}
      ${grupo('Este producto', `${
        p?.derived?.kind === 'acumulado'
          ? `${optCol(
              'r-acc',
              'Acumulado de',
              '<p>Cuánta lluvia se suma: la de la última hora, las últimas 3 horas o el último día (24 h), hasta el barrido más reciente de cada radar.</p><p class="muted">3 horas suma ~20 barridos por radar. 24 horas suma ~160 y se calcula con menos detalle (~2,5 km por píxel): la primera vez puede tardar un minuto; después se suma solo lo nuevo.</p>',
              seg('acumHoras', [['1', '1 hora'], ['3', '3 horas'], ['24', '24 horas']]),
            )}`
          : ''
      }
      ${
        p?.derived?.kind === 'rotacion'
          ? `${optCol(
              'r-rtraza',
              'Traza',
              '<p>Lo más fuerte de cada punto en los últimos minutos, todo junto: queda dibujado el camino que hizo cada rotación (como las «rotation tracks» del servicio meteorológico de EE. UU.). Sin traza: el barrido de cada momento, y se puede animar.</p><p class="muted">Con traza se calculan muchos barridos a la vez: la primera vez tarda más.</p>',
              seg('rotacionTraza', [['0', 'No'], ['30', '30 min'], ['60', '1 h'], ['90', '1 h 30']]),
            )}
      ${optCol(
        'r-rsent',
        'Sentido',
        '<p><strong>Ciclónica:</strong> la de los mesociclones de las superceldas; en el hemisferio sur gira en sentido horario.</p><p><strong>Las dos:</strong> también la anticiclónica (antihoraria acá), que es menos común y suele ser más débil.</p>',
        seg('rotacionSentido', [['ciclonica', 'Ciclónica'], ['ambas', 'Las dos']]),
      )}
      ${sw('rotacionFondo', 'Tormenta en gris debajo', 'La reflectividad del mismo barrido en gris, para ver en qué parte de la tormenta está la rotación. Apagado: solo la rotación.')}
      ${sw('rotacionEco', `Solo con eco (≥ ${ROT_MIN_DBZ} dBZ)`, 'Donde no hay lluvia la velocidad Doppler es casi todo ruido y daría rotaciones falsas. Encendido, se calcula solo donde hay eco. Apagado: en todos lados, con más falsas alarmas.')}`
          : ''
      }
      ${
        p?.derived?.kind === 'divergencia'
          ? `${optCol(
              'r-dtraza',
              'Traza',
              '<p>Lo más fuerte de cada punto en los últimos minutos, todo junto: queda el camino de las ráfagas de cada tormenta. Sin traza: el barrido de cada momento, y se puede animar.</p><p class="muted">Con traza se calculan muchos barridos a la vez: la primera vez tarda más.</p>',
              seg('divergenciaTraza', [['0', 'No'], ['30', '30 min'], ['60', '1 h'], ['90', '1 h 30']]),
            )}
      ${sw('rotacionFondo', 'Tormenta en gris debajo', 'La reflectividad del mismo barrido en gris (la misma opción que en Rotación). Apagado: solo la divergencia.')}
      ${sw('rotacionEco', `Solo con eco (≥ ${ROT_MIN_DBZ} dBZ)`, 'Sin lluvia la velocidad Doppler es casi todo ruido (la misma opción que en Rotación). Encendido, se calcula solo donde hay eco.')}`
          : ''
      }
      ${
        p?.derived?.kind === 'lluvia' || p?.derived?.kind === 'acumulado'
          ? `${optCol(
              'r-zr',
              'Fórmula Z‑R',
              `<p>Cómo se pasa de reflectividad a lluvia (Z = a·R^b).</p><p><strong>Convectiva</strong> (WSR-88D, Z = 300·R^1,4): la que usa el servicio meteorológico de EE. UU. en tormentas.</p><p><strong>Marshall‑Palmer</strong> (Z = 200·R^1,6): lluvia pareja, estratiforme (frentes, lloviznas largas).</p><p class="muted">Ninguna es exacta: el tamaño de las gotas cambia de una lluvia a otra.</p>`,
              seg('lluviaZR', [['conv', 'Convectiva'], ['mp', 'Marshall‑Palmer']]),
            )}
      ${sw('lluviaTope', 'Tope de granizo', `Por encima de ${HAIL_CAP_DBZ} dBZ suele haber granizo: devuelve mucho más eco que el agua que trae y la lluvia saldría inflada. Encendido, se calcula como si fueran ${HAIL_CAP_DBZ} dBZ (~${fmtRate(rainRate(HAIL_CAP_DBZ, this.opts.lluviaZR, true))} mm/h), como hace el WSR-88D.`)}`
          : p?.derived?.kind === 'granizo'
          ? `${optCol(
              'r-gtraza',
              'Traza',
              '<p>Lo más fuerte de la señal de granizo en cada punto en los últimos minutos, todo junto: queda la franja por donde pasó el granizo («hail swath»). Sin traza: el barrido de cada momento, y se puede animar.</p><p class="muted">Es la señal del radar (HDR), no granizo medido en el suelo. Con traza se calculan muchos barridos: la primera vez tarda más.</p>',
              seg('granizoTraza', [['0', 'No'], ['30', '30 min'], ['60', '1 h'], ['90', '1 h 30']]),
            )}
      ${sw('granizoPoh', 'Granizo por tormenta', 'Rayado sobre cada núcleo de tormenta con la probabilidad de granizo (POH) o el tamaño aproximado (MESH); al tocarlo, los dos. Se calcula con el núcleo y la altura del eco que publica el OHMC (procesa todas las elevaciones del radar) y las isotermas de 0 °C y −20 °C del modelo GFS. Es una estimación orientativa: el perfil de la tormenta se arma con dos puntos y puede quedarse corto. Probabilidad desde 30 %, tamaño desde 0,5 cm.')}
      ${this.opts.granizoPoh ? optCol('r-gcol', 'Colorear por', `<p><strong>Probabilidad:</strong> qué tan probable es que caiga granizo (de cualquier tamaño).</p><p><strong>Tamaño:</strong> el diámetro máximo esperado, en cm: ${HAIL_SIZES.map((c, i) => `${c.label.replace(' cm', '')}${HAIL_SIZES[i + 1] ? `–${HAIL_SIZES[i + 1].label.replace(' cm', '')}` : ' o más'} cm ${c.name} (${c.ref})`).join(' · ')}.</p>`, seg('granizoColor', [['poh', 'Probabilidad'], ['mesh', 'Tamaño']])) : ''}
      ${sw('granizoFondo', 'Tormenta en gris debajo', 'La reflectividad del mismo barrido en gris, para ver dónde está la tormenta y en qué parte de ella está la señal. Apagado: solo la señal.')}
      ${sw('granizoEco', `Solo con eco fuerte (≥ ${HAIL_MIN_DBZ} dBZ)`, `El granizo casi siempre viene con reflectividad alta. Encendido, no se marca nada por debajo de ${HAIL_MIN_DBZ} dBZ: evita falsas señales en lluvia común cuando el ZDR del radar está un poco descalibrado (un error de 0,5 dB ya alcanza). Apagado: el índice HDR puro, más sensible y con más falsas alarmas.`)}`
          : ''
      }
`)}
      ${p && pal ? grupo('Colores', paletteSection(p, pal)) : ''}
      ${grupo('Tiempo, alcance y pantalla', `${range}
      ${optCol('r-minutes', 'Hasta cuándo para atrás', 'Hasta dónde llega la barra de tiempo (▶ y arrastrar). Más horas: tarda un poco más en cargar.', seg('minutes', [['30', '30 min'], ['60', '1 h'], ['120', '2 h'], ['180', '3 h'], ['360', '6 h']]))}
      ${optCol(
        'r-split',
        'Pantalla dividida',
        '<p>Ver la misma tormenta con distintos productos a la vez: 2 o 4 paneles, todos con el mismo lugar, zoom y hora. El producto de cada panel se elige en su etiqueta.</p><p class="muted">Cada panel es otro mapa: en celulares viejos puede andar más lento.</p>',
        seg('split', [['1', 'Uno'], ['2', 'Dos'], ['4', 'Cuatro']]),
      )}
      ${sw('enabled', 'Mostrar radar', 'Lo que observan los radares meteorológicos ahora (WebMet · OHMC).')}`)}
      <p class="muted small">El radar muestra lo que ya está pasando, no un pronóstico. Fuente: ${this.info ? esc(this.info.attribution.replace(/<[^>]+>/g, '')) : 'WebMet · OHMC'}.</p>`;
  }

  private tabImagen(sw: SwFn, seg: SegFn): string {
    const o = this.opts;
    return `${grupo('Cómo se pinta', `
      <label class="opt col"><span class="ot"><strong>Opacidad</strong> <span class="muted">${Math.round(o.opacity * 100)} %</span></span>
        <input type="range" name="opacity" min="20" max="100" step="5" value="${Math.round(o.opacity * 100)}"></label>
      ${sw('hiRes', 'Hi-Res', 'Estima valores entre las celdas del radar y dibuja el doble de puntos: se ve más fino. No baja más datos. Ojo: WebMet publica una grilla de ~1,2 km, así que el detalle extra es interpolado, no medido.')}
      ${sw('smooth', 'Suavizado', 'Bordes redondeados en vez de cuadraditos. Es solo visual: no agrega información.')}
      ${sw('keepPeaks', 'Conservar núcleos', 'Con el mapa alejado, cada punto muestra lo más intenso de su zona, armado con las imágenes de detalle. Así un núcleo de granizo no desaparece al ver todo el país (WebMet manda imágenes promediadas que lo esconden). Baja algo más de datos. En ZDR no se aplica.')}
      `)}${grupo('Varios radares juntos', `
      ${optCol(
        'r-merge',
        'Superposición',
        'Donde se pisan dos radares se combinan en una sola imagen. «Máximo» muestra lo más intenso que ve cualquiera de los dos (lo usual en mosaicos de reflectividad). «Más cercano» usa el que mira más de cerca y más bajo. Velocidad y ZDR usan siempre el más cercano: mezclar dos radares ahí no tiene sentido físico.',
        seg('merge', [['max', 'Máximo'], ['nearest', 'Más cercano']]),
      )}
      ${sw('coverage', 'Cobertura', 'Dibuja hasta dónde ve cada radar. Fuera de esos círculos no hay dato de radar.')}
      `)}
      <p class="muted small">El mapa de fondo se cambia en Ajustes → Mapa.</p>`;
  }

  private tabTormentas(sw: SwFn, seg: SegFn): string {
    const o = this.opts;
    return `${grupo('Hacia dónde van', `
      ${sw('nowcast', 'Seguimiento', 'Para cada núcleo de tormenta: por dónde pasó en los últimos ~20 min (línea gris, observado en los barridos) y hacia dónde iría si sigue igual (zona sombreada o línea punteada). Lo de adelante es una estimación, no un dato observado ni un pronóstico del SMN: no sabe si la tormenta va a crecer, debilitarse o desaparecer. Solo en reflectividad y en el último cuadro. Donde no llega el radar, o con el radar apagado, sigue las tormentas con rayos por satélite (GOES-19), con el mismo dibujo.')}
      ${
        o.nowcast
          ? `${optCol('r-nthr', 'Umbral', 'Qué núcleos seguir: solo las tormentas fuertes (menos líneas) o todo lo que pase 35 dBZ.', seg('nowcastThr', [['45', `Fuertes · ${NOWCAST_DBZ}+ dBZ`], ['35', 'Todas · 35+ dBZ']]))}
      ${optCol('r-nmin', 'Proyección', 'Hasta cuántos minutos hacia adelante dibujar hacia dónde iría.', seg('nowcastMin', [['30', '30 min'], ['60', '1 h']]))}
      ${optCol('r-nsty', 'Estilo', 'Zona: por dónde podría pasar, más ancha cuanto menos segura es la medida. Línea: el camino más probable, con marcas cada 15 min. Frente: el ancho de la tormenta cada 15 min. Todo se achica al alejar el mapa.', seg('nowcastStyle', [['ambas', 'Zona y línea'], ['zona', 'Zona'], ['linea', 'Línea'], ['barras', 'Frente']]))}
      ${sw('nowcastEtiqueta', 'dBZ, rumbo y velocidad', 'Debajo de cada tormenta: su reflectividad máxima y hacia dónde va y a qué velocidad («ENE a 50 km/h»: hacia el este-noreste). Medido con los últimos barridos: es una estimación.')}
      ${sw('nowcastQc', 'Control de calidad', 'No sigue lo que parece eco falso del radar: franjas finas (interferencia), manchas fuertes sin lluvia alrededor (terreno, aves, insectos), ecos quietos pegados al radar y núcleos que no estaban en el barrido anterior. Apagado: sigue todo lo que pase el umbral.')}`
          : ''
      }
      `)}${grupo('Datos de cada una', `
      ${sw('nowcastCeldas', 'Datos de cada tormenta', `<p>Al tocar una tormenta: su máximo, el tope del eco, hasta dónde llegan los 45 dBZ, el granizo estimado (probabilidad, tamaño y densidad de VIL) y, si se la sigue, su movimiento, tendencia, tamaño y rayos por minuto. Si varios núcleos se tocan, se muestra el sistema entero. Con el seguimiento prendido, arriba de cada tormenta van sus rayos por minuto (satélite GOES-19) y si suben o bajan.</p><p><strong>Salto de rayos:</strong> cuando el ritmo de rayos sube de golpe (más de 2 veces lo que variaba en los 10 min anteriores, método «2σ» de Schultz y otros, 2009, y al menos ${JUMP_MIN_RATE} rayos/min). Suele adelantarse 10–30 min a granizo, viento fuerte o un tornado. Es un aviso de intensificación, no una garantía.</p><p class="muted">Necesita 20 min de rayos sin huecos. El satélite ve algo menos rayos que las redes en tierra y ubica cada uno con ±10 km de error.</p>`)}
      ${sw('topes', 'Topes de las tormentas', '<p>Un punto sobre cada tormenta con el color de la altura del tope del eco (hasta dónde sube la tormenta) y, al acercar el mapa, la altura en km. Más alto suele ser más fuerte: arriba de 12 km son tormentas muy desarrolladas. Se ve sobre cualquier producto.</p><p class="muted">Lo calcula el OHMC con todas las elevaciones del radar (volumen completo, cada ~10 min), en una grilla de ~600 m de alto. Si la tormenta está muy cerca del radar el tope puede quedar corto (cono de silencio). Solo radares RMA.</p>')}`)}`;
  }

  private tabRayos(sw: SwFn, seg: SegFn): string {
    const o = this.opts;
    const head = sw(
      'rayos',
      'Rayos',
      'Lo que detectó el satélite GOES-19 de NOAA (sensor GLM): rayos entre nubes y a tierra, ubicación aproximada (±10 km). El satélite no distingue rayos positivos de negativos: eso solo lo miden redes en tierra, que no publican sus datos abiertos.',
    );
    if (!o.rayos) return grupo('', head);
    const st = this.rayosStats();
    const r = this.rayos;
    const oldest = r?.store.oldest() ?? null;
    const canHist = Boolean(r && oldest !== null && r.store.latest - oldest > o.rayosMin * 60_000 + 60_000);
    return `${grupo('', `
      ${head}
      ${this.rayosSummary(st)}`)}${grupo('Cómo se ven', `
      ${optCol('k-min', 'Ventana', 'Cuántos minutos de rayos se muestran juntos, contados hacia atrás desde la hora que se mira.', seg('rayosMin', [['5', '5 min'], ['15', '15 min'], ['30', '30 min'], ['60', '1 h']]))}
      ${optCol('k-sym', 'Símbolo', '', seg('rayosSimbolo', [['rayo', `${boltSvg('#fde047', 12)} Rayo`], ['punto', '● Punto']]))}
      ${optCol('k-tam', 'Tamaño', '', seg('rayosTam', [['chico', 'S'], ['normal', 'M'], ['grande', 'L'], ['enorme', 'XL']], 'seg4'))}
      ${sw('rayosDestello', 'Destello', 'Un anillo que se agranda sobre los rayos de menos de 1 minuto, para ver dónde está cayendo ahora. Si el celular va lento, apagalo (también se apaga con «Animaciones» en Ajustes).')}
      `)}${grupo('Tiempo e historial', `
      ${optCol(
        'k-tiempo',
        'Hora',
        '«Con el radar»: al animar el radar (▶), los rayos muestran la misma hora que cada cuadro; en el último, los de ahora. «Siempre ahora»: los últimos aunque el radar muestre otra hora. Para la animación hace falta tener los rayos de ese rato: al abrir se pide la última hora.',
        seg('rayosTiempo', [['radar', 'Con el radar'], ['ahora', 'Siempre ahora']]),
      )}
      ${optCol(
        'k-guardar',
        'Historial',
        'Los rayos se van guardando en este navegador para volver atrás y animarlos. Lo más viejo que lo elegido se borra solo. Solo se guarda mientras Nubento está abierto con los rayos prendidos: si no, ese tramo queda vacío y se avisa. «No» borra lo guardado.',
        seg('rayosGuardar', [['0', 'No'], ['1', '1 h'], ['6', '6 h'], ['24', '24 h']], 'seg4'),
      )}
      <button type="button" class="chipbtn" data-r="ray-hist" ${canHist ? '' : 'disabled'}>${boltSvg('#fde047', 12)} Ver historial en el mapa</button>
      ${oldest !== null ? `<p class="muted small">Guardado desde las ${hhmm(oldest)}.${o.rayosGuardar ? '' : ' Sin guardar en el navegador: se pierde al cerrar.'}</p>` : ''}`)}`;
  }

  /** Resumen de los rayos: en pantalla, total, ritmo, antigüedad, por minuto y acumulado. */
  private rayosSummary(st: LightningStats | null): string {
    if (!st) return `<div class="ray-sum muted small">${this.rayos?.status?.error ? `Sin datos: ${esc(this.rayos.status.error)}` : 'Cargando rayos…'}</div>`;
    const classes = ageClassesFor(st.windowMin);
    const max = Math.max(1, ...st.perMin.map((x) => x ?? 0));
    const bars = st.perMin
      .map((x) => (x === null ? '<i class="gap" title="sin datos"></i>' : `<i style="height:${Math.max(x ? 8 : 0, Math.round((x / max) * 100))}%" title="${x}"></i>`))
      .join('');
    const step = st.windowMin > 30 ? 2 : 1;
    return `
      <div class="ray-sum">
        <div class="rs-head"><span>${st.live ? '<span class="live">EN VIVO</span>' : `<strong>${hhmm(st.ref)}</strong>`} · últimos ${st.windowMin} min</span>${infoBtn('k-sum', 'el resumen')}</div>
        ${infoText(
          'k-sum',
          `Se cuentan los rayos del satélite (observados, no estimados). <strong>En pantalla</strong>: dentro de lo que se ve del mapa. <strong>Ritmo</strong>: promedio por minuto en pantalla en los últimos 5 min. Las barras son rayos en pantalla cada ${step} min (gris rayado: tramo sin datos). <strong>Acumulado</strong>: todo lo guardado en pantalla.${this.rayos?.note ? ` ${esc(this.rayos.note)}` : ''}`,
        )}
        <div class="rs-grid">
          <div><b>${fmt(st.inView)}</b><span>en pantalla</span></div>
          <div><b>${st.rate.toLocaleString('es-AR')}</b><span>por minuto</span></div>
          <div><b>${st.newestMin === null ? '—' : st.newestMin < 1 ? '< 1' : Math.round(st.newestMin)}</b><span>min del último</span></div>
          <div><b>${fmt(st.total)}</b><span>en toda el área</span></div>
        </div>
        <div class="rs-bars" aria-label="Rayos por minuto">${bars}</div>
        <div class="rs-age">${classes
          .map((c, i) => `<span>${this.opts.rayosSimbolo === 'rayo' ? boltSvg(c.color, 12) : `<i style="background:${c.color}"></i>`}${c.label} <b>${fmt(st.byAge[i] ?? 0)}</b></span>`)
          .join('')}</div>
        ${
          st.acum
            ? `<div class="rs-acum">Acumulado desde las ${hhmm(st.acum.since)}: <b>${fmt(st.acum.n)}</b> en pantalla${
                st.acum.gapMin ? ` <span class="muted">(faltan ${st.acum.gapMin} min sin guardar)</span>` : ''
              }</div>`
            : ''
        }
      </div>`;
  }
}

/** "Se descartaron 3 ecos dudosos: 2 no estaban en el barrido anterior, 1 franja fina (interferencia)". */
function discardedText(why: string[]): string {
  if (!why.length) return '';
  const n = new Map<string, number>();
  for (const w of why) n.set(w, (n.get(w) ?? 0) + 1);
  const label: Record<string, [string, string]> = {
    nuevo: ['recién aparecido, sin cómo medir su movimiento', 'recién aparecidos, sin cómo medir su movimiento'],
    franja: ['franja fina (interferencia)', 'franjas finas (interferencia)'],
    aislado: ['mancha sin lluvia alrededor (terreno, aves o insectos)', 'manchas sin lluvia alrededor (terreno, aves o insectos)'],
    terreno: ['eco quieto junto al radar (terreno)', 'ecos quietos junto al radar (terreno)'],
  };
  const parts = [...n].sort((a, b) => b[1] - a[1]).map(([w, k]) => `${k} ${label[w]?.[k === 1 ? 0 : 1] ?? w}`);
  return `Se descartaron ${why.length} ${why.length === 1 ? 'eco dudoso' : 'ecos dudosos'}: ${parts.join(', ')}`;
}

/** Ícono de la leyenda del seguimiento: recorrido gris, tormenta, y la zona o la línea hacia adelante. */
/** Escala rayada (granizo por tormenta): una celda por clase, con el umbral debajo. */
function hatchScale(title: string, list: HailClass[], solid = false): string {
  const cols = `style="grid-template-columns:repeat(${list.length},1fr)"`;
  return `<div class="rl-hs${solid ? ' solid' : ''}"><span>${title}</span><div class="rl-hs-bar" ${cols}>${list.map((c) => `<i style="--c:${c.color}"></i>`).join('')}</div><div class="rl-hs-lab" ${cols}>${list
    .map((c) => `<span>${c.label}</span>`)
    .join('')}</div></div>`;
}

function nowcastIcon(style: RadarOptions['nowcastStyle']) {
  const zone = '<path d="M14 2.2L39 0.5V9.5L14 7.8A2.9 2.9 0 0 1 14 2.2z" fill="currentColor" opacity="0.4"/>';
  const line = '<path d="M18 5h14" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2.2"/>';
  if (style === 'barras')
    return '<svg width="40" height="12" aria-hidden="true"><path d="M1 6h10" stroke="#64748b" stroke-width="2.2" stroke-linecap="round"/><circle cx="14" cy="6" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M18 6h18" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2"/><path d="M24 3.5v5M31 2v8M38 0.5v11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  return `<svg width="40" height="10" aria-hidden="true"><path d="M1 5h10" stroke="#64748b" stroke-width="2.2" stroke-linecap="round"/>${
    style !== 'linea' ? zone : ''
  }<circle cx="14" cy="5" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/>${style !== 'zona' ? line : ''}<path d="M33 1l6 4-6 4z" fill="currentColor"/></svg>`;
}

/** Leyenda del radar: escala de colores real de las teselas del producto elegido, con palabras orientativas. */
class RadarLegend {
  private el = document.createElement('div');
  /** SRV: qué movimiento se restó (lo pone el controlador antes de update). */
  srvNote = '';
  /** Nubes del satélite: hora de la imagen y si es la foto visible (null: capa apagada). */
  sat: { when: string; vis: boolean; style: SatStyle } | null = null;
  /** Lluvia por satélite: estado de la calibración (null: capa apagada). */
  satRr: { info: SatRainInfo | null; when: string; everywhere: boolean } | null = null;
  /** Tormentas fuertes por satélite (null: capa apagada). */
  ot: { r: ReturnType<SatTopsLayer['current']>; when: string } | null = null;
  /** Megarrayos (null: capa apagada). */
  largos: LongFlashLayer | null = null;
  /** Tormentas por satélite (null: capa apagada). */
  tsat: SatStormsLayer | null = null;
  /** Seguimiento por satélite (null: apagado). */
  satTrack: { time: number | null; count: number; error: string | null; everywhere: boolean } | null = null;
  /** Inestabilidad del satélite (null: capa apagada). */
  cape: { info: DsiInfo | null; when: string; error: string | null } | null = null;
  constructor(host: HTMLElement) {
    this.el.className = 'rlegend';
    this.el.hidden = true;
    host.append(this.el);
  }
  /** Referencias de las capas del satélite (van al final). */
  private extras() {
    if (this.satTrack !== null) this.el.insertAdjacentHTML('beforeend', satTrackLegendHtml(this.satTrack));
    if (this.tsat !== null) this.el.insertAdjacentHTML('beforeend', satStormsLegendHtml(this.tsat, this.tsat.mapRef));
    if (this.largos !== null) this.el.insertAdjacentHTML('beforeend', longFlashLegendHtml(this.largos));
    if (this.ot !== null) this.el.insertAdjacentHTML('beforeend', otLegendHtml(this.ot.r, this.ot.when));
    if (this.cape !== null) this.el.insertAdjacentHTML('beforeend', capeLegendHtml(this.cape.info, this.cape.when, this.cape.error));
    if (this.satRr !== null) this.el.insertAdjacentHTML('beforeend', satRainLegendHtml(this.satRr.info, this.satRr.when, this.satRr.everywhere));
    if (this.sat !== null) this.el.insertAdjacentHTML('beforeend', satLegendHtml(this.sat.when, this.sat.vis, this.sat.style));
  }

  update(
    info: RadarInfoResponse | null,
    p: RadarProduct | null,
    pal: Palette | null,
    o: RadarOptions,
    now: { count: number; note: string | null; horizon: number; discarded: string } | null,
    ray: LightningStats | null,
  ) {
    const l = p?.legend;
    const rayHtml =
        o.rayos
          ? `<div class="rl-ray"><span class="lg-k">Rayos · ${o.rayosMin} min${
              ray?.noData
                ? ` · <span class="muted">sin datos a las ${hhmm(ray.ref)} (solo la última hora, o lo guardado)</span>`
                : ray ? ` · <b>${fmt(ray.inView)}</b> en pantalla${ray.live ? '' : ` · ${hhmm(ray.ref)}`}` : ''
            }</span>${
              o.rayosDensidad
                ? `<span class="muted">por cuadro de ~10 km:</span>${DENS_CLASSES.map((c) => `<span><i style="background:${c.color}"></i>${c.label}</span>`).join('')}`
                : ageClassesFor(o.rayosMin)
                    .map((c) => `<span>${o.rayosSimbolo === 'rayo' ? boltSvg(c.color, 13) : `<i style="background:${c.color}"></i>`}${c.label}</span>`)
                    .join('')
            }${infoBtn('l-ray', 'los rayos')}</div>${infoText(
              'l-ray',
              o.rayosDensidad
                ? `Densidad: cuántos rayos detectó el satélite GOES-19 (NOAA) en cada cuadro de 0,1° (~10 km de lado) en los últimos ${o.rayosMin} min. Son rayos contados (observados), entre nubes y a tierra; el cuadro es del tamaño del píxel del sensor (8-14 km), así que no hay más detalle que ese. Tocá un cuadro para ver el número.`
                : 'Rayos detectados por el satélite GOES-19 (NOAA), entre nubes y a tierra, con ubicación aproximada (±10 km). El color es la antigüedad. El satélite no distingue rayos positivos de negativos. Más opciones en Radar → Rayos.',
            )}`
          : '';
    // Radar apagado: solo las referencias de lo que sí se ve (satélite, rayos).
    if (!o.enabled) {
      this.el.innerHTML = rayHtml;
      this.extras();
      this.el.hidden = !this.el.innerHTML.trim();
      this.el.setAttribute('aria-label', 'Referencias del satélite y los rayos');
      return;
    }
    this.el.hidden = !l || !pal;
    if (!l || !p || !pal) return;
    // Con el filtro, por debajo de cierto valor no hay dato (p. ej. 10 dBZ): la escala arranca ahí.
    // La lluvia estimada va en escala logarítmica, de 0,1 a 150 mm/h.
    const rain = p.derived?.kind === 'lluvia';
    const hail = p.derived?.kind === 'granizo';
    const acc = p.derived?.kind === 'acumulado';
    const div = p.derived?.kind === 'divergencia';
    const rot = p.derived?.kind === 'rotacion' || div;
    const trace = traceOf(p.derived?.kind, o);
    // Lluvia y acumulado: escala logarítmica (lo poco ocupa tanto lugar como lo mucho).
    const log = rain || acc;
    const [lo, hi] = rain ? [RR_MIN, 150] : hail ? HDR_RANGE : rot ? ROT_RANGE : acc ? ACC_RANGE : [o.filter && p.filterable && p.filteredFrom !== null ? p.filteredFrom : l.vmin, l.vmax];
    const frac = (v: number) => (log ? logPos(v, lo, hi) : (v - lo) / (hi - lo));
    // Se muestrea la paleta elegida (la misma con la que se pinta el mapa). Sin color = transparente.
    const color = (v: number) => {
      const c = colorAt(pal.stops, v * pal.scale);
      return c ? `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(2)})` : 'transparent';
    };
    const N = 64;
    const stops = Array.from({ length: N + 1 }, (_, i) => (log ? lo * Math.pow(hi / lo, i / N) : lo + ((hi - lo) * i) / N));
    const grad = stops.map((d, i) => `${color(d)} ${((i / N) * 100).toFixed(1)}%`).join(',');
    // Los textos en los extremos se alinean hacia adentro para que no se corten.
    const pos = (d: number) => {
      const x = frac(d) * 100;
      return `${x.toFixed(1)}%${x < 6 ? ';transform:none' : x > 94 ? ';transform:translateX(-100%)' : ''}`;
    };
    const inRange = (v: number) => v >= lo && v <= hi;
    const raw = p.filterable && !o.filter ? ' · sin filtrar' : '';
    const words = spaced(p.words.filter((w) => inRange(w.at)), (w) => frac(w.at) * 100, (w) => w.text.length);
    const ticks = spaced(p.ticks.filter(inRange), (d) => frac(d) * 100, (d) => String(d).length);
    this.el.innerHTML = `
      <div class="rl-title"><span class="rl-t">${esc(p.short)} · ${hail ? `dB <span class="muted">(${trace ? `traza ${trace} min` : 'señal, no tamaño'})</span>` : acc ? `mm en ${o.acumHoras === 1 ? '1 hora' : `${o.acumHoras} horas`}` : rot ? `10⁻³ s⁻¹ <span class="muted">(${trace ? `traza ${trace} min` : div ? 'señal, no viento medido' : 'señal, no tornado'})</span>` : p.derived?.kind === 'srv' ? `m/s <span class="muted">(${esc(this.srvNote)})</span>` : esc(p.unit)}${raw}${info?.simulation ? ' · <span class="sim">SIMULACIÓN</span>' : ''}${
        pal.id === OFFICIAL_ID ? '' : `<span class="muted">&nbsp;· ${esc(pal.name)}</span>`
      }</span>${infoBtn('l-radar', 'la escala')}</div>${infoText(
        'l-radar',
        p.derived?.kind === 'srv'
          ? `<p><strong>${esc(p.name)}.</strong> ${esc(p.help)}</p><p><strong>Cómo se calcula:</strong> Nubento busca cada tormenta (núcleos del OHMC) en el volumen anterior del mismo radar, en los últimos ~30 min, y toma la mediana de cuánto se movieron: ahora, ${esc(this.srvNote)}. A la velocidad de cada punto le resta la parte de ese movimiento que va en la dirección del haz. Verde: se acerca al radar más rápido que la tormenta; rojo: se aleja. Un par verde/rojo pegado es un giro.</p><p class="muted">Límites: es un solo movimiento para toda la zona; una tormenta que va distinto (p. ej. una supercelda que se desvía) queda con sesgo. Los cuadros viejos de la animación usan el movimiento de ahora. La velocidad viene sin filtrar y puede estar plegada.</p>`
          : div
          ? `<p><strong>${esc(p.name)}.</strong> ${esc(p.help)}</p><p><strong>Cómo se calcula:</strong> con la velocidad Doppler del barrido más bajo (0,5°), en cada punto se ajusta un plano a los 9 píxeles de alrededor (~3,5 km) y se mide cuánto cambia la velocidad a lo largo del haz (yendo hacia afuera del radar): la divergencia radial (el mismo método LLSD que la rotación, en la otra dirección). Si cerca del radar el aire se acerca y un poco más lejos se aleja, se está abriendo: eso da un valor alto. Solo se pinta la divergencia (la convergencia no). Palabras orientativas: <strong>3–4</strong> débil · <strong>4–6</strong> moderada · <strong>6–8</strong> fuerte, posibles ráfagas · <strong>+8</strong> muy fuerte, posible reventón (× 10⁻³ s⁻¹; la misma escala que la rotación).${
              trace ? ` <strong>Traza:</strong> lo más fuerte de cada punto en los últimos ${trace} min.` : ''
            }</p><p class="muted">Límites: un reventón dura pocos minutos y el radar barre cada ~5–10 min: se pueden perder. Solo ve el viento que va hacia o desde el radar: una salida de aire que corre de costado no aparece. Lejos del radar el haz pasa a 1–2 km de altura y ya no ve lo que pasa en el suelo. La velocidad viene sin filtrar y puede estar plegada: los saltos bruscos se descartan, pero puede haber falsas señales en los bordes de las tormentas. No mide el viento en superficie: para eso, las estaciones. Si en una zona el barrido es casi todo ruido o interferencia, ahí no se pinta.</p>`
          : rot
          ? `<p><strong>${esc(p.name)}.</strong> ${esc(p.help)}</p><p><strong>Cómo se calcula:</strong> con la velocidad Doppler del barrido más bajo (0,5°), en cada punto se ajusta un plano a los 9 píxeles de alrededor (~3,5 km) y se mide cuánto cambia la velocidad de un costado al otro visto desde el radar: la cizalladura azimutal (AzShear, método LLSD del WDSS‑II). Un par «se acerca / se aleja» pegado da un valor alto. ${
              o.rotacionSentido === 'ambas' ? 'Se muestran los dos sentidos de giro.' : 'Se muestra solo la ciclónica: en el hemisferio sur, la que gira en sentido horario (la de los mesociclones).'
            } Palabras orientativas: <strong>3–4</strong> débil · <strong>4–6</strong> moderada · <strong>6–8</strong> fuerte · <strong>+8</strong> muy fuerte (× 10⁻³ s⁻¹). La escala se calibró con tornados de EE. UU.: con esta grilla, un tornado fuerte suele dar 4–7 (el sistema de EE. UU., MRMS, con más detalle, marca 20–40 en esos casos).${
              o.rotacionTraza ? ` <strong>Traza:</strong> lo más fuerte de cada punto en los últimos ${o.rotacionTraza} min.` : ''
            }</p><p class="muted">Límites: <strong>no detecta tornados</strong> (la grilla de ~1,2 km es más gruesa que un tornado; marca la rotación de la tormenta). La velocidad llega a ~117 km del radar, viene sin filtrar y puede estar plegada: los saltos bruscos entre vecinos se descartan y se pasa una mediana, pero puede haber falsas señales en los bordes de las tormentas, con ruido o cerca de otro radar. Es solo el barrido más bajo: lejos del radar mira cada vez más alto. Si en una zona el barrido es casi todo ruido o interferencia (rayos que salen del radar), ahí no se pinta.</p>`
          : acc
          ? `<p><strong>${esc(p.name)}.</strong> ${esc(p.help)}</p><p><strong>Cómo se calcula:</strong> el servidor de Nubento toma cada barrido de Z a 0,5° de ${o.acumHoras === 1 ? 'la última hora' : `las últimas ${o.acumHoras} horas`} (uno cada ~9 min, en una grilla de ~${o.acumHoras === 24 ? '2,5' : '1'} km), pasa cada píxel a mm/h con ${esc(ZR_PARAMS[o.lluviaZR].name)}${
              o.lluviaTope ? ` y tope en ${HAIL_CAP_DBZ} dBZ` : ''
            }, y suma la lluvia de cada barrido por el tiempo hasta el anterior (si falta un barrido, ese hueco no se rellena).${' Antes de sumar saca lo que parece eco falso: ecos fijos del terreno (siempre en el mismo lugar, aparecen y desaparecen de un barrido al otro durante horas; la lluvia, en cambio, llega, dura un rato y se va; con 24 h también lo que está casi siempre con la misma fuerza), franjas finas que salen del radar (interferencia) y puntitos sueltos débiles.'} Fórmula, tope y ventana se cambian en el menú del radar.</p><p class="muted">Límites: una tormenta rápida puede dejar «cuentas de collar» (manchas separadas en vez de una franja pareja), porque entre barrido y barrido se mueve varios km. La lluvia fuerte atenúa la señal (banda C) y detrás de un núcleo se subestima; el granizo la infla. Lejos del radar el haz pasa alto. No hay pluviómetros detrás. El filtro de ecos falsos es una estimación: puede dejar alguno o recortar un poco de lluvia justo sobre las sierras.</p>`
          : rain
          ? `<p><strong>${esc(p.name)}.</strong> ${esc(p.help)}</p><p><strong>Cómo se calcula:</strong> ${esc(ZR_PARAMS[o.lluviaZR].name)}${
              o.lluviaTope ? `, con tope en ${HAIL_CAP_DBZ} dBZ (más que eso suele ser granizo y no se cuenta como más lluvia)` : ''
            }. Se cambia en el menú del radar.</p><p class="muted">Límites: la lluvia fuerte atenúa la señal (banda C) y detrás de un núcleo se subestima; lejos del radar el haz pasa alto; no hay pluviómetros detrás. Palabras: umbrales de la OMM (2,5 · 10 · 50 mm/h).</p>`
          : hail
          ? `<p><strong>${esc(p.name)}.</strong> ${esc(p.help)}</p><p><strong>Cómo se calcula:</strong> HDR = Z − f(ZDR), con Z y ZDR del mismo barrido (0,5°). f vale 27 dB si ZDR ≤ 0, 19·ZDR + 27 hasta ZDR 1,74 y 60 más arriba. La lluvia nunca pasa ese límite; si el eco lo supera, lo más probable es granizo. Se pinta desde HDR 0: <strong>0–10</strong> señal débil · <strong>10–21</strong> moderada · <strong>+21</strong> fuerte. Cuanto más alta, más claro es que eso no es lluvia.</p><p><strong>Los píxeles no son probabilidad ni tamaño.</strong> Eso es el <strong>rayado</strong> sobre cada tormenta: la probabilidad de granizo (POH, método de Waldvogel: cuánto sube el eco de 45 dBZ por encima de la isoterma de 0 °C) y al tocarla el tamaño aproximado (MESH). Salen del núcleo y la altura del eco que calcula el OHMC con todas las elevaciones del radar, más la isoterma de 0 °C y −20 °C del modelo GFS (NOAA).</p><p class="muted">Límites: el HDR usa umbrales pensados para radares de banda S (los RMA son banda C) y un error de 0,5 dB en ZDR lo corre ~10 dB. La POH y el MESH se arman con un perfil de dos puntos (núcleo y tope), no con el volumen entero: son orientativos y tienden a quedarse cortos. Solo radares RMA.</p>`
          : `<p><strong>${esc(p.name)}.</strong> ${esc(p.help)}</p><p>Las palabras de la escala son orientativas: el radar mide ${
          p.unit === 'dBZ' ? 'cuánta energía devuelven las gotas o el granizo, no milímetros de lluvia' : p.unit === 'm/s' ? 'la velocidad hacia el radar (negativo, se acerca) o desde el radar (positivo, se aleja), no el viento total' : 'la forma de lo que hay en la nube'
        }. Fuente: ${esc((info?.attribution ?? 'WebMet · OHMC').replace(/<[^>]+>/g, ''))}.</p>`,
      )}
      <div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div>
      <div class="rl-ticks">${ticks.map((d) => `<span style="left:${pos(d)}">${d.toLocaleString('es-AR')}</span>`).join('')}</div>
      <div class="rl-words">${words
        .map((w) => `<span style="left:${pos(w.at)}"${p.unit === 'dBZ' ? ` title="${dbzWords(w.at)}"` : ''}>${esc(w.text)}</span>`)
        .join('')}</div>${
        hail
          ? `${o.granizoPoh && !trace ? (o.granizoColor === 'mesh' ? hatchScale('rayado: tamaño aprox. por tormenta', HAIL_SIZES) : hatchScale('rayado: probabilidad por tormenta', POH_CLASSES)) : ''}${
              o.granizoFondo ? '<div class="rl-hail"><span><i class="rl-gray"></i>gris: la tormenta (reflectividad)</span></div>' : ''
            }`
          : rot && o.rotacionFondo
          ? '<div class="rl-hail"><span><i class="rl-gray"></i>gris: la tormenta (reflectividad)</span></div>'
          : ''
      }${
        now
          ? `<div class="rl-now">${nowcastIcon(o.nowcastStyle)}<span>${
              now.count
                ? `<strong>Seguimiento</strong> · estimado, ${now.horizon} min${now.discarded ? ` · ${esc(now.discarded.match(/\d+/)?.[0] ?? '')} descartados` : ''}`
                : `<strong>Movimiento:</strong> ${esc(now.note ?? 'calculando…')}`
            }</span>${infoBtn('l-now', 'el seguimiento')}</div>${infoText(
              'l-now',
              `Gris: por dónde pasó cada tormenta (observado). ${
                o.nowcastStyle === 'barras' ? 'Marcas: dónde estaría el frente de la tormenta cada 15 min, más anchas cuanto menos seguro' : o.nowcastStyle === 'linea' ? 'Punteado: hacia dónde iría' : o.nowcastStyle === 'zona' ? 'Sombreado: por dónde podría pasar' : 'Sombreado: por dónde podría pasar; punteado: lo más probable'
              } si sigue igual, hasta ${now.horizon} min. Es una <strong>estimación</strong>, no un pronóstico del SMN.${now.discarded ? ` ${esc(now.discarded)}.` : ''}`,
            )}`
          : ''
      }${
        o.topes && !info?.simulation
          ? `${hatchScale('puntos: tope del eco por tormenta (OHMC)', TOP_CLASSES, true)}`
          : ''
      }${
        rayHtml
      }`;
    this.extras();
    this.el.setAttribute(
      'aria-label',
      `Escala de ${p.name} (paleta ${pal.name}), de ${lo} a ${hi} ${p.unit}: ${words.map((w) => `${w.text} cerca de ${w.at}`).join(', ')}`,
    );
  }
}

/** Seguimiento por satélite: de qué imagen es, cuántas tormentas y qué significa el dibujo. */
function satTrackLegendHtml(s: NonNullable<RadarLegend['satTrack']>): string {
  const where = s.everywhere ? '' : ' donde no llega el radar';
  const state =
    s.time === null
      ? s.error ? `sin datos (${esc(s.error)})` : 'buscando…'
      : s.count ? `${s.count} en pantalla${where} · imagen de las ${hhmm(s.time)}` : `ninguna tormenta con rayos en pantalla${where} · imagen de las ${hhmm(s.time)}`;
  return `<div class="rl-now"><span><strong>Seguimiento por satélite</strong> · ${state}</span>${infoBtn('l-satnow', 'el seguimiento por satélite')}</div>${infoText(
    'l-satnow',
    'Se dibuja igual que el del radar: gris, por dónde pasó; sombreado y punteado, hacia dónde iría si sigue igual. Los minutos se cuentan desde la hora de la imagen. Es una <strong>estimación</strong> con el movimiento de la nube fría (GOES-19) y es menos precisa que con radar: la nube es más grande que la lluvia, y varias tormentas juntas bajo una misma nube se siguen como una sola. Solo tormentas con rayos. Tocá el círculo para ver la ficha.',
  )}`;
}

/** El barrido más reciente de cada radar (en una traza el cuadro junta muchos). */
function newestPerRadar(fs: RadarFrame[]): RadarFrame[] {
  const newest = new Map<string, RadarFrame>();
  for (const f of fs) if (!newest.has(f.radar) || newest.get(f.radar)!.time < f.time) newest.set(f.radar, f);
  return [...newest.values()];
}

/** De qué ventana es un acumulado: "Lluvia de 1 h hasta las 17:24 · 7 barridos". */
function accWhen(f: RadarFrame, h: 1 | 3 | 24): string {
  const a = f.acc?.[h];
  return `Lluvia de ${h} h hasta las ${hhmm(Date.parse(f.time))}${a ? ` · ${a.n} barridos${a.coverage < 0.8 ? ' (faltan algunos: puede quedar corto)' : ''}` : ''}`;
}
