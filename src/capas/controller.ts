/**
 * Mapa de satélite y lluvia: qué imágenes pedir, actualización periódica, animación, barra de control, panel de opciones
 * y lectura del punto tocado. Lo principal son las nubes del GOES-19 con la lluvia estimada, las tormentas y los
 * rayos encima.
 */
import { liviano } from '../map/fluidez.ts';
import type { Map as MlMap } from 'maplibre-gl';
import { liWord } from '../../shared/inestabilidad.ts';
import { RR_HISTORY, rainWord, type RainFrame, type RainFramesResponse } from '../../shared/lluvia.ts';
import { wvWord } from '../../shared/satelite.ts';
import { otHeightKm } from '../../shared/topes.ts';
import type { SourceStatus } from '../../shared/warnings.ts';
import { infoBtn, infoText, installInfo, optCol, optRow } from '../ui/info.ts';
import { esc } from '../ui/panel.ts';
import { CapeLayer } from './cape-layer.ts';
import { PeligroLayer } from './peligro-layer.ts';
import { PEL_NOMBRE, type PeligroId } from '../../shared/peligros.ts';
import type { CaptureInfo, CaptureSource } from './captura.ts';
import { shareLink } from './enlace.ts';
import { escenaImg, pintarEscenas } from './escena.ts';
import { Sigue } from './seguir.ts';
import type { Seguida } from '../../shared/seguir.ts';
import { LongFlashLayer, longFlashText } from './largos-layer.ts';
import { card, num, section, type Tile } from './lectura.ts';
import { PTYPE_WORD, TIPOS, type TipoPintado } from '../../shared/tipo-precip.ts';
import { Leyenda } from './leyenda.ts';
import { LluviaLayer, variante } from './lluvia-layer.ts';
import { avisarFallas, conFalla, recargarFallas, registrarProtocolo } from './pintor.ts';
import { ponerHistoria } from './cuadros-sat.ts';
import { ago, cuadrosDe, hhmm, hhmmDia, ventana, type Cuadro } from './logic.ts';
import { LAPIZ } from '../dibujo/icono.ts';
import { CAPAS, CATEGORIAS, JUNTO, SUB, type Categoria } from './menu.ts';
import { acumHeadline, exagera, lluviaHeadline, satHeadline, stormClass, type PointCtx } from './mezcla.ts';
import { DEFAULT_OPTIONS, FRAME_MS, pasoMs, GUARDADAS, loadOptions, saveOptions, type Opciones } from './options.ts';
import { draftFrom, draftGradient, draftPalette, editorView, importView, muestras, paletteSection, setStopColor, type Draft } from './paleta-ui.ts';
import { deleteCustom, saveCustom, selectedPalette } from './paletas-store.ts';
import { ESCALA, esSat, familyOf, PalError, parsePal, toPal, type Family, type Palette } from './paletas.ts';
import { closePanel } from './panel.ts';
import { esLluvia, esPeligro, fmtMm, LIMITES, nombreDe, NUBES, PRODUCTOS, rainId, VISTAS, type LluviaId, type NubesId, type VistaId } from './productos.ts';
import { ageClassesFor, boltSvg, fmt, Lightning, type LightningStats } from './rayos.ts';
import { irWord, SatLayer, varianteSat } from './satelite-layer.ts';
import { setBordeAlertas } from '../warnings/layers.ts';
import { CAMPOS, colorCampo, esViento, NIVELES, type CampoId } from '../../shared/campos.ts';
import { sinopticaLegendHtml, SinopticaLayer, type QueSinoptica } from './sinoptica-layer.ts';
import { satTracks } from './seguimiento-sat.ts';
import { SplitView, type SplitHost } from './split.ts';
import { SatTopsLayer } from './topes-sat-layer.ts';
import { nombreDeTormenta, SatStormsLayer } from './tormentas-sat-layer.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { TrayectoriasLayer } from './trayectorias-layer.ts';

const REFRESH_MS = 120_000;
type SwFn = (name: keyof Opciones, label: string, help: string) => string;
type SegFn = (k: SegKey, items: [string, string][], cls?: string) => string;
type SegKey = 'acumHoras' | 'minutes' | 'satEstilo' | 'nowcastMin' | 'nowcastStyle' | 'rayosMin' | 'rayosSimbolo' | 'rayosTam' | 'rayosTiempo' | 'rayosGuardar' | 'split';
const NUMERICAS: SegKey[] = ['acumHoras', 'minutes', 'nowcastMin', 'rayosMin', 'rayosGuardar', 'split'];
/** Las capas que prenden los botones de la pantalla de inicio. */
export type CapaInicio = 'seguimiento' | 'satelite' | 'rayos' | 'sinoptica';
/** Tope de imágenes de lluvia cargadas a la vez: cuida la memoria de los celulares. */
const maxCuadros = () => (liviano() ? 12 : 24);

/** Lo que se apaga al entrar a una vista desde el inicio, un link o la etiqueta de un panel. */
/** La escala de un mapa por nivel, para la foto y el video. */
const paletaCampo = (e: [number, string][], units: string): Palette => ({ id: 'campo', name: '', family: 'ir', source: '', scale: 1, units, stops: e.map(([v]) => ({ v, c: colorCampo(e, v) })) as unknown as Palette['stops'] });
const SOLO: Partial<Opciones> = { lluvia: false, capeSat: false, peligro: null, campo: null };

/** Un bloque de opciones con su título. Vacío: no se dibuja. */
const grupo = (titulo: string, html: string) => (html.trim() ? `<section class="og">${titulo ? `<h3>${titulo}</h3>` : ''}${html}</section>` : '');

const svg = (d: string) => `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO: Record<Categoria | 'guardar' | 'opciones' | 'capas', string> = {
  capas: svg('<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>'),
  seguimiento: svg('<circle cx="7" cy="16" r="3.4"/><path d="M9.6 13.600 18.5 5M12.700 4.800h6v6"/>'),
  satelite: svg('<path d="M7 17.5h9.5a3.8 3.8 0 0 0 .3-7.6 5.6 5.6 0 0 0-10.7 1.3A3.2 3.2 0 0 0 7 17.5z"/>'),
  rayos: svg('<path d="M13 2.5 5.5 13.5H11l-1 8 7.5-11H12z"/>'),
  severo: svg('<path d="M12 3.5 21.5 20h-19ZM12 10v4.5M12 17.3v.2"/>'),
  sinoptica: svg('<path d="M3 15.5c5-6.500 12-7.500 18-4.500"/><path d="m6.500 11.500 1.300-5 3.700 3zM14 9l2.600-4.300 2.400 4.900z" fill="currentColor"/>'),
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
  for (const k of ['data-q', 'data-tab', 'data-r', 'data-paleta', 'data-pal', 'data-pe']) if (el.getAttribute(k)) return q(k, el.getAttribute(k));
  return null;
}

/** Los avisos oficiales del mapa (los maneja main.ts). */
export interface AvisosMapa {
  ver(k: 'acp' | 'alertas'): boolean;
  poner(k: 'acp' | 'alertas', si: boolean): void;
  /** Termina cuando están dibujados los de la hora que se mira. */
  listos(): Promise<void>;
  falta(t: number): boolean;
}
export class CapasController {
  private map: MlMap;
  private getBeforeId: () => string | undefined;
  private onChange: () => void;
  private bar: HTMLElement;
  private dialog: HTMLElement;
  private legend: Leyenda;
  opts: Opciones = loadOptions();
  private lluvia: LluviaLayer | null = null;
  /** Los momentos de la barra de tiempo. Con la lluvia acumulada es uno solo. */
  private slots: Cuadro[] = [];
  private index = 0;
  private playing = false;
  /** Una vez que se animó, se mantienen cargados todos los cuadros para volver a animar sin esperas. */
  private animated = false;
  /** De qué son los cuadros que hay (producto y minutos). */
  private pedido = '';
  private lastFetch = 0;
  private loading = false;
  /** Por qué no hay lluvia ('': el servidor todavía la está sumando). */
  private error: string | null = null;
  status: SourceStatus | null = null;
  /** Pantalla del diálogo de opciones: principal, importar paleta o editor. */
  private view: 'main' | 'import' | 'edit' = 'main';
  private draft: Draft | null = null;
  /** De qué es la paleta que se está cambiando. */
  private palFam: Family = 'ir';
  private palError: string | null = null;
  /** Sube cada vez que se guarda una paleta propia: obliga a repintar aunque el id sea el mismo. */
  private palVersion = 0;
  private split: SplitView | null = null;
  private splitHooks: (Pick<SplitHost, 'basemap' | 'pick' | 'dibujo'> & { conDibujos(): boolean; hora(t: number | null): void; avisos: AvisosMapa; lugar(): { lon: number; lat: number } | null }) | null = null;
  private trayectorias: TrayectoriasLayer | null = null;
  private rayos: Lightning | null = null;
  private sat: SatLayer | null = null;
  private satOt: SatTopsLayer | null = null;
  private largos: LongFlashLayer | null = null;
  private tsat: SatStormsLayer | null = null;
  /** La tormenta que se está siguiendo sola. */
  private sigue: Sigue | null = null;
  private cape: CapeLayer | null = null;
  private peligro: PeligroLayer | null = null;
  private sinop: SinopticaLayer | null = null;
  /** Cuántos cuadros de la barra ya pasaron; los que siguen son pronóstico de la carta sinóptica. */
  private pasados = 0;
  private cuadros: RainFrame[] = [];
  /** Seguimiento: de qué imagen es y cuántas tormentas hay en pantalla (null: apagado). */
  private camino: { time: number | null; count: number; error: string | null } | null = null;
  private legendKey = '';
  /** Pestaña del menú de opciones. */
  private tab: 'elegir' | 'mapa' | 'tormentas' | 'rayos' = 'mapa';
  /** Se está grabando un video: no cambiar la lista de cuadros. */
  private capturing = false;

  /** Estado de la fuente de rayos (para la lista de fuentes). */
  get lightningStatus(): SourceStatus | null {
    return this.rayos?.status ?? null;
  }

  /** `legendHost`: dónde van las escalas (la tarjeta de referencias del mapa). */
  constructor(map: MlMap, getBeforeId: () => string | undefined, onChange: () => void, legendHost: HTMLElement) {
    this.map = map;
    this.getBeforeId = getBeforeId;
    this.onChange = onChange;
    this.bar = document.getElementById('radar-bar')!;
    this.dialog = document.getElementById('radar-opts')!;
    installInfo();
    this.bindUi();
    this.legend = new Leyenda(legendHost);
    this.render();
  }

  async init() {
    this.loading = true;
    this.render();
    await registrarProtocolo();
    // Una imagen que no bajó (mala señal) se vuelve a pedir sola; mientras se guarda, la pide el guardado.
    let espera = 0;
    avisarFallas(() => {
      espera ||= window.setTimeout(() => {
        espera = 0;
        if (!this.capturing && !document.hidden) recargarFallas(this.mapas());
      }, 20_000);
    });
    const llego = () => this.updated();
    // De abajo hacia arriba: nubes, inestabilidad, lluvia, caminos, rayos, topes, megarrayos y tormentas.
    this.sat = new SatLayer(this.map, llego);
    this.cape = new CapeLayer(this.map, llego);
    this.lluvia = new LluviaLayer(this.map);
    this.trayectorias = new TrayectoriasLayer(this.map);
    this.rayos = new Lightning(this.map, () => this.opts, llego);
    this.satOt = new SatTopsLayer(this.map, llego);
    this.largos = new LongFlashLayer(this.map, llego);
    this.peligro = new PeligroLayer(this.map);
    this.tsat = new SatStormsLayer(this.map, llego);
    this.tsat.on3d = (s) => document.dispatchEvent(new CustomEvent('nb-3d', { detail: { modo: 'nubes', lon: s.lon, lat: s.lat } }));
    this.tsat.onSeguir = (s, frame) => void this.seguirTormenta(s, frame);
    // Al ponerse a dibujar, el menú abierto taparía el mapa.
    document.addEventListener('nb-analizar', () => {
      this.tray = null;
      this.render();
    });
    // Las cartas llegan después de prenderla: ahí la barra gana las horas que vienen.
    this.sinop = new SinopticaLayer(this.map, () => (this.rebuild(this.cuadros), this.updated()));
    this.attach();
    this.apply();
    // En el celular el menú tapa medio mapa: al arrastrarlo se pliega solo.
    this.map.on('dragstart', () => {
      if (document.documentElement.dataset.modo === 'compu' || !this.tray) return;
      this.tray = null;
      this.renderQuick();
    });
    this.map.on('movestart', (e) => {
      if ((e as { sigue?: boolean }).sigue) return;
      clearTimeout(this.quietoTimer);
      if (!this.capturing) this.congelar(true);
    });
    this.map.on('moveend', (e) => {
      if ((e as { sigue?: boolean }).sigue) return;
      clearTimeout(this.quietoTimer);
      this.quietoTimer = window.setTimeout(() => {
        if (this.map.isMoving()) return;
        // Al mover el mapa cambia lo que se cuenta «en pantalla».
        if (this.conRayos || this.trackOn || this.slots[this.index]?.f?.tipos) this.updated();
        // Si no se está animando, los otros cuadros recién se acomodan cuando hacen falta.
        if (this.playing) this.congelar(false);
      }, 250);
    });
    setInterval(() => {
      if (!document.hidden) void this.refresh(true);
    }, REFRESH_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - this.lastFetch > REFRESH_MS) void this.refresh(true);
    });
    await this.refresh(true);
  }

  private attach() {
    for (const c of [this.sat, this.cape, this.lluvia, this.trayectorias, this.rayos, this.satOt, this.largos, this.peligro, this.tsat, this.sinop, this.sigue]) c?.attach(this.getBeforeId());
  }

  /** Tras un cambio de estilo del mapa (tema claro/oscuro) las capas se pierden: se vuelven a poner. */
  reattach() {
    if (!this.lluvia) return;
    this.attach();
    void this.split?.restyle();
    this.apply();
  }

  /** Se cambió el fondo del principal: también el de los paneles. */
  cambiarFondo() {
    void this.split?.restyle(true);
  }

  private get palette(): Palette {
    return this.paletaDe(this.opts.producto);
  }

  private paletaDe(v: VistaId): Palette {
    return this.paletaFam(familyOf(v));
  }
  private paletaFam(f: Family): Palette {
    return selectedPalette(f, this.opts.palettes[f]);
  }

  private varianteDe(p: VistaId): string {
    if (!esLluvia(p)) return varianteSat(esPeligro(p) ? this.opts.satEstilo : p, this.paletaDe(p), this.palVersion);
    return variante(this.paletaDe(p), PRODUCTOS[p].range[0], this.opts.smooth, this.palVersion);
  }

  /** Las nubes: el estilo elegido, también con «Severo» (son marcas encima). Con la lluvia o la inestabilidad, en grises: dos escalas de colores juntas no se entienden. */
  private get nubes(): NubesId {
    const o = this.opts;
    return o.lluvia || o.capeSat ? 'foto' : o.satEstilo;
  }
  /** Se ven rayos, de a uno o como densidad. */
  private get conRayos(): boolean {
    return this.opts.rayos || this.opts.rayosDensidad;
  }
  /** La lluvia o las nubes que se están viendo (null: ninguna). */
  private get vista(): LluviaId | NubesId | null {
    if (this.futuro) return null;
    return this.opts.lluvia ? this.opts.producto : this.opts.satelite ? this.nubes : null;
  }
  /** Lo principal: el parámetro de «Severo» o, si no, la lluvia o las nubes. */
  private get principal(): VistaId | null {
    return this.opts.peligro ?? this.vista;
  }

  private get acumulado(): boolean {
    return this.opts.lluvia && this.opts.producto === 'acumulado';
  }

  /** Hora del cuadro que se mira, o null si es el último (ahí cada capa muestra lo más nuevo que tiene). */
  private get hora(): number | null {
    return this.index !== this.pasados - 1 && this.slots[this.index] ? this.slots[this.index].time : null;
  }
  /** La hora de la imagen que se ve (la última incluida). */
  get horaVista(): number | null {
    return this.slots[this.index]?.time ?? null;
  }
  /** Rayos de una zona, en la hora que se mira. null: los rayos están apagados. */
  rayosEn(dentro: (lon: number, lat: number) => boolean): { n: number; min: number } | null {
    return this.conRayos && !this.futuro ? (this.rayos?.contar(dentro) ?? null) : null;
  }
  /** Se mira una hora que todavía no pasó: solo hay carta, nada de satélite. */
  private get futuro(): boolean {
    return this.pasados > 0 && this.index >= this.pasados;
  }
  private get conCarta(): boolean {
    const o = this.opts;
    return o.sinoptica || o.sinIsobaras || o.sinChorro || o.campo !== null;
  }
  private get queCarta(): QueSinoptica {
    const o = this.opts;
    return { frentes: o.sinoptica, isobaras: o.sinIsobaras, chorro: o.sinChorro, campo: o.campo, nubes: o.satelite && !this.futuro };
  }

  /** Las horas de la barra. */
  private get horas(): number[] {
    return this.slots.slice(0, this.pasados).map((c) => c.time);
  }

  async refresh(force = false) {
    if (!this.lluvia || this.capturing) return;
    // Con la lluvia apagada, sus horas igual arman la barra de tiempo.
    const id = rainId(this.acumulado ? 'acumulado' : 'lluvia', this.opts.acumHoras);
    const pedido = `${id}|${this.opts.minutes}`;
    if (!force && pedido === this.pedido && Date.now() - this.lastFetch < REFRESH_MS) return;
    if (pedido.split('|')[0] !== this.pedido.split('|')[0]) {
      // Otra cosa: los cuadros que había ya no sirven.
      this.pause();
      this.animated = false;
      this.slots = [];
      this.cuadros = [];
      this.pasados = this.index = 0;
      this.apply();
    }
    this.pedido = pedido;
    this.loading = true;
    this.render();
    let frames: RainFrame[] | null = null;
    try {
      const r = await fetch(`/api/lluvia/cuadros?producto=${id}&min=${this.opts.minutes}`);
      if (!r.ok) throw new Error(`el servidor respondió ${r.status}`);
      const j = (await r.json()) as RainFramesResponse;
      if (pedido !== this.pedido) return; // llegó tarde: ya se eligió otra cosa
      frames = j.frames;
      this.status = j.status;
      this.error = j.frames.length ? null : (j.status.error ?? '');
    } catch (e) {
      if (pedido !== this.pedido) return;
      this.error = (e as Error).message;
    }
    this.loading = false;
    this.lastFetch = Date.now();
    if (frames) this.rebuild(frames);
    else this.apply();
    void this.split?.refresh(force);
    this.onChange();
  }

  /** Qué cae, además de lluvia, en lo que se ve del mapa. */
  private tiposALaVista(): TipoPintado[] {
    const zs = this.opts.lluvia && this.opts.producto === 'lluvia' ? this.slots[this.index]?.f?.tipos : null;
    if (!zs) return [];
    const b = this.map.getBounds(), m = zs.reduce((a, [w, n, t]) => (w < b.getEast() && w + 2 > b.getWest() && n > b.getSouth() && n - 2 < b.getNorth() ? a | t : a), 0);
    return TIPOS.filter((t, i): t is TipoPintado => t !== 'lluvia' && (m & (1 << i)) > 0);
  }

  /** Con qué imágenes de nubes se armó la barra. */
  private barraDe = '';

  private rebuild(frames: RainFrame[]) {
    const era = this.hora;
    this.cuadros = frames;
    // Donde falta la lluvia, la barra anda igual con las horas de las nubes.
    const nubes = this.acumulado ? [] : (this.sat?.times() ?? []);
    this.barraDe = nubes.length ? `${nubes.length}|${nubes[0]}` : '';
    this.slots = cuadrosDe(frames, this.opts.minutes, nubes);
    this.pasados = this.slots.length;
    // Con la sinóptica la barra sigue para adelante. En la pantalla dividida no: los otros paneles son solo satélite.
    if (this.pasados && this.conCarta && !this.acumulado && this.opts.split === 1) for (const time of this.sinop?.futuras() ?? []) this.slots.push({ time, f: null });
    const i = era === null ? -1 : this.slots.findIndex((c) => c.time === era);
    this.index = i >= 0 ? i : Math.max(0, this.pasados - 1);
    this.apply();
  }

  /** Pone la lluvia del cuadro actual (y deja cargados los de alrededor si se anima). */
  private syncLluvia() {
    const o = this.opts, cur = this.slots[this.index];
    if (!this.lluvia) return;
    const cs = !o.lluvia || !cur ? [] : this.animated ? ventana(this.slots, this.index, maxCuadros(), this.playing) : [cur];
    this.lluvia.sync(cs.flatMap((c) => c.f ?? []), o.lluvia ? (cur?.f ?? null) : null, o, rainId(o.producto, o.acumHoras), this.varianteDe(o.producto));
  }

  /** Las demás capas, con la hora del cuadro. */
  private syncCapas() {
    const o = this.opts, t = this.hora, hay = !this.futuro;
    this.sinop?.show(this.queCarta, t);
    this.sat?.show(o.satelite && hay, t, this.horas, this.nubes, this.varianteDe(this.nubes), o.satOpacity);
    if (this.animated) this.sat?.calentar();
    setBordeAlertas(this.map, this.conCarta && o.satelite && hay);
    this.cape?.show(o.capeSat && hay);
    const pel = hay ? o.peligro : null;
    // Con «Severo» el círculo de cada tormenta se pinta según el peligro; los triángulos de los topes sobran.
    this.satOt?.show(o.tormentasSat && !pel && hay && !this.sigue, t);
    this.largos?.show(o.megarrayos && hay, t);
    this.tsat?.setPeligro(pel);
    this.tsat?.setDesfase(this.desfase);
    this.trayectorias?.setDesfase(this.desfase);
    this.split?.setDesfase(this.desfase);
    this.tsat?.show((o.tormentasSat && hay) || Boolean(pel) || (hay && !!this.sigue), t, hay);
    this.peligro?.show(pel, this.tsat?.current() ?? null);
    this.rayos?.setNubes(hay && (o.satelite || o.lluvia || o.tormentasSat || pel || this.sigue) ? this.horas : []);
    this.rayos?.setActive(this.conRayos && hay);
    if (hay) this.rayos?.setMapTime(t === null ? t : t + this.desfase * 60_000);
    this.splitHooks?.hora(t);
  }

  private apply() {
    if (!this.lluvia) return this.render();
    this.syncLluvia();
    this.syncCapas();
    this.applyTracks();
    this.applySplit();
    this.renderLegend();
    this.render();
    // El valor del punto elegido cambia con el cuadro (durante la animación no, para no rehacer el panel a cada paso).
    if (!this.playing) this.onChange();
  }

  // ---------- pantalla dividida ----------
  /** main.ts da el mapa base y qué hacer al tocar un punto en un panel (lo mismo que en el mapa). */
  setSplitHooks(h: NonNullable<CapasController['splitHooks']>) {
    this.splitHooks = h;
    this.applySplit();
  }

  /** Cruz del punto elegido en los paneles. */
  setProbe(pt: [number, number] | null) {
    this.split?.setProbe(pt);
  }

  private applySplit() {
    const n = this.opts.split;
    if (!this.lluvia || !this.splitHooks || (!this.split && n === 1)) return;
    this.split ??= new SplitView(this.map, {
      opts: () => this.opts,
      variante: (p) => this.varianteDe(p),
      basemap: () => this.splitHooks!.basemap(),
      pick: (lng, lat) => this.splitHooks!.pick(lng, lat),
      dibujo: (m, si) => this.splitHooks!.dibujo(m, si),
      main: () => ({ vista: this.principal ?? 'color', time: this.slots[this.index]?.time ?? null }),
      storms: () => this.tsat?.current() ?? null,
    });
    void this.split.setLayout(n, this.opts.splitVistas);
    this.split.setTime(this.hora, this.horas, this.animated);
  }

  // ---------- seguimiento de tormentas ----------
  /** Acompaña a la hora que se mira: en un cuadro viejo muestra hacia dónde iba cada tormenta en ese momento. */
  private get trackOn(): boolean {
    return this.opts.nowcast && !this.futuro;
  }

  private applyTracks() {
    const ts = this.tsat, tr = this.trayectorias;
    if (!ts || !tr) return;
    const on = this.trackOn;
    ts.setTracking(on);
    const d = on ? ts.trackData() : null;
    // Mientras se anima, si las de este cuadro no llegaron quedan las anteriores: prender y apagar marea.
    if (on && !d && this.animated && this.camino?.time) return;
    this.camino = on ? { time: d?.time ?? null, count: 0, error: ts.error } : null;
    const tracks = d ? satTracks(d.storms, d.past, this.opts.nowcastMin, this.opts.peligro) : [];
    ts.setTracked(tracks.map((t) => t.id));
    tr.setStyle(this.opts.nowcastStyle, this.opts.nowcastEtiqueta);
    tr.setTracks(tracks);
    tr.setVisible(on);
    this.split?.setTracks(tracks, on);
    // La leyenda cuenta las que están en pantalla (el satélite ve todo el sur de Sudamérica).
    const b = this.map.getBounds();
    if (this.camino) this.camino.count = tracks.filter((t) => b.contains([t.lon, t.lat])).length;
  }

  /** Toque en el mapa: un megarrayo o una tormenta abren su cartel y nada más; si no, se cierra el que hubiera. */
  tap(lng: number, lat: number, px: { x: number; y: number }): boolean {
    // Siguiendo una, el resto del mapa no se toca: se sale con la cruz.
    if (this.sigue) return this.tsat?.tap(px), true;
    if (this.opts.megarrayos && this.largos?.tap(lng, lat)) return true;
    const { satelite, tormentasSat, peligro } = this.opts;
    // Mirando un mapa por nivel, sin nubes ni tormentas a la vista, el toque pregunta por ese mapa.
    if (!this.futuro && (!(this.opts.campo || this.opts.sinChorro) || satelite || tormentasSat || peligro) && this.tsat?.tap(px)) return true;
    if (this.sinop?.tap(lng, lat)) {
      closePanel();
      return true;
    }
    closePanel();
    return false;
  }

  // ---------- seguir una sola tormenta ----------
  private async seguirTormenta(s: SatStorm, frame: string) {
    this.soltarTormenta();
    this.pause();
    closePanel();
    this.tray = null;
    const min = this.opts.minutes, g: Sigue = (this.sigue = new Sigue(this.map, nombreDeTormenta(this.map, s), {
      ir: (t) => this.stepTo(this.slots.reduce((a, c, i) => (Math.abs(c.time - t) < Math.abs(this.slots[a].time - t) ? i : a), 0)),
      reproducir: () => (this.playing ? this.pause() : this.play()),
      animar: () => (this.pause(), this.openSave(true)),
      ficha: () => this.tsat?.abrirUnica(),
      salir: () => {
        this.soltarTormenta();
        if (this.opts.minutes !== min) this.cambiar({ minutes: min });
        else this.apply();
      },
    }));
    this.sigueDe = { frame, lon: s.lon, lat: s.lat };
    g.attach(this.getBeforeId());
    this.render();
    const e = await this.traerSeguida();
    if (this.sigue !== g) return;
    if (e !== null) return g.falla(e);
    const ps = g.datos!.pasos, dura = (Date.now() - ps[0].t) / 60_000, esta = ps.findLast((p) => Math.abs(p.lon - s.lon) < 0.002 && Math.abs(p.lat - s.lat) < 0.002) ?? ps.at(-1)!;
    // La barra llega hasta donde empezó.
    const llega = RR_HISTORY.find((m) => m >= dura) ?? RR_HISTORY.at(-1)!;
    if (llega > min) {
      this.setOption('minutes', llega);
      for (let t = 0; t < 80 && this.loading; t++) await new Promise((r) => setTimeout(r, 100));
      if (this.sigue !== g) return;
    }
    this.tsat?.setSolo((x, t) => g.es(x, t));
    this.index = this.slots.reduce((a, c, i) => (Math.abs(c.time - esta.t) < Math.abs(this.slots[a].time - esta.t) ? i : a), 0);
    this.apply();
    // En el medio de lo que queda libre entre la barra y la tarjeta.
    const c = this.map.getContainer().getBoundingClientRect(), k = document.querySelector('.sg-card')!.getBoundingClientRect(), celu = document.documentElement.dataset.modo !== 'compu', y0 = this.bar.getBoundingClientRect().bottom, y1 = celu ? k.top : c.bottom;
    this.foco = g.lugar(esta.t);
    if (this.foco) this.map.easeTo({ center: this.foco, zoom: Math.min(8, Math.max(this.map.getZoom(), 6.6)), offset: [celu ? 0 : (k.right - c.left) / 2, (y0 + y1) / 2 - (c.top + c.bottom) / 2], duration: 700 });
    if (!s.place) this.map.once('idle', () => g.llamar(nombreDeTormenta(this.map, s)));
  }
  /** De qué imagen y lugar se pidió, para volver a pedirla cuando llega otra. */
  private sigueDe = { frame: '', lon: 0, lat: 0 };
  private sigueHasta = 0;
  /** null: llegó bien. */
  private async traerSeguida(): Promise<string | null> {
    const g = this.sigue, d = this.sigueDe;
    this.sigueHasta = this.slots[this.pasados - 1]?.time ?? 0;
    try {
      const r = await fetch(`/api/satelite/seguir?id=${d.frame}&lon=${d.lon}&lat=${d.lat}`), j = (await r.json()) as Seguida & { error?: string };
      if (!r.ok) return j.error ?? `el servidor respondió ${r.status}`;
      if (this.sigue !== g) return null;
      g!.poner(j);
      return null;
    } catch {
      return 'no hay conexión';
    }
  }
  private soltarTormenta() {
    if (!this.sigue) return;
    this.pause();
    this.sigue.quitar();
    this.sigue = null;
    this.foco = null;
    this.tsat?.setSolo(null);
    closePanel();
  }
  /** Primer y último cuadro que se recorren: los de la vida de la tormenta, si se sigue una. */
  private get tramo(): [number, number] {
    const ps = this.sigue?.datos?.pasos, n = this.slots.length - 1;
    if (!ps) return [0, n];
    const m = 5 * 60_000, a = this.slots.findIndex((c) => c.time >= ps[0].t - m), b = this.slots.findLastIndex((c, i) => i < this.pasados && c.time <= ps.at(-1)!.t + m);
    return a < 0 || b < a ? [n, n] : [a, b];
  }
  private foco: [number, number] | null = null;
  /** El mapa acompaña a la tormenta: se corre lo mismo que ella, así cada uno la deja donde quiere. `anda`: en plena animación. */
  private acompanar(t: number, anda: boolean) {
    const p = this.capturing ? null : this.sigue?.lugar(t), a = this.foco;
    if (!p) return;
    this.foco = p;
    if (!a || (a[0] === p[0] && a[1] === p[1] && anda)) return;
    const c = this.map.getCenter();
    this.map.jumpTo({ center: [c.lng + p[0] - a[0], c.lat + p[1] - a[1]] }, anda ? { sigue: true } : undefined);
  }

  /** Llegó algo nuevo (rayos, nubes, tormentas) o se movió el mapa: leyenda, menú y lectura del punto. */
  private updated() {
    // Sin lluvia, la barra de tiempo se arma con las nubes.
    // Llegaron imágenes de nubes que la barra todavía no tiene.
    if (!this.loading && this.lastFetch && !this.acumulado && !this.capturing && this.sat) {
      const ts = this.sat.times();
      if (ts.length && this.barraDe !== `${ts.length}|${ts[0]}`) return this.rebuild(this.cuadros);
    }
    // La que se sigue ganó una imagen.
    if (this.sigue?.datos && !this.capturing && (this.slots[this.pasados - 1]?.time ?? 0) > this.sigueHasta) void this.traerSeguida().then(() => { this.tsat?.setSolo(this.sigue && ((x, t) => this.sigue!.es(x, t))); this.apply(); });
    this.applyTracks();
    this.peligro?.show(this.futuro ? null : this.opts.peligro, this.tsat?.current() ?? null);
    if (this.split?.active) this.split.setTime(this.hora, this.horas, this.animated);
    this.renderLegend();
    this.render();
    if (!this.dialog.hidden && this.tab === 'rayos' && this.view === 'main') this.renderDialog();
    this.reading.key = this.reading.asked = '';
    if (!this.playing) this.onChange();
  }

  private renderLegend() {
    // En el pronóstico no hay nada del satélite para explicar.
    const o = this.futuro ? { ...this.opts, satelite: false, lluvia: false, rayos: false, rayosDensidad: false, tormentasSat: false, peligro: null, megarrayos: false, capeSat: false } : this.opts, sat = o.satelite ? this.sat?.current() : null, ot = this.satOt?.frameTime(), cape = this.cape?.info?.time;
    const h = (t: string | null | undefined) => (t ? hhmm(Date.parse(t)) : '');
    this.legend.update({
      opts: o,
      pal: this.palette,
      tipos: this.tiposALaVista(),
      rayos: this.conRayos ? (this.rayos?.stats() ?? null) : null,
      sat: o.satelite && (sat || this.hora === null) ? { when: h(sat?.time), vis: Boolean(sat?.vis), style: this.nubes, pal: this.paletaDe(this.nubes) } : null,
      ot: o.tormentasSat && !o.peligro && this.satOt ? { r: this.satOt.current(), when: h(ot) } : null,
      largos: o.megarrayos ? this.largos : null,
      tsat: o.tormentasSat || o.peligro ? this.tsat : null,
      camino: this.camino,
      sinoptica: this.conCarta && this.sinop ? sinopticaLegendHtml(this.sinop, this.queCarta, this.hora ?? Date.now(), this.futuro, this.splitHooks?.lugar() ?? null) : '',
      cape: o.capeSat && this.cape ? { info: this.cape.info, when: h(cape), error: this.cape.error } : null,
    });
  }

  // ---------- lectura del punto ----------
  private reading = { key: '', asked: '', point: '', html: '' };
  /** Si el «Detalle y fuentes» de la tarjeta quedó abierto (se mantiene al redibujar). */
  moreOpen = false;

  readingHtml(lng: number, lat: number): string {
    if (this.futuro) return '';
    // La respuesta llega un instante después. Mientras tanto se muestra la lectura anterior de ese mismo punto.
    const o = this.opts, point = `${lng},${lat}`;
    const key = `${point},${this.vista},${o.acumHoras},${this.hora ?? this.slots.at(-1)?.time},${o.rayos}${o.rayosDensidad},${o.megarrayos}`;
    if (this.reading.key !== key && this.reading.asked !== key) {
      this.reading.asked = key;
      void this.leer(lng, lat).then((html) => {
        if (this.reading.asked !== key) return;
        const changed = html !== this.reading.html || this.reading.point !== point;
        this.reading = { key, asked: key, point, html };
        if (changed) this.onChange();
      });
    }
    return this.reading.point === point ? this.reading.html : '';
  }

  private async leer(lng: number, lat: number): Promise<string> {
    const o = this.opts, ctx = await this.ctxAt(lng, lat);
    const h = !o.lluvia ? satHeadline(ctx) : o.producto === 'lluvia' ? lluviaHeadline(ctx) : acumHeadline(ctx, o.acumHoras);
    const tiles = this.ctxTiles(ctx, lng, lat);
    if (!h && !tiles.length) return '';
    const hora = ctx?.rrT ? ` · ${hhmm(Date.parse(ctx.rrT))}` : '';
    // Sin estimación de lluvia pero con rayos encima: la tormenta se dice igual.
    const v = h ?? (stormClass(ctx) !== null ? satHeadline(ctx) : null);
    return card({
      kick: o.lluvia ? `${o.producto === 'lluvia' ? 'Lluvia' : 'Lluvia acumulada'} por satélite${o.producto === 'lluvia' ? hora : ''}` : 'Satélite GOES-19',
      value: v ? esc(v.value) : 'Sin dato',
      unit: v?.unit,
      word: v?.word ? esc(v.word) : undefined,
      est: Boolean(v?.unit),
      sub: v ? '' : 'No hay estimación de lluvia para este punto a esta hora.',
      sections: [section('En este punto', tiles)],
      notes: [...(v?.notes ?? []), o.lluvia ? LIMITES : '', ctx?.rayos ? 'Rayos: satélite GOES-19 (NOAA), ubicación aproximada, ±10 km.' : ''],
      open: this.moreOpen,
    });
  }

  /** Lo que se sabe del punto (servidor): pedidos guardados ~1 min (o fijos para cuadros viejos). */
  private ctxs = new Map<string, { at: number; p: Promise<PointCtx | null> }>();
  private ctxAt(lng: number, lat: number): Promise<PointCtx | null> {
    const t = this.hora;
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

  /** Recuadros: tope que sobresale, rayos, lluvia, tope de la nube y demás. */
  private ctxTiles(ctx: PointCtx | null, lng: number, lat: number): Tile[] {
    const out: Tile[] = [];
    if (ctx?.ot) {
      const [a, b] = otHeightKm(ctx.ot);
      out.push({ k: 'Tope saliente', v: `${Math.round(ctx.ot.btK - 273.15)} °C`, sub: `~${num(a, 1)}–${num(b, 1)} km sobre el yunque · a ${ctx.ot.km} km`, warn: true });
      if (ctx.ot.uv) out.push({ k: 'U/V fría', v: 'Sí', sub: `zona ${Math.round(ctx.ot.uv.diffK)} °C más cálida a ${Math.round(ctx.ot.uv.km)} km del tope`, warn: true });
    }
    const lf = this.opts.megarrayos ? this.largos?.near(lng, lat) : null;
    if (lf) out.push({ ...longFlashText(lf, this.largos!.data?.latest ?? null, this.largos!.data?.megaKm), warn: lf.km >= (this.largos!.data?.megaKm ?? 100) });
    const dn = this.opts.rayosDensidad ? this.rayos?.densAt(lng, lat) : null;
    if (dn != null) out.push({ k: 'Densidad de rayos', v: `${dn}`, sub: `en este cuadro de ~10 km · ${this.opts.rayosMin} min`, warn: dn >= 30 });
    if (ctx?.rayos) {
      const { n, windowMin: w, lastMin } = ctx.rayos;
      out.push({ k: 'Rayos a 10 km', v: n ? `${n}` : 'Ninguno', sub: n ? `en ${w} min · último hace ${Math.max(1, Math.round(lastMin ?? 0))} min` : `en los últimos ${w} min`, warn: n >= 10 });
    } else if (ctx) out.push({ k: 'Rayos a 10 km', v: '—', sub: 'sin datos de esa hora' });
    const conLluvia = this.opts.lluvia && this.opts.producto === 'lluvia';
    if (!conLluvia && ctx && ctx.rr !== null) out.push({ k: 'Lluvia ahora', v: ctx.rr < 0.1 ? 'Nada' : (ctx.tipo && ctx.tipo !== 'lluvia' ? PTYPE_WORD[ctx.tipo] : rainWord(ctx.rr)).replace(/^lluvia /, '').replace(/^./, (c) => c.toUpperCase()), sub: exagera(ctx) ? 'estimada · hoy exagera' : 'estimada' });
    for (const h of [1, 3, 24] as const) {
      const v = ctx?.acum?.[`${h}`];
      if (v === null || v === undefined || (this.acumulado && this.opts.acumHoras === h)) continue;
      out.push({ k: h === 1 ? 'En 1 hora' : `En ${h} horas`, v: v < 0.1 ? 'Nada' : `~${fmtMm(v)} mm`, sub: 'estimada y ajustada con estaciones', warn: v >= 50 });
    }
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

  /** El mapa principal y los de la pantalla dividida. */
  private mapas = () => [this.map, ...(this.split?.captureList() ?? []).map((x) => x.map)];

  // ---------- guardar y compartir ----------
  /** Lo que necesita el guardado (imagen, animación). */
  private captureSource(): CaptureSource {
    /** Espera el cuadro entero; si algo no bajó, lo pide otra vez. false: no se pudo. */
    const wait = async (otra = true): Promise<boolean> => {
      const t0 = Date.now(), maps = this.mapas(), { entero } = await import('./captura.ts');
      const listo = () => (this.tsat?.listo() ?? true) && (this.satOt?.listo() ?? true) && (this.sinop?.listo(this.hora) ?? true) && maps.every(entero);
      const dibujar = () => { for (const m of maps) m.redraw(); };
      await this.splitHooks?.avisos.listos();
      // Un cuadro recién puesto dice «cargado» hasta que el mapa lo dibuja y pide sus teselas: vale si sigue listo después de dibujar otra vez.
      let ok = false;
      for (dibujar(); !ok && Date.now() - t0 < 12_000; ) {
        await new Promise((r) => setTimeout(r, 16));
        if (!listo()) continue;
        dibujar();
        ok = listo();
      }
      if (!maps.some(conFalla)) return ok;
      if (!otra) return false;
      recargarFallas(maps);
      return wait(false);
    };
    const infoOf = (v: VistaId | null, time: number | null, pal: Palette | null, campo: CampoId | null = null): CaptureInfo => {
      if (campo) {
        const c = CAMPOS[campo], e = c.escala, rango: [number, number] = [e[0][0], e[e.length - 1][0]];
        return {
          title: `${c.nombre}${this.futuro ? ' (pronóstico)' : ''}`, time, unit: c.unidad, range: rango, ticks: c.marcas, dibujos: this.splitHooks?.conDibujos(),
          linea: `${this.opts.sinoptica ? 'Frentes: Nubento, no oficial · ' : ''}${campo !== 'chorro' && c.hPa && this.sinop?.campos.medidos?.v.length ? 'Flechas amarillas: viento medido, GOES-19 · Datos: ECMWF y NOAA' : `Datos: ECMWF${this.opts.satelite && !this.futuro ? ' y NOAA' : ''}`}`,
          pal: paletaCampo(e, c.unidad),
        };
      }
      const p = v && esLluvia(v) ? PRODUCTOS[v] : null;
      return {
        title: this.conCarta && !(v && (esPeligro(v) || esLluvia(v))) ? (this.futuro ? 'Sinóptica · pronóstico' : 'Sinóptica') : v && esPeligro(v) ? `${PEL_NOMBRE[v]} (estimado, no oficial)` : v === 'acumulado' ? `Lluvia en ${this.opts.acumHoras === 1 ? '1 hora' : `${this.opts.acumHoras} horas`}` : v ? nombreDe(v).name : 'Mapa',
        time,
        linea: this.futuro ? 'Frentes: cálculo de Nubento, no oficial · Datos: ECMWF' : `${this.conCarta ? 'Frentes: Nubento con ECMWF, no oficial · ' : ''}${p ? 'Lluvia estimada por satélite' : 'Satélite GOES-19'}${this.opts.nowcast ? ' · Seguimiento estimado' : ''}`,
        dibujos: this.splitHooks?.conDibujos(),
        unit: pal ? ESCALA[pal.family].unit : '',
        pal: v && v !== 'foto' && !esPeligro(v) ? pal : null,
        range: pal ? ESCALA[pal.family].range : [0, 1],
        ticks: pal ? ESCALA[pal.family].ticks : [],
      };
    };
    // Lo que ya pasó y el pronóstico no se mezclan en un mismo video: va el lado que se está mirando.
    const adelante = this.futuro, de = () => (adelante ? this.pasados : this.tramo[0]);
    return {
      count: () => (adelante ? this.slots.length : this.sigue ? this.tramo[1] + 1 : this.pasados) - de(),
      index: () => Math.max(0, this.index - de()),
      time: (i) => this.slots[de() + i]!.time,
      adelantar: () => {
        this.sinop?.precargar(this.slots.map((c) => c.time));
        void this.tsat?.precargar(this.horas);
        if (this.conRayos) void this.rayos?.completar();
        void this.largos?.precargar();
        void this.splitHooks?.avisos.listos();
      },
      begin: async (video) => {
        this.capturing = true;
        this.congelar(false);
        this.pause();
        for (let t = 0; t < 40 && this.loading; t++) await new Promise((r) => setTimeout(r, 150));
        await Promise.all([this.sat?.lista(), this.split?.prepared(), this.tsat?.precargar(this.horas), this.sinop?.precargar(this.slots.map((c) => c.time)), this.conRayos && this.rayos?.completar(), this.largos?.precargar(), this.splitHooks?.avisos.listos()]);
        this.rayos?.ocultar(true);
        this.animandoVideo = video;
        this.animando(video);
      },
      end: () => {
        this.capturing = false;
        this.animando(false);
        this.entre(0, 0, null);
        this.desfase = 0;
        this.rayos?.ocultar(false);
        void this.refresh();
      },
      complete: (i) => (adelante || ((!this.opts.lluvia || this.slots[de() + i]!.f !== null) && (!this.opts.satelite || !this.sat || this.sat.current(this.slots[de() + i]!.time) !== null))) && (this.split?.hasAll(this.slots[de() + i]!.time) ?? true),
      go: async (i) => {
        this.entre(0, 0, null);
        this.desfase = 0;
        this.stepTo(de() + i);
        return wait();
      },
      previa: async (d, b) => {
        const x = de(), i = d + x, a = b + x;
        // El pronóstico no se corre: son mapas de modelos.
        if (adelante) return false;
        for (let t = 0; t < 120 && !this.cargado(a, true); t++) await new Promise((r) => setTimeout(r, 100));
        // Siguiendo una tormenta el mapa se corre aunque no haya nubes que correr.
        return this.entre(i, a, 0) || !!this.sigue;
      },
      entre: async (d, b, f) => {
        const x = de(), i = d + x, a = b + x;
        this.entre(i, a, f);
        const min = Math.round(f * 7) * ((this.slots[a].time - this.slots[i].time) / 420_000);
        if (min === this.desfase) return;
        this.desfasar(min);
        // Las figuras las prepara otro hilo: se esperan, o quedarían atrasadas respecto de la nube.
        const ms = this.mapas();
        for (let t = 0; t < 60 && !ms.every((m) => m.areTilesLoaded()); t++) await new Promise((r) => setTimeout(r, 4));
      },
      product: () => this.principal ?? 'mapa',
      rayos: () => {
        const o = this.opts, r = this.rayos;
        if (this.futuro || !o.rayos || !r?.store.latest) return null;
        const v = o.rayosMin * 60_000;
        return { ventana: o.rayosMin, tam: o.rayosTam, punto: o.rayosSimbolo === 'punto', each: (a, b, fn) => r.store.each(a, b, fn), vel: (lon, lat, t) => r.vel(lon, lat, t), preparar: (a, b) => r.prepararVel(a, b), falta: (t) => t - v / 2 > r.store.latest || r.store.missing(t - v, Math.min(t, r.store.latest)) > o.rayosMin / 2 };
      },
      notas: (t) => {
        const a = this.splitHooks?.avisos, megas = this.opts.megarrayos && !this.futuro;
        return `${megas ? (this.largos?.falta(t) ? ' · Megarrayos: sin datos a esta hora' : this.animandoVideo ? ' · Megarrayos (100 km o más) en cámara lenta' : ' · Megarrayos: 100 km o más') : ''}${a && (a.ver('acp') || a.ver('alertas')) && a.falta(t) ? ' · Avisos: pueden faltar a esta hora' : ''}`;
      },
      foco: () => {
        const g = this.sigue;
        return g?.datos && !this.futuro ? { lugar: (t) => g.lugar(t)!, recuadro: (c, t, x, y, s) => g.recuadro(c, t, x, y, s) } : null;
      },
      megas: () => (this.opts.megarrayos && !this.futuro ? (this.largos?.paraVideo() ?? null) : null),
      horaRayos: () => this.hora ?? this.rayos?.store.latest ?? Date.now(),
      libre: () => {
        const c = this.map.getContainer(), R = c.getBoundingClientRect();
        if (this.split?.active) return { x: 0, y: 0, w: R.width, h: R.height };
        const p = document.getElementById('panel')!.getBoundingClientRect();
        // En la compu el panel va al costado; en el celu, abajo, y la barra arriba.
        if (document.documentElement.dataset.modo === 'compu') return p.left > R.width / 2 ? { x: 0, y: 0, w: p.left, h: R.height } : { x: p.right, y: 0, w: R.width - p.right, h: R.height };
        const y = Math.min(this.bar.getBoundingClientRect().bottom, R.height * 0.5), h = Math.min(p.top, R.height) - y;
        return h > 120 ? { x: 0, y, w: R.width, h } : { x: 0, y: 0, w: R.width, h: R.height };
      },
      panels: () => [
        { map: this.map, info: infoOf(this.principal, this.slots[this.index]?.time ?? null, this.vista ? this.paletaDe(this.vista) : null, this.opts.campo ?? (this.opts.sinChorro && !this.opts.peligro ? 'chorro' : null)) },
        ...(this.split?.captureList() ?? []).map((x) => ({ map: x.map, info: infoOf(x.vista, x.time, x.pal) })),
      ],
    };
  }

  private openSave(animacion = false) {
    void import('./guardar.ts').then((m) =>
      m.abrirGuardado({
        src: this.captureSource(),
        link: () => shareLink(this.map, this.principal ?? 'color'),
        periodo: () => {
          const [a, b] = this.tramo, s = this.futuro ? this.slots.slice(this.pasados) : this.slots.slice(a, this.sigue ? b + 1 : this.pasados);
          return s.length > 1 ? `${hhmmDia(s[0].time)} a ${this.futuro ? hhmmDia(s.at(-1)!.time) : hhmm(s.at(-1)!.time)}` : '';
        },
        tormenta: () => this.sigue?.nombre ?? null,
        minutos: () => this.opts.minutes,
        ponerMinutos: async (m) => {
          this.setOption('minutes', m as Opciones['minutes']);
          for (let t = 0; t < 80 && this.loading; t++) await new Promise((r) => setTimeout(r, 100));
        },
        capas: [
          { id: 'rayos', nombre: 'Rayos', puesta: () => this.conRayos, poner: (si) => this.cambiar(si ? { rayos: true } : { rayos: false, rayosDensidad: false }) },
          { id: 'megarrayos', nombre: 'Megarrayos', puesta: () => this.opts.megarrayos, poner: (si) => this.cambiar({ megarrayos: si }) },
          ...(['acp', 'alertas'] as const).map((k) => ({ id: k, nombre: k === 'acp' ? 'Avisos ACP' : 'Alertas', puesta: () => this.splitHooks?.avisos.ver(k) ?? false, poner: (si: boolean) => this.splitHooks?.avisos.poner(k, si) })),
          { id: 'seguimiento', nombre: 'Seguimiento de tormentas', puesta: () => this.opts.nowcast || this.opts.tormentasSat, poner: (si) => this.cambiar({ nowcast: si, tormentasSat: si }) },
        ],
      }, animacion),
    );
  }

  /** Prende (o apaga) una capa desde afuera: los botones de la pantalla de inicio. */
  capa(k: CapaInicio, on: boolean) {
    // Se entra siempre por los topes de nube en colores: la lluvia sola se ve pobre y queda a un toque.
    if (k === 'seguimiento') return on ? this.cambiar({ ...SOLO, satelite: true, satEstilo: 'color', tormentasSat: true, nowcast: true }) : undefined;
    if (on && k === 'satelite') return this.cambiar({ ...SOLO, satelite: true });
    if (on && k === 'sinoptica') return this.cambiar(this.verCarta());
    if (!on && k === 'sinoptica') return this.cambiar({ sinoptica: false, sinIsobaras: false, sinChorro: false, campo: null });
    if (this.opts[k] !== on) this.setOption(k, on);
  }
  /** La carta limpia: frentes e isobaras sobre las nubes, con 12 h para atrás; las tormentas sueltas taparían los frentes. */
  private verCarta(): Partial<Opciones> {
    return { ...SOLO, satelite: true, sinoptica: true, sinIsobaras: true, tormentasSat: false, nowcast: false, minutes: this.minutosCarta };
  }
  /** Un frente tarda horas en moverse: con la carta, 12 h o más para atrás. */
  private get minutosCarta() {
    return Math.max(this.opts.minutes, 720) as Opciones['minutes'];
  }
  capaPrendida(k: CapaInicio) {
    return k === 'seguimiento' ? this.opts.tormentasSat : this.opts[k];
  }

  /** Desde el inicio: el mapa con ese parámetro. */
  peligroDesdeInicio(q: PeligroId) {
    this.verVista(q);
  }

  /** Abre un link compartido. Los de cuando había radar (con otro producto) muestran la lluvia de ahora. */
  openShared(product: string) {
    this.verVista(VISTAS.find((v) => v === product) ?? 'lluvia');
  }

  /** Deja una sola cosa como principal; las nubes quedan de fondo si estaban. */
  private verVista(v: VistaId) {
    this.cambiar({ ...SOLO, ...(esLluvia(v) ? { lluvia: true, producto: v } : esPeligro(v) ? { peligro: v } : { satelite: true, satEstilo: v }) });
  }

  // ---------- animación ----------
  /** Ir a un cuadro (arrastrando la barra o con ‹ ›): se mueve todo: lluvia, nubes, rayos y paneles. */
  private stepTo(i: number) {
    const n = this.slots.length;
    if (n < 2) return;
    this.pause();
    this.animated = true;
    const [a, b] = this.tramo;
    this.index = Math.min(b, Math.max(a, i));
    this.apply();
    this.acompanar(this.slots[this.index].time, false);
  }

  private play() {
    if (this.slots.length < 2 || this.tramo[0] === this.tramo[1]) return;
    this.congelar(false);
    this.playing = true;
    this.animando(true);
    this.animated = true;
    this.sinop?.precargar(this.slots.map((c) => c.time));
    void this.tsat?.precargar(this.horas);
    void this.largos?.precargar();
    if (this.index >= this.tramo[1] || this.index < this.tramo[0]) this.index = this.tramo[0];
    this.apply();
    let antes = performance.now(), espera = 700, trabado = 0, cuarto = 0;
    /** Pasando de una imagen a la otra; si no, quieto en una. */
    let paso: { de: number; a: number; fluye: boolean } | null = null;
    // En un equipo modesto, menos cuadros por segundo: parejo y lento se ve mejor que a los saltos.
    const cada = liviano() ? 36 : 12;
    const tick = (ahora: number) => {
      if (!this.playing) return;
      this.cuadro = requestAnimationFrame(tick);
      const dt = Math.min(120, ahora - antes);
      if (dt < cada) return;
      antes = ahora;
      // Volvió al inicio: el mapa tapado no se anima.
      if (document.documentElement.classList.contains('en-inicio')) return this.pause();
      // Con el dedo en el mapa la animación espera: mover y animar a la vez traba.
      if (this.map.isMoving()) return;
      if (this.opts.megarrayos && !this.futuro && this.slots[this.index]) {
        const t = this.slots[this.index].time, z = paso && paso.a > paso.de ? this.slots[paso.a]?.time : undefined;
        this.largos?.cuadro(z ? t + (z - t) * Math.min(1, this.f) : t);
      }
      const [ini, fin] = this.tramo, n = fin + 1;
      if (!paso) {
        if ((espera -= dt) > 0) return;
        const last = this.index >= n - 1, next = last ? ini : this.index + 1, de = this.slots[this.index], a = this.slots[next];
        if (!de || !a) return this.pause();
        // No se pasa a un cuadro que todavía se está cargando (se vería a medias): se espera un poco, con tope.
        if (trabado < 3000 && !this.cargado(next, trabado < 1500 && !last)) {
          espera = 100;
          trabado += 100;
          if (trabado >= 600) this.setLoadingHint(true);
          return;
        }
        trabado = 0;
        this.setLoadingHint(false);
        // Ir pidiendo cómo se mueven las nubes en los pasos que vienen.
        for (let k = next; k < Math.min(n - 1, next + 5); k++) this.sat?.movListo(this.slots[k].time, this.slots[k + 1].time);
        paso = { de: this.index, a: next, fluye: this.entre(this.index, next, 0) };
        this.f = cuarto = 0;
      }
      // Con megarrayos va más despacio: hay que poder seguir a cada uno.
      const ms = paso.fluye ? pasoMs(this.pasados) : FRAME_MS;
      this.f += dt / (this.opts.megarrayos && !this.futuro ? Math.max(ms * 1.3, Math.min(2800, 26_000 / this.pasados)) : ms);
      if (this.f < 1) {
        if (!paso.fluye) return;
        this.entre(paso.de, paso.a, this.f);
        if (paso.a > paso.de) this.acompanar(this.slots[paso.de].time + (this.slots[paso.a].time - this.slots[paso.de].time) * this.f, true);
        // Lo que va encima acompaña, pero de a saltitos: rehacerlo en cada cuadro trabaría el celular.
        const q = liviano() || paso.a < paso.de ? 0 : Math.floor(this.f * 4) / 4;
        if (q !== cuarto) this.desfasar(((cuarto = q) * (this.slots[paso.a].time - this.slots[paso.de].time)) / 60_000);
        return;
      }
      const sobra = paso.fluye ? this.f - 1 : 0;
      this.index = paso.a;
      paso = null;
      this.f = 0;
      this.desfase = 0;
      this.entre(0, 0, null);
      this.showFrame();
      this.acompanar(this.slots[this.index].time, true);
      // Pausa en el último cuadro (el más reciente) antes de volver a empezar.
      espera = this.index >= this.tramo[1] ? 1100 : -sobra;
    };
    this.cuadro = requestAnimationFrame(tick);
  }

  private cuadro = 0;
  private animandoVideo = false;
  /** Por dónde va entre una imagen y la que sigue (0 a 1). */
  private f = 0;
  /** Minutos desde la imagen: los rayos caen en su minuto real; las tormentas siguen a la velocidad que se les midió. */
  private desfase = 0;
  private animando(si: boolean) {
    this.largos?.setAnimando(si);
    this.tsat?.setAnimando(si);
    this.trayectorias?.setAnimando(si);
    this.split?.setAnimando(si);
  }
  private desfasar(min: number) {
    this.desfase = min;
    this.tsat?.setDesfase(min);
    this.trayectorias?.setDesfase(min);
    this.split?.setDesfase(min);
    if (this.hora !== null) this.largos?.show(this.opts.megarrayos && !this.futuro, this.hora + min * 60_000);
    if (this.slots[this.index]) this.sigue?.ver(this.slots[this.index].time + min * 60_000, this.playing);
    if (this.hora !== null) this.rayos?.setMapTime(this.hora + min * 60_000);
  }

  /** Corre las nubes y la lluvia de un cuadro al otro (`f` null: la imagen real, quieta). false: no hay nada que correr. */
  private entre(de: number, a: number, f: number | null): boolean {
    const x = this.slots[de], y = this.slots[a], va = f !== null && x && y && de < this.pasados && a < this.pasados ? { de: x.time, a: y.time, f } : null;
    const s = this.sat?.entre(va) ?? false, l = this.lluvia?.entre(va && this.opts.lluvia ? { de: x.f, a: y.f, f: va.f } : null) ?? false, p = this.split?.active ? this.split.entre(va) : false;
    return s || l || p;
  }

  /** ¿Ese cuadro ya está entero? `mov`: también cómo se movieron las nubes desde el actual. */
  private cargado(i: number, mov: boolean): boolean {
    const s = this.slots[i], t = s.time, de = this.slots[this.index].time;
    return (!this.opts.lluvia || (this.lluvia?.isLoaded(s.f) ?? true)) && (i >= this.pasados || (this.sat?.listo(t) ?? true)) && (this.sinop?.listo(t) ?? true) && (!this.split?.active || this.split.listo(t)) && (!mov || (this.sat?.movListo(de, t) ?? true));
  }

  /** Paso liviano de la animación: cambia las capas de lluvia y nubes, y el texto de la barra; nada más. */
  private showFrame() {
    if (!this.slots[this.index]) return this.apply();
    this.syncLluvia();
    this.syncCapas();
    this.applyTracks();
    if (this.split?.active) this.split.setTime(this.hora, this.horas, this.animated);
    // La hora de las imágenes en las referencias acompaña a la animación.
    const k = `${this.opts.satelite && this.sat?.current()?.id}|${this.opts.tormentasSat && this.satOt?.current()?.frame}|${this.camino?.time}|${this.conCarta && this.sinop?.carta(this.hora)?.t}|${this.futuro}`;
    if (k !== this.legendKey) {
      this.legendKey = k;
      this.renderLegend();
    }
    this.render();
  }

  private setLoadingHint(on: boolean) {
    this.bar.classList.toggle('waiting', on);
  }

  private quietoTimer = 0;
  private congelar(si: boolean) {
    this.sat?.congelar(si);
    this.lluvia?.congelar(si);
  }

  private pause() {
    const iba = this.playing;
    this.playing = false;
    this.setLoadingHint(false);
    cancelAnimationFrame(this.cuadro);
    if (iba) {
      // Queda en la imagen real más cercana.
      if (this.f >= 0.5 && this.index < this.tramo[1]) this.index++;
      this.f = this.desfase = 0;
      this.animando(false);
      this.entre(0, 0, null);
      this.showFrame();
      if (this.sigue) this.acompanar(this.slots[this.index].time, false);
    }
    this.render();
  }

  private setOption<K extends keyof Opciones>(k: K, v: Opciones[K]) {
    this.cambiar({ [k]: v } as Partial<Opciones>);
  }

  private cambiar(c: Partial<Opciones>) {
    this.opts = { ...this.opts, ...c };
    if ('sinoptica' in c || 'sinIsobaras' in c || 'sinChorro' in c || 'campo' in c || 'split' in c || 'minutes' in c) {
      this.sinop?.show(this.queCarta, this.hora);
      this.rebuild(this.cuadros);
    }
    ponerHistoria(this.opts.minutes);
    if (GUARDADAS.some((k) => k in c)) saveOptions(this.opts);
    this.apply();
    // Otra lluvia u otra cantidad de tiempo: hay que pedir los cuadros (si no cambió nada de eso, no pide).
    void this.refresh();
    if ('splitVistas' in c || 'acumHoras' in c || 'minutes' in c) void this.split?.refresh(true);
    if ('rayosMin' in c || 'rayosTiempo' in c || 'minutes' in c) this.rayos?.kick();
    if ('rayosGuardar' in c) this.rayos?.retentionChanged();
    if ('rayosDensidad' in c) this.rayos?.render();
    this.renderDialog();
  }

  // ---------- interfaz ----------
  /** Un toque en cualquier botón del menú (bandeja o galería): lluvia, nubes, capa, pantalla dividida… */
  private elegir(q: string) {
    const o = this.opts;
    if (q === 'guardar') return this.openSave();
    if (q === 'analizar') return void document.dispatchEvent(new CustomEvent('nb-analizar'));
    if (q === 'galeria' || q === 'opts') {
      this.tab = q === 'galeria' ? 'elegir' : 'mapa';
      return this.openDialog(true);
    }
    // Tocar lo que ya se ve lo apaga.
    if (this.prendido(q)) {
      if (q.startsWith('lluvia:')) return this.setOption('lluvia', false);
      if (q.startsWith('estilo:')) return this.setOption('satelite', false);
      if (q.startsWith('split:')) return this.setOption('split', 1);
      if (q.startsWith('peligro:')) return this.setOption('peligro', null);
      if (q === 'capeSat') return this.setOption('capeSat', false);
      if (q.startsWith('campo:')) return this.cambiar({ campo: null, satelite: true });
    }
    if (q === 'fondo:nubes') return this.setOption('satelite', !o.satelite);
    if (q === 'fondo:lluvia') return this.setOption('lluvia', !o.lluvia);
    if (q === 'limpiar') return this.limpiar();
    if (q.startsWith('peligro:')) return this.setOption('peligro', q.slice(8) as PeligroId);
    // El campo pinta todo el mapa: al prenderlo salen las nubes (vuelven con «Junto con», y ahí se ven las dos cosas).
    if (q.startsWith('campo:')) {
      const campo = q === 'campo:viento' ? 'v850' : (q.slice(6) as CampoId);
      return this.cambiar({ campo, ...(o.campo ? {} : { satelite: false, lluvia: false, capeSat: false }), ...(this.conCarta ? {} : { minutes: this.minutosCarta }) });
    }
    // Lluvia e inestabilidad pintan todo el mapa: va una de las dos. Lo de «Severo» son polígonos y queda arriba.
    if (q === 'lluvia:ahora') return this.cambiar({ capeSat: false, lluvia: true, producto: 'lluvia' });
    if (q.startsWith('lluvia:')) return this.cambiar({ capeSat: false, lluvia: true, producto: 'acumulado', acumHoras: Number(q.slice(7)) as Opciones['acumHoras'] });
    if (q.startsWith('split:')) return this.setOption('split', Number(q.slice(6)) as Opciones['split']);
    // Cambiar las nubes no saca lo de «Severo» que esté encima.
    if (q.startsWith('estilo:')) return this.cambiar({ lluvia: false, capeSat: false, satelite: true, satEstilo: q.slice(7) as NubesId });
    if (q === 'capeSat') return this.cambiar({ lluvia: false, campo: null, capeSat: true });
    if (q === 'alertas') return void document.dispatchEvent(new CustomEvent('nb-alertas', { detail: !this.alertsShown }));
    if (q === 'acp') return void this.splitHooks?.avisos.poner('acp', !this.prendido(q));
    if (q.startsWith('minutos:')) return this.setOption('minutes', Number(q.slice(8)) as Opciones['minutes']);
    // Desde el menú la carta se suma a lo que ya se ve: sirve para comparar.
    if (q === 'sinoptica') return this.cambiar(o.sinoptica ? { sinoptica: false } : this.conCarta ? { sinoptica: true } : { sinoptica: true, sinIsobaras: true, minutes: this.minutosCarta });
    // Los tres tipos de rayos se combinan como se quiera.
    const k = q as 'nowcast' | 'tormentasSat' | 'rayos' | 'rayosDensidad' | 'megarrayos';
    this.setOption(k, !o[k]);
  }

  /** Vuelve el mapa a como se entra: una cosa sola y sin nada encima. La configuración queda. */
  private limpiar() {
    this.soltarTormenta();
    const guardado = Object.fromEntries(GUARDADAS.map((k) => [k, this.opts[k]]));
    if (this.alertsShown) document.dispatchEvent(new CustomEvent('nb-alertas', { detail: false }));
    this.cambiar({ ...DEFAULT_OPTIONS, ...guardado });
  }
  private get cambiado(): boolean {
    return this.alertsShown || (Object.keys(DEFAULT_OPTIONS) as (keyof Opciones)[]).some((k) => !(GUARDADAS as readonly string[]).includes(k) && k !== 'producto' && k !== 'acumHoras' && this.opts[k] !== DEFAULT_OPTIONS[k]);
  }

  /** ¿Está prendido lo que hace este botón? */
  private prendido(q: string): boolean {
    const o = this.opts;
    if (q.startsWith('lluvia:')) return o.lluvia && (o.producto === 'lluvia' ? q === 'lluvia:ahora' : q === `lluvia:${o.acumHoras}`);
    if (q.startsWith('estilo:')) return o.satelite && !o.lluvia && !o.capeSat && o.satEstilo === q.slice(7);
    if (q === 'fondo:nubes') return o.satelite;
    if (q === 'campo:viento') return esViento(o.campo);
    if (q.startsWith('campo:')) return o.campo === q.slice(6);
    if (q === 'fondo:lluvia') return o.lluvia;
    if (q.startsWith('split:')) return o.split === Number(q.slice(6));
    if (q.startsWith('peligro:')) return o.peligro === q.slice(8);
    if (q === 'alertas') return this.alertsShown;
    if (q === 'acp') return this.splitHooks?.avisos.ver('acp') ?? false;
    if (q.startsWith('minutos:')) return o.minutes === Number(q.slice(8));
    return Boolean(o[q as keyof Opciones]);
  }

  private bindUi() {
    this.bar.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-r]')?.dataset.r;
      if (a === 'play') this.playing ? this.pause() : this.play();
      if (a === 'opts') this.openDialog(true);
      if (a === 'capas') return this.toggleTray(this.tray ?? this.ultima);
      if (a === 'prev' || a === 'next') this.stepTo(this.index + (a === 'next' ? 1 : -1));
      if (a === 'hist') {
        const i = RR_HISTORY.indexOf(this.opts.minutes);
        this.setOption('minutes', RR_HISTORY[(i + 1) % RR_HISTORY.length]);
      }
      const q = (e.target as HTMLElement).closest<HTMLElement>('[data-q]')?.dataset.q;
      const cat = (e.target as HTMLElement).closest<HTMLElement>('[data-cat]')?.dataset.cat;
      if (cat) return this.toggleTray(cat as Categoria);
      if (a === 'live') return this.stepTo(this.pasados - 1);
      const mu = (e.target as HTMLElement).closest<HTMLElement>('[data-paleta]');
      if (mu) return this.choosePalette(mu.dataset.paleta!, mu.dataset.fam as Family);
      if (q) this.elegir(q);
    });
    // En el celu, tocar el mapa cierra las fotos: queda más lugar para mirar.
    document.addEventListener('pointerdown', (e) => {
      if (this.tray && document.documentElement.dataset.modo === 'celu' && (e.target as Element).closest?.('.maplibregl-canvas-container')) this.toggleTray(this.tray);
    });
    // El selector de qué muestra un panel de la pantalla dividida.
    document.addEventListener('nb-split-vista', (e) => {
      const { pane, vista } = (e as CustomEvent<{ pane: number; vista: VistaId }>).detail;
      // Panel 1: es el mapa principal.
      if (pane < 0) return this.verVista(vista);
      const list = [...this.opts.splitVistas];
      list[pane] = vista;
      this.setOption('splitVistas', list);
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
      const mu = t.closest<HTMLElement>('[data-paleta]');
      if (mu) return this.choosePalette(mu.dataset.paleta!, mu.dataset.fam as Family);
      if (pal) {
        this.palFam = (t.closest<HTMLElement>('[data-fam]')?.dataset.fam as Family) ?? this.palFam;
        return this.paletteAction(pal);
      }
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
        const num = NUMERICAS.includes(k);
        if (String(this.opts[k]) !== seg.value) this.setOption(k, (num ? Number(seg.value) : seg.value) as never);
      }
    });
    this.dialog.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.pal === 'file') return void this.readFile(el);
      if (el.dataset.pe) return this.editDraft(el, el.dataset.pe);
      const k = el.name as keyof Opciones;
      if (el.type === 'checkbox' && k in this.opts) this.setOption(k, el.checked as never);
    });
    this.dialog.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.name === 'opacity' || el.name === 'satOpacity') {
        // Mientras se arrastra no se rearma el diálogo (perdía el scroll y el dedo): solo el número.
        const v = Number(el.value);
        const out = el.closest('label')?.querySelector('.muted');
        if (out) out.textContent = `${v} %`;
        this.opts = { ...this.opts, [el.name]: v / 100 };
        saveOptions(this.opts);
        this.syncLluvia();
        this.syncCapas();
        this.split?.setTime(this.hora, this.horas, this.animated);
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
  private choosePalette(id: string, f = this.palFam) {
    this.setOption('palettes', { ...this.opts.palettes, [f]: id });
  }

  private showView(v: 'main' | 'import' | 'edit') {
    this.view = v;
    this.palError = null;
    this.renderDialog();
    this.dialog.querySelector<HTMLElement>('.sheet')?.scrollTo(0, 0);
    this.dialog.querySelector<HTMLElement>(v === 'main' ? '[data-paleta][aria-pressed="true"]' : '[data-pal="back"]')?.focus();
  }

  private paletteAction(a: string) {
    const pal = this.paletaFam(this.palFam);
    if (a === 'back') return this.showView('main');
    if (a === 'import') return this.showView('import');
    if (a === 'new' || a === 'edit') {
      this.draft = draftFrom(pal, a === 'new' || !pal.custom);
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
      return this.choosePalette('');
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
    const fam = this.palFam;
    const text = this.dialog.querySelector<HTMLTextAreaElement>('[name="paltext"]')?.value ?? '';
    const name = this.dialog.querySelector<HTMLInputElement>('[name="palname"]')?.value.trim() || 'Paleta importada';
    try {
      const parsed = parsePal(text, { id: 'x', name, family: fam });
      const id = saveCustom({ name, family: parsed.family, text });
      this.palVersion++;
      this.view = 'main';
      if (parsed.family !== fam) {
        // Es para otra cosa: queda elegida para esa y se avisa.
        this.opts = { ...this.opts, palettes: { ...this.opts.palettes, [parsed.family]: id } };
        saveOptions(this.opts);
        alert(`La paleta es de ${ESCALA[parsed.family].nombre}: se va a ver cuando la prendas.`);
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
    if (!d) return;
    const range = ESCALA[d.family].range, sat = esSat(d.family);
    const name = this.dialog.querySelector<HTMLInputElement>('[name="palname"]');
    if (name) d.name = name.value;
    const i = Number(el.closest<HTMLElement>('[data-i]')?.dataset.i);
    const s = d.stops[i];
    if (what === 'add') {
      const last = d.stops[d.stops.length - 1];
      d.stops.push({ v: last ? sat ? last.v + 5 : Math.min(range[1], +(last.v + (range[1] - range[0]) / 10).toFixed(1)) : range[0], c: last ? [...last.c] : [0, 200, 0, 255] });
    } else if (what === 'del' && s) d.stops.splice(i, 1);
    else if (what === 'v' && s) s.v = Number((el as HTMLInputElement).value);
    else if (what === 'c' && s) setStopColor(s, (el as HTMLInputElement).value);
    else if (what === 'solid' && s) s.solid = (el as HTMLInputElement).checked;
    if (redraw && (what === 'add' || what === 'del')) return this.renderDialog();
    const prev = this.dialog.querySelector<HTMLElement>('.pal-prev');
    if (prev) prev.style.background = draftGradient(d);
  }

  private saveDraft() {
    const d = this.draft;
    if (!d) return;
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
        <button type="button" class="rb-capas" data-r="capas" aria-expanded="false" aria-label="Capas y opciones del mapa">${ICO.capas}<span>Capas</span></button>
      </div>
      <div class="rseek"><button type="button" class="rbtn play" data-r="play"></button>
        <button type="button" class="rstep" data-r="prev" aria-label="Cuadro anterior">‹</button>
        <div class="rb-line"><input type="range" data-r="seek" min="0" max="0" value="0" aria-label="Momento que se ve en el mapa"><p class="rb-hs"><span></span><span></span></p></div>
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
  private tray: Categoria | null = document.documentElement.dataset.modo === 'compu' ? 'satelite' : null;

  /** En el celu la barra es una tira: «Capas» abre las categorías donde se las dejó. */
  private ultima: Categoria = 'satelite';

  private toggleTray(c: Categoria) {
    this.tray = this.tray === c ? null : c;
    this.ultima = c;
    this.renderQuick();
  }

  /** La foto de ejemplo de lo que se está viendo. */
  private escActual(): string | null {
    const v = this.vista;
    if (this.opts.campo) return CAPAS.sinoptica.find((x) => this.prendido(x.q) && x.q.startsWith('campo:'))!.esc;
    if (this.futuro) return 'sinoptica';
    if (this.opts.peligro) return this.opts.peligro;
    if (this.opts.capeSat) return 'capeSat';
    return v === 'acumulado' ? `acum${this.opts.acumHoras}` : v;
  }

  /** Paleta de cada foto de ejemplo. */
  private palEsc = (id: string): Palette | null => (id === 'lluvia' || id === 'color' || id === 'combo' || id === 'vapor' ? this.paletaDe(id) : id.startsWith('acum') ? this.paletaDe('acumulado') : null);

  /** Bandeja y pestañas: se rearman solo si cambió algo (render() corre en cada paso de la animación). */
  private renderQuick() {
    const host = this.bar.querySelector<HTMLElement>('.rb-tray');
    if (!host ) return;
    const o = this.opts;
    const todas = CATEGORIAS.map((c) => ({ c: c.id, on: CAPAS[c.id].filter((x) => this.prendido(x.q)) }));
    const tema = document.documentElement.dataset.theme;
    const key = `${this.tray}|${tema}|${this.vista}|${o.sinoptica}${o.sinIsobaras}${o.sinChorro}${o.campo}|${o.acumHoras}|${o.minutes}${this.prendido('acp')}${o.rayos}|${JSON.stringify(o.palettes)}|${this.palVersion}|${o.satelite}${o.lluvia}${this.cambiado}|${todas.map((t) => t.on.map((x) => x.q)).join()}`;
    if (key === this.quickKey) return;
    this.quickKey = key;
    for (const b of this.bar.querySelectorAll<HTMLElement>('[data-cat]')) {
      b.setAttribute('aria-expanded', String(b.dataset.cat === this.tray));
      b.classList.toggle('hay', todas.find((t) => t.c === b.dataset.cat)!.on.length > 0);
    }
    this.bar.querySelector('.rb-img')!.innerHTML = this.escActual() ? escenaImg(this.escActual()!, true) : ICO.satelite;
    host.hidden = !this.tray;
    this.bar.querySelector('.rb-capas')!.setAttribute('aria-expanded', String(Boolean(this.tray)));
    document.documentElement.classList.toggle('rb-abierta', Boolean(this.tray));
    // Conservar adónde se deslizó.
    const x = host.dataset.de === this.tray ? (host.firstElementChild?.scrollLeft ?? 0) : 0;
    const xt = host.dataset.de === this.tray ? host.querySelector('.pm-t')?.scrollLeft : undefined;
    host.dataset.de = this.tray ?? '';
    host.innerHTML = this.tray
      ? `<div class="rb-tiles${CAPAS[this.tray].length > 10 ? ' muchas' : ''}" role="group">${CAPAS[this.tray]
          .map((t) => `<button type="button" class="rt" data-q="${t.q}" aria-pressed="${this.prendido(t.q)}" title="${esc(t.frase)}">${escenaImg(t.esc, true)}<span>${esc(t.nombre)}</span></button>`)
          .join('')}${this.tray === 'mas' ? `<button type="button" class="rt rt-ico" data-q="analizar">${LAPIZ}<span>Analizar</span></button><button type="button" class="rt rt-ico" data-q="opts">${ICO.opciones}<span>Opciones</span></button>` : ''}</div>${this.tray === 'sinoptica' ? this.tiraCarta() : this.tiraFondo()}${this.tiraPaletas()}`
      : '';
    if (host.firstElementChild) host.firstElementChild.scrollLeft = x;
    const tira = host.querySelector<HTMLElement>('.pm-t'), el = tira?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (tira && el) tira.scrollLeft = xt ?? el.offsetLeft - tira.clientWidth / 2 + el.offsetWidth / 2;
    pintarEscenas(this.bar, this.palEsc);
  }

  /** Qué queda de fondo debajo de lo elegido, con su interruptor a la vista; y el botón para dejar el mapa como al entrar. */
  private tiraFondo(): string {
    const b = (q: string, n: string) => `<button type="button" class="rf" data-q="${q}" aria-pressed="${this.prendido(q)}"><i aria-hidden="true"></i>${n}</button>`;
    const fondo = this.tray === 'mas' ? '' : `<span>De fondo</span>${b('fondo:nubes', 'Nubes')}${b('fondo:lluvia', 'Lluvia')}`;
    return fondo || this.cambiado ? `<div class="rb-fondo" role="group" aria-label="De fondo">${fondo}${this.cambiado ? '<button type="button" class="rf-x" data-q="limpiar">Limpiar mapa</button>' : ''}</div>` : '';
  }

  /** Con la carta: qué más se ve junto, y cuántas horas para atrás llega la barra. */
  private tiraCarta(): string {
    const b = (q: string, n: string) => `<button type="button" data-q="${q}" aria-pressed="${this.prendido(q)}">${n}</button>`;
    const altura = esViento(this.opts.campo) ? `<span id="rb-j0">Altura</span><div role="group" aria-labelledby="rb-j0">${NIVELES.map((n) => `<button type="button" data-q="campo:${n}" aria-pressed="${this.opts.campo === n}" title="${esc(CAMPOS[n].que)}">${CAMPOS[n].corto}</button>`).join('')}</div>` : '';
    return `<div class="rb-junto">${altura}<span id="rb-j1">Junto con</span><div role="group" aria-labelledby="rb-j1">${JUNTO.map(([q, n]) => b(q, n)).join('')}</div>
      <span id="rb-j2">Historial</span><div role="group" aria-labelledby="rb-j2">${[360, 720, 1440].map((m) => b(`minutos:${m}`, `${m / 60} h`)).join('')}${this.cambiado ? '<button type="button" class="rf-x" data-q="limpiar">Limpiar mapa</button>' : ''}</div></div>`;
  }

  /** Los colores de lo que se ve, a un toque, debajo de las fotos de Satélite y de Seguimiento. */
  private tiraPaletas(): string {
    const o = this.opts;
    const v: VistaId | null = this.tray === 'satelite' && this.vista === o.satEstilo && o.satEstilo !== 'foto' ? o.satEstilo : this.tray === 'seguimiento' && o.lluvia ? o.producto : null;
    if (!v) return '';
    const p = this.paletaDe(v);
    return `<div class="pm-t" role="group" aria-label="Colores (${ESCALA[p.family].nombre})">${muestras(p.family, p.id)}</div>`;
  }

  private render() {
    this.skeleton();
    const o = this.opts, cur = this.slots[this.index];
    const falta = o.lluvia && this.error !== null && !cur?.f;
    let text: string;
    if (this.loading && !cur) text = '<span class="muted">Cargando…</span>';
    else if (falta && !this.error) text = '<span class="muted">Juntando las imágenes: probá en unos minutos</span>';
    else if (falta) text = `<span class="warn" title="${esc(this.error!)}">Lluvia no disponible por ahora</span>`;
    else if (!cur) text = 'Tocá para elegir qué ver';
    else {
      const cob = cur.f?.coverage ?? 1;
      const extra = this.acumulado && cob < 0.95 ? ` · <span class="warn">con el ${Math.round(cob * 100)} % de las imágenes: puede quedar corto</span>` : o.satelite && this.sat?.times().length && !this.sat.current() ? ' · sin nubes de esa hora' : '';
      text = `<strong>${this.acumulado ? 'hasta las ' : ''}${hhmmDia(cur.time)}</strong><span class="muted"> · ${ago(cur.time, Date.now())}${this.futuro ? '' : extra}</span>${this.error ? ` <span class="warn" title="${esc(this.error)}">⚠</span>` : ''}`;
    }
    const rtext = this.bar.querySelector('.rtext')!;
    rtext.innerHTML = text;
    const pel = this.opts.peligro;
    const nombre = o.campo && !pel ? CAMPOS[o.campo].nombre : this.conCarta && (this.futuro || (!pel && !o.lluvia && !o.capeSat)) ? (this.futuro ? 'Pronóstico' : 'Sinóptica') : pel ? PEL_NOMBRE[pel] : this.opts.capeSat ? 'Inestabilidad' : !this.vista ? 'Mapa' : this.acumulado ? `Lluvia · ${this.opts.acumHoras === 1 ? '1 hora' : `${this.opts.acumHoras} horas`}` : this.opts.lluvia ? 'Lluvia ahora' : NUBES[this.nubes].name;
    const nm = this.bar.querySelector('.rb-name')!;
    if (nm.textContent !== nombre) nm.textContent = nombre;
    if (cur && this.sigue?.datos) this.sigue.ver(cur.time + this.desfase * 60_000, this.playing);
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
    this.bar.querySelector<HTMLElement>('[data-r="live"]')!.hidden = n < 2 || this.playing || this.index === this.pasados - 1;
    const hs = row.querySelectorAll('.rb-hs span');
    hs[0].textContent = n > 1 ? hhmmDia(this.slots[0].time) : '';
    hs[1].textContent = n > 1 ? n > this.pasados ? `+${Math.round((this.slots[n - 1].time - Date.now()) / 3600_000)} h` : hhmm(this.slots[n - 1].time) : '';
    for (const b of row.querySelectorAll<HTMLButtonElement>('.rstep')) b.disabled = n < 2 || (b.dataset.r === 'prev' ? this.index <= 0 : this.index >= n - 1);
    const hb = row.querySelector<HTMLButtonElement>('[data-r="hist"]')!;
    const m = this.opts.minutes;
    const hTxt = m < 60 ? `${m} min` : `${m / 60} h`;
    if (hb.textContent !== hTxt) {
      hb.textContent = hTxt;
      hb.title = hb.ariaLabel = `La barra llega ${hTxt} para atrás. Tocá para cambiar (hasta 24 h).`;
    }
    // El acumulado es un solo cuadro: no hay para dónde ir.
    hb.hidden = this.acumulado;
    seek.max = String(Math.max(0, n - 1));
    if (document.activeElement !== seek || this.playing) seek.value = String(this.index);
    // Cuánto va pintado y una marca por cada cuadro.
    seek.style.setProperty('--p', String(n > 1 ? this.index / (n - 1) : 1));
    // Hasta dónde llega lo observado, cuando la barra sigue con el pronóstico.
    seek.classList.toggle('con-futuro', n > this.pasados);
    seek.style.setProperty('--h', String(n > 1 ? (this.pasados - 1) / (n - 1) : 1));
    seek.style.setProperty('--n', String(Math.max(1, n - 1)));
    seek.setAttribute('aria-valuetext', cur ? hhmmDia(cur.time) : '');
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
    if (this.view === 'import') return void (this.dialog.innerHTML = importView(this.palFam, this.palError));
    if (this.view === 'edit' && this.draft) return void (this.dialog.innerHTML = editorView(this.draft, this.palError));
    const o = this.opts;
    const sw: SwFn = (name, label, help) =>
      optRow(`r-${name}`, SUB[name] ? `${label}<small>${SUB[name]}</small>` : label, help, `<input type="checkbox" class="switch" name="${name}" ${o[name] ? 'checked' : ''}>`, 'label');
    const seg: SegFn = (k, items, cls = '') =>
      `<div class="seg ${cls}" role="group">${items.map(([v, l]) => `<button type="button" data-seg="${k}" value="${v}" aria-pressed="${String(o[k]) === v}">${l}</button>`).join('')}</div>`;
    const tabs: [typeof this.tab, string][] = [['elegir', 'Qué ver'], ['mapa', 'Satélite y lluvia'], ['tormentas', 'Tormentas'], ['rayos', 'Rayos']];
    const body = { elegir: () => this.tabElegir(), mapa: () => this.tabMapa(sw, seg), tormentas: () => this.tabTormentas(sw, seg), rayos: () => this.tabRayos(sw, seg) }[this.tab]();
    this.dialog.innerHTML = `
      <div class="rsheet" role="document">
        <header class="rs-top"><h2>${this.tab === 'elegir' ? '¿Qué querés ver?' : 'Opciones'}</h2><button type="button" class="rs-x" data-r="close">Listo</button>
          <div class="rs-tabs" role="tablist">${tabs.map(([id, l]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${this.tab === id}">${l}</button>`).join('')}</div></header>
        <div class="rs-body">${body}</div>
      </div>`;
    pintarEscenas(this.dialog, this.palEsc);
  }

  /** Galería: todo lo que se puede poner en el mapa, con una foto de cómo se ve y qué es en una frase. */
  private tabElegir(): string {
    return `${CATEGORIAS.map(
      (c) => `<section class="ga"><h3>${c.titulo}</h3><p>${c.bajada}</p><div class="ga-g">${CAPAS[c.id]
        .map(
          (t) => `<button type="button" class="ga-c" data-q="${t.q}" aria-pressed="${this.prendido(t.q)}">${escenaImg(t.esc)}<b>${esc(t.nombre)}</b><span>${esc(t.frase)}${t.calc ? ' <i>Estimado por Nubento.</i>' : ''}</span></button>`,
        )
        .join('')}</div></section>`,
    ).join('')}<p class="muted small ga-pie">Las fotos son una tormenta real del 22/12/2026 vista por el GOES-19, siempre la misma, para comparar cómo se ve cada cosa. Los símbolos de encima son de ejemplo. Mapa © OpenMapTiles, © OpenStreetMap.</p>`;
  }

  private tabMapa(sw: SwFn, seg: SegFn): string {
    const o = this.opts;
    return `${grupo('Satélite', `
      ${sw('satelite', 'Mostrar las nubes', 'Las ve el satélite GOES-19 de NOAA, cada 10 minutos. El infrarrojo mide la temperatura del tope, de día y de noche: cuanto más fría, más alta la nube. La foto (canal visible) solo sale de día. Al animar, entre una imagen y la otra las nubes se desplazan según cuánto se movieron: es para verlo fluido; en pausa siempre se ve la imagen real.')}
      ${o.satelite ? `${optCol('r-est', 'Cómo se ven', '', seg('satEstilo', [['color', 'Infrarrojo'], ['combo', 'Foto color'], ['foto', 'Foto'], ['vapor', 'Vapor']], 'seg4'))}
      <label class="opt col"><span class="ot"><strong>Opacidad</strong> <span class="muted">${Math.round(o.satOpacity * 100)} %</span></span>
        <input type="range" name="satOpacity" min="20" max="100" step="5" value="${Math.round(o.satOpacity * 100)}"></label>
      ${o.satEstilo === 'foto' ? '' : paletteSection(this.paletaDe(o.satEstilo))}` : ''}`)}${grupo('Lluvia', `
      ${sw('lluvia', 'Mostrar la lluvia', LIMITES)}
      ${this.acumulado ? optCol('r-acum', 'Lluvia de las últimas', '', seg('acumHoras', [['1', '1 hora'], ['3', '3 horas'], ['24', '24 horas']])) : ''}
      <label class="opt col"><span class="ot"><strong>Opacidad</strong> <span class="muted">${Math.round(o.opacity * 100)} %</span></span>
        <input type="range" name="opacity" min="20" max="100" step="5" value="${Math.round(o.opacity * 100)}"></label>
      ${sw('smooth', 'Suavizado', 'La estimación viene en cuadros de ~2,5 km. Suavizada se ven bordes redondeados; es solo visual, no agrega información.')}
      ${paletteSection(this.palette)}`)}${grupo('Tiempo y pantalla', `
      ${this.acumulado ? '' : optCol('r-min', 'Hasta dónde llega la barra', 'Cuánto para atrás se puede ver y animar. Con más tiempo, la animación tarda más en cargar.', seg('minutes', [['60', '1 h'], ['120', '2 h'], ['180', '3 h'], ['360', '6 h'], ['720', '12 h'], ['1440', '24 h']], 'segp'))}
      ${optCol('r-split', 'Pantalla dividida', '<p>Ver la misma tormenta de distintas formas a la vez: 2 o 4 paneles, todos con el mismo lugar, zoom y hora. Qué muestra cada panel se elige en su etiqueta.</p><p class="muted">Cada panel es otro mapa: en celulares viejos puede andar más lento.</p>', seg('split', [['1', 'Uno'], ['2', 'Dos'], ['4', 'Cuatro']]))}`)}
      <p class="muted small">Muestra lo que ya está pasando, no un pronóstico. Fuente: GOES-19 (NOAA); la lluvia la estima Nubento. El mapa de fondo se cambia en Ajustes → Mapa.</p>`;
  }

  private tabTormentas(sw: SwFn, seg: SegFn): string {
    const o = this.opts;
    return `${grupo('Dónde están', `
      ${sw('tormentasSat', 'Tormentas en vivo', '<p>Nubes muy frías con rayos, que el satélite GOES-19 ve como una tormenta. Con esto apagado no se dibujan, pero igual podés tocar el núcleo y ver su ficha: temperatura del tope, rayos por minuto, si crece o se debilita y las señales de tormenta severa.</p><p class="muted">Son señales vistas desde arriba: no miden granizo ni viento en el suelo, y no reemplazan a las alertas del SMN.</p>')}`)}${grupo('Hacia dónde van', `
      ${sw('nowcast', 'Seguimiento', 'Para cada tormenta con rayos: por dónde pasó (línea gris, observado) y hacia dónde iría si sigue igual (zona sombreada o línea punteada). Lo de adelante es una estimación, no un dato observado ni un pronóstico del SMN: no sabe si la tormenta va a crecer, debilitarse o desaparecer. En la animación acompaña a cada imagen: muestra hacia dónde iba en ese momento.')}
      ${
        o.nowcast
          ? `${optCol('r-nmin', 'Proyección', 'Hasta cuántos minutos hacia adelante dibujar hacia dónde iría.', seg('nowcastMin', [['30', '30 min'], ['60', '1 h']]))}
      ${optCol('r-nsty', 'Estilo', 'Zona: por dónde podría pasar, más ancha cuanto menos segura es la medida. Línea: el camino más probable, con marcas cada 15 min. Frente: el ancho de la tormenta cada 15 min. Todo se achica al alejar el mapa.', seg('nowcastStyle', [['ambas', 'Zona y línea'], ['zona', 'Zona'], ['linea', 'Línea'], ['barras', 'Frente']]))}
      ${sw('nowcastEtiqueta', 'Rumbo y velocidad', 'En la punta de cada línea: hacia dónde va y a qué velocidad («ENE a 50 km/h»: hacia el este-noreste). Medido con las últimas imágenes: es una estimación.')}`
          : ''
      }`)}`;
  }

  private tabRayos(sw: SwFn, seg: SegFn): string {
    const o = this.opts;
    const head = sw(
      'rayos',
      'Rayos',
      'Lo que detectó el satélite GOES-19 de NOAA (sensor GLM): rayos entre nubes y a tierra, ubicación aproximada (±10 km). El satélite no distingue rayos positivos de negativos: eso solo lo miden redes en tierra, que no publican sus datos abiertos.',
    );
    if (!this.conRayos) return grupo('', head);
    const st = this.rayos?.stats() ?? null;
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
        '«Con el mapa»: al animar (▶), los rayos muestran la misma hora que cada cuadro; en el último, los de ahora. «Siempre ahora»: los últimos aunque el mapa muestre otra hora. Para la animación hace falta tener los rayos de ese rato: al abrir se pide la última hora.',
        seg('rayosTiempo', [['mapa', 'Con el mapa'], ['ahora', 'Siempre ahora']]),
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
