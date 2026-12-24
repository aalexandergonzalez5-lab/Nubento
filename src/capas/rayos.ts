/**
 * Rayos sobre el mapa: lo que detectó el satélite GOES-19 (GLM, NOAA), con símbolos chicos para no tapar lo de abajo.
 * El servidor ya recortó y resumió los archivos: acá solo llegan puntos, que se juntan minuto a minuto
 * (rayos-store.ts) para poder ir para atrás, animarlos y contarlos.
 *
 * El GLM ve el destello desde arriba: todos los rayos (entre nubes y a tierra) y sin polaridad. Ubicación aproximada
 * (~8-14 km sobre Argentina, por el tamaño del píxel del sensor).
 */
import { numero } from '../../shared/formato.ts';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { LightningResponse } from '../../shared/rayos.ts';
import type { SourceStatus } from '../../shared/warnings.ts';
import { LightningDisk, LightningStore, windowToAsk } from './rayos-store.ts';
import type { Opciones } from './options.ts';
import { hhmm } from './logic.ts';
import { llevado, par, velocidad } from '../../shared/con-la-nube.ts';
import { movimientoEntre, pedirMovimiento } from './fluir.ts';

const SRC = 'nb-rayos';
const L_BOLT = 'nb-rayos-bolt';
const L_DOT = 'nb-rayos-dot';
const L_RING = 'nb-rayos-ring';
const IMG = 'nb-rayo';
const SRC_D = 'nb-rayos-dens';
const L_DENS = 'nb-rayos-dens';
/** Tamaño del cuadro de la densidad (grados): ~10 km, del orden del píxel del GLM (8-14 km). */
export const DENS_DEG = 0.1;
/** Rayos por cuadro en la ventana: cortes de color (de pocos a muchos). */
export const DENS_CLASSES = [
  { min: 1, color: '#1e3a8a', label: '1-2' },
  { min: 3, color: '#2563eb', label: '3-9' },
  { min: 10, color: '#22c55e', label: '10-29' },
  { min: 30, color: '#facc15', label: '30-99' },
  { min: 100, color: '#f97316', label: '100-299' },
  { min: 300, color: '#dc2626', label: '300+' },
] as const;
const densColor = () => ['step', ['get', 'n'], ...DENS_CLASSES.flatMap((c, i) => (i === 0 ? [c.color] : [c.min, c.color]))] as never;
const MIN = 60_000;
/** El satélite publica cada 20 s; se pide cada 30 s mientras se ven. */
const POLL_MS = 30_000;
/** En memoria siempre queda al menos la última hora (para la animación), aunque no se guarde en disco. */
const MEM_MS = 65 * MIN;
/** Paso de la animación del historial: 1 minuto cada tanto. */
const PLAY_STEP_MS = 260;

export type LightningSymbol = 'rayo' | 'punto';

/** Colores por antigüedad (minutos): blanco lo recién caído, después amarillo, naranja, rojo apagado y gris. */
export const AGE_CLASSES = [
  { max: 2, color: '#ffffff', label: '< 2 min' },
  { max: 5, color: '#fde047', label: '2–5' },
  { max: 15, color: '#fb923c', label: '5–15' },
  { max: 30, color: '#e879a0', label: '15–30' },
  { max: Infinity, color: '#a1a1aa', label: '+30' },
] as const;

/** Clases que tienen sentido para una ventana (con 5 min no hay rayos de +15). */
export const ageClassesFor = (w: number) => AGE_CLASSES.filter((c, i) => i === 0 || (AGE_CLASSES[i - 1].max as number) < w);

const colorExpr = () =>
  ['step', ['get', 'm'], AGE_CLASSES[0].color, 2, AGE_CLASSES[1].color, 5, AGE_CLASSES[2].color, 15, AGE_CLASSES[3].color, 30, AGE_CLASSES[4].color] as never;

export const SIZE_SCALE: Record<Opciones['rayosTam'], number> = { chico: 0.75, normal: 1, grande: 1.45, enorme: 2 };

export interface LightningStats {
  /** Hora de referencia (ms): la del último dato, la del cuadro que se mira o la elegida en el historial. */
  ref: number;
  live: boolean;
  windowMin: number;
  total: number;
  inView: number;
  /** Minutos desde el rayo más nuevo en pantalla hasta la referencia (o null). */
  newestMin: number | null;
  /** Rayos en pantalla por clase de antigüedad (mismo orden que `ageClassesFor`). */
  byAge: number[];
  /** Rayos en pantalla por minuto en los últimos 5 (ritmo). */
  rate: number;
  /** Rayos en pantalla por minuto dentro de la ventana (null = sin datos). */
  perMin: (number | null)[];
  /** Acumulado en pantalla desde lo más viejo guardado. */
  acum: { since: number; n: number; gapMin: number } | null;
  /** Para esa hora no hay rayos leídos (el satélite da la última hora; lo de antes solo si quedó guardado). */
  noData: boolean;
}

export class Lightning {
  private map: MlMap;
  private opts: () => Opciones;
  private onUpdate: () => void;
  readonly store = new LightningStore();
  private disk = new LightningDisk();
  private loaded: Promise<void> = Promise.resolve();
  private active = false;
  private timer: number | undefined;
  private fetching = false;
  status: SourceStatus | null = null;
  /** Rayos por cuadro de densidad (clave x*10000+y en cuadros de 0,1°). */
  private dens = new Map<number, number>();
  /** Nota del servidor (p. ej. recorte por cantidad). */
  note: string | null = null;
  /** Hora del cuadro que se está mirando (null: el último, o sea ahora). */
  private mapaRef: number | null = null;
  /** Hora elegida en el historial (null: no se está mirando el historial). */
  histRef: number | null = null;
  private playTimer: number | undefined;
  private ring = 0;
  private freshCount = 0;
  private statsCache: { key: string; s: LightningStats } | null = null;
  private version = 0;
  /** Horas ya pedidas de la historia del servidor (número de hora → cuándo). */
  private pedidas = new Map<number, number>();
  private bajandoHist: Promise<void> | null = null;
  private chip: HTMLElement;

  constructor(map: MlMap, opts: () => Opciones, onUpdate: () => void) {
    this.map = map;
    this.opts = opts;
    this.onUpdate = onUpdate;
    this.chip = document.createElement('div');
    this.chip.className = 'ray-chip';
    this.chip.hidden = true;
    map.getContainer().append(this.chip);
    this.bindChip();
    const keep = this.keepMs();
    if (keep > 0) this.loaded = this.disk.load(this.store, Date.now() - keep).then(() => void this.disk.clear(Date.now() - keep));
    document.addEventListener('visibilitychange', () => this.loop());
    map.on('moveend', () => this.chip.hidden || this.renderChip());
  }

  /** Cuánto guardar en disco (ms); 0 = nada. */
  private keepMs() {
    return this.opts().rayosGuardar * 3_600_000;
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    const edge = dark ? '#020617' : '#111827';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson(), attribution: 'Rayos: NOAA GOES-19 (GLM)' });
    if (!this.map.getSource(SRC_D)) this.map.addSource(SRC_D, { type: 'geojson', data: this.densGeojson() });
    for (const id of [L_DENS, L_RING, L_BOLT, L_DOT]) if (this.map.getLayer(id)) this.map.removeLayer(id);
    this.map.addLayer(
      {
        id: L_DENS,
        type: 'fill',
        source: SRC_D,
        layout: { visibility: 'none' },
        paint: { 'fill-color': densColor(), 'fill-opacity': 0.6, 'fill-outline-color': 'rgba(0,0,0,0.25)' },
      },
      beforeId,
    );
    if (!this.map.hasImage(IMG)) this.map.addImage(IMG, boltImage(), { pixelRatio: 2, sdf: true });
    this.map.addLayer(
      {
        id: L_RING,
        type: 'circle',
        source: SRC,
        filter: ['<', ['get', 'm'], 1] as never,
        layout: { visibility: 'none' },
        paint: { 'circle-radius': 4, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.6, 'circle-stroke-opacity': 0,
          // Sin fundido entre pasos: con el de fábrica (300 ms) el mapa entero se redibujaba 60 veces por segundo sin parar.
          'circle-radius-transition': { duration: 0 }, 'circle-stroke-opacity-transition': { duration: 0 } },
      },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_BOLT,
        type: 'symbol',
        source: SRC,
        layout: {
          visibility: 'none',
          'icon-image': IMG,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          // Los más nuevos arriba.
          'symbol-sort-key': ['-', 0, ['get', 'm']] as never,
        },
        paint: { 'icon-color': colorExpr(), 'icon-halo-color': edge, 'icon-halo-width': 1.1 },
      },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_DOT,
        type: 'circle',
        source: SRC,
        layout: { visibility: 'none', 'circle-sort-key': ['-', 0, ['get', 'm']] as never },
        paint: { 'circle-color': colorExpr(), 'circle-stroke-color': edge, 'circle-stroke-width': 0.8 },
      },
      beforeId,
    );
    this.configure();
  }

  /** Aplica tamaño, símbolo y visibilidad según las opciones. */
  configure() {
    if (!this.map.getLayer(L_BOLT)) return;
    const o = this.opts();
    const s = SIZE_SCALE[o.rayosTam] ?? 1;
    // Chiquitos por defecto: ~7 px alejado, ~11 px de cerca (× el tamaño elegido).
    this.map.setLayoutProperty(L_BOLT, 'icon-size', ['interpolate', ['linear'], ['zoom'], 3, 0.6 * s, 9, s] as never);
    this.map.setPaintProperty(L_DOT, 'circle-radius', ['interpolate', ['linear'], ['zoom'], 3, 1.4 * s, 9, 2.6 * s] as never);
    const each = this.active && o.rayos && !this.oculto;
    this.map.setLayoutProperty(L_BOLT, 'visibility', each && o.rayosSimbolo === 'rayo' ? 'visible' : 'none');
    this.map.setLayoutProperty(L_DOT, 'visibility', each && o.rayosSimbolo === 'punto' ? 'visible' : 'none');
    this.map.setLayoutProperty(L_DENS, 'visibility', this.active && o.rayosDensidad ? 'visible' : 'none');
    this.pulse();
  }

  private oculto = false;
  /** Mientras se arma una foto o un video los rayos los dibuja captura.ts, cada uno en su minuto. */
  ocultar(si: boolean) {
    this.oculto = si;
    this.configure();
  }

  /** Pide lo que falte de la última hora y espera a que llegue. */
  async completar() {
    for (let i = 0; i < 40 && this.fetching; i++) await new Promise((r) => setTimeout(r, 100));
    if (this.active && this.store.firstGap(this.store.latest - this.needMin() * MIN, this.store.latest - MIN) !== null) await this.fetch();
    // Con la conexión lenta no se espera para siempre: a lo que falte se le pone «sin datos a esta hora».
    await Promise.race([this.historia(), new Promise((r) => setTimeout(r, 25_000))]);
  }

  /** Prende o apaga los rayos (y el pedido cada 30 s). */
  setActive(on: boolean) {
    if (on === this.active) return this.configure();
    this.active = on;
    if (!on) this.stopHistory(false);
    this.configure();
    this.loop();
  }

  /** Hora del cuadro que se mira (null = el último). Con «seguir al mapa», los rayos acompañan la animación. */
  setMapTime(ms: number | null) {
    if (ms === this.mapaRef) return;
    this.mapaRef = ms;
    if (this.opts().rayosTiempo === 'mapa' && this.histRef === null) this.render();
  }

  /** Horas de las imágenes de nubes que se están viendo, en orden (vacío: sin nubes en el mapa). Los rayos se ponen donde va su tormenta. */
  private nubes: number[] = [];
  setNubes(horas: number[]) {
    if (horas.length === this.nubes.length && horas.at(-1) === this.nubes.at(-1) && horas[0] === this.nubes[0]) return;
    this.nubes = horas;
    if (this.active) this.render();
  }
  /** Cómo se movía la nube ahí a esa hora (grados por minuto). null: no se sabe, o todavía no llegó (se vuelve a dibujar solo). */
  vel(lon: number, lat: number, t: number): [number, number] | null {
    const p = par(this.nubes, t), m = p && movimientoEntre(p[0], p[1]);
    if (m === undefined && !this.esperaMov) this.esperaMov = pedirMovimiento(p![0], p![1]).then(() => { this.esperaMov = null; if (this.active) this.render(); });
    return p && m ? velocidad(m, p[1] - p[0], lon, lat) : null;
  }
  private esperaMov: Promise<void> | null = null;
  /** Para un video: espera los movimientos de todo ese rato. */
  async prepararVel(desde: number, hasta: number): Promise<void> {
    const ps = this.nubes.slice(1).flatMap((b, i) => (b >= desde && this.nubes[i] <= hasta ? [[this.nubes[i], b] as const] : []));
    await Promise.all(ps.map(([a, b]) => pedirMovimiento(a, b)));
  }

  /** Pide ya lo que falte (cambió la ventana o la animación). */
  kick() {
    this.loop();
  }

  private loop() {
    clearInterval(this.timer);
    this.timer = undefined;
    if (!this.active || document.hidden) return this.pulse();
    void this.fetch();
    void this.historia();
    this.timer = window.setInterval(() => void this.fetch(), POLL_MS);
  }

  /** Cuánto para atrás tiene que estar completo (min): la ventana, o lo que dura la animación si se la sigue. */
  private needMin() {
    const o = this.opts();
    return Math.min(60, Math.max(o.rayosMin, o.rayosTiempo === 'mapa' ? o.minutes : 0));
  }

  /** Con la barra de tiempo larga hay que tener los rayos de todo ese rato. */
  private memMs() {
    const o = this.opts();
    return Math.max(MEM_MS, o.rayosTiempo === 'mapa' ? (o.minutes + o.rayosMin + 5) * MIN : 0);
  }

  /** Los rayos de hace más de una hora: los guarda el servidor, de a una hora. */
  private historia(): Promise<void> {
    const o = this.opts();
    if (!this.active || o.rayosTiempo !== 'mapa' || o.minutes <= 60) return Promise.resolve();
    return (this.bajandoHist ??= (async () => {
      await this.loaded;
      const H = 60 * MIN, fin = Date.now() - H, faltan: number[] = [];
      for (let h = Math.floor(fin / H); (h + 1) * H > Date.now() - this.memMs(); h--)
        if (Date.now() - (this.pedidas.get(h) ?? 0) > 10 * MIN && this.store.firstGap(Math.max(h * H, Date.now() - this.memMs()), Math.min((h + 1) * H - 1, fin)) !== null) faltan.push(h);
      await Promise.all([0, 1, 2].map(async () => {
        for (let h = faltan.shift(); h !== undefined; h = faltan.shift()) {
          this.pedidas.set(h, Date.now());
          try {
            const r = await fetch(`/api/rayos/hora?h=${h}`);
            if (r.ok) this.store.putHora(h, new Int16Array(await r.arrayBuffer()));
          } catch {
            this.pedidas.delete(h);
          }
        }
      }));
      this.render();
    })().finally(() => (this.bajandoHist = null)));
  }

  private async fetch() {
    if (this.fetching) return;
    this.fetching = true;
    try {
      await this.loaded;
      const latest = this.store.latest || Date.now() - 60_000;
      // Se pide solo lo que falta: al abrir, la última hora; después, los últimos 5 minutos.
      const min = windowToAsk(latest, this.store.firstGap(latest - this.needMin() * MIN, latest - MIN));
      const res = await fetch(`/api/rayos?min=${min}`);
      const d = (await res.json()) as LightningResponse;
      this.status = d.source;
      this.note = d.source.note;
      if (!this.active) return;
      const changed = this.store.ingest(d);
      const keep = this.keepMs();
      this.store.prune(Date.now() - Math.max(keep, this.memMs()));
      if (keep > 0) void this.disk.save(this.store, changed);
      this.render();
    } catch (e) {
      this.status = this.status ? { ...this.status, ok: false, error: (e as Error).message } : null;
      this.onUpdate();
    } finally {
      this.fetching = false;
    }
  }

  /** Cambió cuánto guardar: si es «nada», se borra lo guardado en el disco. */
  retentionChanged() {
    const keep = this.keepMs();
    if (keep === 0) void this.disk.clear();
    else void this.disk.clear(Date.now() - keep);
    this.store.prune(Date.now() - Math.max(keep, this.memMs()));
    if (this.histRef !== null) this.renderChip();
    this.onUpdate();
  }

  /** Hora de referencia y si es «ahora». */
  private refInfo(): { ref: number; live: boolean } {
    const o = this.opts();
    if (this.histRef !== null) return { ref: this.histRef, live: false };
    if (o.rayosTiempo === 'mapa' && this.mapaRef !== null && this.mapaRef < this.store.latest - MIN) return { ref: this.mapaRef, live: false };
    return { ref: this.store.latest, live: true };
  }

  render() {
    this.version++;
    this.statsCache = null;
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(this.geojson());
    (this.map.getSource(SRC_D) as GeoJSONSource | undefined)?.setData(this.densGeojson());
    this.configure();
    if (!this.chip.hidden) this.renderChip();
    this.onUpdate();
  }

  private geojson() {
    const features: { type: 'Feature'; properties: { m: number }; geometry: { type: 'Point'; coordinates: [number, number] } }[] = [];
    const { ref, live } = this.refInfo();
    let fresh = 0;
    if (this.store.latest) {
      // En vivo la edad sigue corriendo hasta ahora; en el historial se cuenta desde la hora elegida.
      const ageFrom = live ? Math.max(ref, Date.now()) : ref, foto = live ? Math.min(ref, this.nubes.at(-1) ?? 0) : ref;
      this.store.each(ref - this.opts().rayosMin * MIN, ref, (lon, lat, t) => {
        const m = Math.round(((ageFrom - t) / MIN) * 10) / 10;
        if (m < 1) fresh++;
        features.push({ type: 'Feature', properties: { m }, geometry: { type: 'Point', coordinates: this.nubes.length ? llevado(this.vel(lon, lat, t), lon, lat, t, foto) : [lon, lat] } });
      });
    }
    this.freshCount = live ? fresh : 0;
    return { type: 'FeatureCollection' as const, features };
  }

  /** Cuadros de 0,1° con cuántos rayos cayeron en la ventana (solo si la densidad está prendida). */
  private densGeojson() {
    this.dens.clear();
    const features: { type: 'Feature'; properties: { n: number }; geometry: { type: 'Polygon'; coordinates: [number, number][][] } }[] = [];
    if (!this.opts().rayosDensidad || !this.store.latest) return { type: 'FeatureCollection' as const, features };
    const { ref } = this.refInfo();
    const k = 1 / DENS_DEG;
    this.store.each(ref - this.opts().rayosMin * MIN, ref, (lon, lat) => {
      const key = Math.floor(lon * k) * 10000 + Math.floor(lat * k);
      this.dens.set(key, (this.dens.get(key) ?? 0) + 1);
    });
    for (const [key, n] of this.dens) {
      // Claves con negativos: se recupera x,y redondeando.
      const x = Math.round(key / 10000);
      const y = key - x * 10000;
      const w = x * DENS_DEG;
      const s = y * DENS_DEG;
      const e = w + DENS_DEG;
      const nn = s + DENS_DEG;
      features.push({ type: 'Feature', properties: { n }, geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, nn], [w, nn], [w, s]]] } });
    }
    return { type: 'FeatureCollection' as const, features };
  }

  /** Rayos en el cuadro de densidad de ese punto (null = densidad apagada). */
  densAt(lon: number, lat: number): number | null {
    if (!this.active || !this.opts().rayosDensidad) return null;
    const k = 1 / DENS_DEG;
    return this.dens.get(Math.floor(lon * k) * 10000 + Math.floor(lat * k)) ?? 0;
  }

  /** Cuadro más cargado en pantalla (para la referencia). */
  densMax(): number {
    let m = 0;
    for (const n of this.dens.values()) if (n > m) m = n;
    return m;
  }

  // ---------- destello de los rayos nuevos ----------

  /** Un anillo que se agranda y se apaga sobre los rayos de menos de 1 minuto. Solo si hay y se ve. */
  private pulse() {
    const on =
      this.active &&
      this.opts().rayos &&
      !this.oculto &&
      this.opts().rayosDestello &&
      this.freshCount > 0 &&
      !document.hidden &&
      !document.documentElement.classList.contains('no-anim') &&
      Boolean(this.map.getLayer(L_RING));
    try {
      if (this.map.getLayer(L_RING)) this.map.setLayoutProperty(L_RING, 'visibility', on ? 'visible' : 'none');
    } catch {
      // El mapa de fondo se está cambiando: al terminar se vuelven a poner las capas.
    }
    if (!on) {
      cancelAnimationFrame(this.ring);
      this.ring = 0;
      return;
    }
    if (this.ring) return;
    const s = SIZE_SCALE[this.opts().rayosTam] ?? 1;
    let last = 0;
    const step = (now: number) => {
      // Mientras se cambia el mapa de fondo la capa no existe: se corta y vuelve con el próximo dato.
      this.ring = requestAnimationFrame(step);
      // ~12 cuadros por segundo alcanzan para el anillo y cuidan la batería (cada paso redibuja el mapa).
      // Con el inicio encima el mapa no se ve: no se redibuja.
      if (now - last < 80 || document.documentElement.classList.contains('en-inicio')) return;
      last = now;
      const k = (now % 1400) / 1400;
      try {
        this.map.setPaintProperty(L_RING, 'circle-radius', (3 + 13 * k) * s);
        this.map.setPaintProperty(L_RING, 'circle-stroke-opacity', 0.85 * (1 - k));
      } catch {
        cancelAnimationFrame(this.ring);
        this.ring = 0;
      }
    };
    this.ring = requestAnimationFrame(step);
  }

  // ---------- cuentas ----------

  stats(): LightningStats | null {
    if (!this.store.latest) return null;
    const b = this.map.getBounds();
    const w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
    const key = `${this.version}|${w.toFixed(3)},${s.toFixed(3)},${e.toFixed(3)},${n.toFixed(3)}|${this.opts().rayosMin}`;
    if (this.statsCache?.key === key) return this.statsCache.s;
    const inside = (lon: number, lat: number) => lat >= s && lat <= n && (w <= e ? lon >= w && lon <= e : lon >= w || lon <= e);
    const { ref, live } = this.refInfo();
    const win = this.opts().rayosMin;
    const classes = ageClassesFor(win);
    const byAge = classes.map(() => 0);
    let total = 0, inView = 0, newest = Infinity, recent = 0;
    const ageFrom = live ? Math.max(ref, Date.now()) : ref;
    this.store.each(ref - win * MIN, ref, (lon, lat, t) => {
      total++;
      if (!inside(lon, lat)) return;
      inView++;
      const m = (ageFrom - t) / MIN;
      newest = Math.min(newest, m);
      if (ref - t <= 5 * MIN) recent++;
      const i = classes.findIndex((c) => m < c.max);
      byAge[i < 0 ? classes.length - 1 : i]++;
    });
    const step = win > 30 ? 2 : 1;
    const perMin = this.store.histogram(ref - win * MIN, ref, step, inside);
    const oldest = this.store.oldest();
    let acum: LightningStats['acum'] = null;
    if (oldest !== null && oldest < ref - win * MIN) {
      let c = 0;
      this.store.each(oldest - 1, ref, (lon, lat) => inside(lon, lat) && c++);
      acum = { since: oldest, n: c, gapMin: this.store.missing(oldest, ref) };
    }
    const st: LightningStats = {
      ref, live, windowMin: win, total, inView,
      newestMin: Number.isFinite(newest) ? Math.max(0, newest) : null,
      byAge, rate: Math.round((recent / 5) * 10) / 10, perMin, acum,
      noData: !live && perMin.every((v) => v === null),
    };
    this.statsCache = { key, s: st };
    return st;
  }

  /** Rayos a menos de `km` de un punto en la ventana: cuántos y hace cuánto el más reciente (min). */
  near(lng: number, lat: number, km = 10): { n: number; newestMin: number | null } {
    const { ref, live } = this.refInfo();
    const ageFrom = live ? Math.max(ref, Date.now()) : ref;
    const c = Math.cos((lat * Math.PI) / 180);
    let n = 0, newest = Infinity;
    this.store.each(ref - this.opts().rayosMin * MIN, ref, (x, y, t) => {
      if (Math.hypot((x - lng) * c, y - lat) * 111.2 > km) return;
      n++;
      newest = Math.min(newest, (ageFrom - t) / MIN);
    });
    return { n, newestMin: n ? newest : null };
  }

  /** Cuántos cayeron adentro de una zona, en la ventana que se ve. */
  contar(dentro: (lon: number, lat: number) => boolean): { n: number; min: number } | null {
    const { ref } = this.refInfo(), min = this.opts().rayosMin;
    if (!this.store.latest) return null;
    let n = 0;
    this.store.each(ref - min * MIN, ref, (x, y) => void (dentro(x, y) && n++));
    return { n, min };
  }

  // ---------- historial en el mapa ----------

  /** Abre la barrita del historial sobre el mapa, en la hora elegida (por defecto, una hora antes). */
  openHistory(at?: number) {
    const oldest = this.store.oldest();
    if (oldest === null || !this.store.latest) return;
    this.histRef = Math.max(oldest + this.opts().rayosMin * MIN, Math.min(this.store.latest, at ?? this.store.latest - 60 * MIN));
    this.chip.hidden = false;
    this.render();
  }

  stopHistory(redraw = true) {
    clearInterval(this.playTimer);
    this.playTimer = undefined;
    this.chip.hidden = true;
    if (this.histRef === null) return;
    this.histRef = null;
    if (redraw) this.render();
  }

  private play() {
    if (this.playTimer) {
      clearInterval(this.playTimer);
      this.playTimer = undefined;
      return this.renderChip();
    }
    const oldest = this.store.oldest() ?? this.store.latest;
    if (this.histRef === null || this.histRef >= this.store.latest - MIN) this.histRef = oldest + this.opts().rayosMin * MIN;
    this.playTimer = window.setInterval(() => {
      const next = (this.histRef ?? 0) + MIN;
      if (next >= this.store.latest) {
        clearInterval(this.playTimer);
        this.playTimer = undefined;
        this.histRef = this.store.latest;
      } else this.histRef = next;
      this.render();
    }, PLAY_STEP_MS);
    this.renderChip();
  }

  private renderChip() {
    const oldest = this.store.oldest();
    if (this.histRef === null || oldest === null) return;
    const lo = Math.ceil((oldest + this.opts().rayosMin * MIN) / MIN);
    const hi = Math.floor(this.store.latest / MIN);
    const v = Math.round(this.histRef / MIN);
    const st = this.stats();
    const gap = this.store.missing(this.histRef - this.opts().rayosMin * MIN, this.histRef) > 0;
    const playIcon = this.playTimer
      ? '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l12-7.5z"/></svg>';
    const seek = this.chip.querySelector<HTMLInputElement>('input');
    const html = `
      <button type="button" class="rbtn" data-rc="play" aria-label="${this.playTimer ? 'Pausar' : 'Animar los rayos guardados'}">${playIcon}</button>
      <div class="rc-main">
        <div class="rc-text">${boltSvg('#fde047', 12)} <strong>${hhmm(this.histRef)}</strong>
          <span class="muted">· ${this.opts().rayosMin} min · ${st ? `${fmt(st.inView)} en pantalla` : ''}${gap ? ' · <span class="warn">tramo sin guardar</span>' : ''}</span></div>
        <input type="range" data-rc="seek" min="${lo}" max="${hi}" step="1" value="${v}" aria-label="Hora de los rayos">
      </div>
      <button type="button" class="rbtn" data-rc="close" aria-label="Volver a los rayos de ahora" title="Volver a ahora">✕</button>`;
    // Mientras se arrastra no se rearma (perdería el dedo): solo el texto.
    if (seek && document.activeElement === seek) {
      const t = this.chip.querySelector('.rc-text');
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      if (t) t.innerHTML = tmp.querySelector('.rc-text')!.innerHTML;
      return;
    }
    this.chip.innerHTML = html;
  }

  private bindChip() {
    this.chip.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-rc]')?.dataset.rc;
      if (a === 'play') this.play();
      if (a === 'close') this.stopHistory();
    });
    this.chip.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.rc !== 'seek') return;
      clearInterval(this.playTimer);
      this.playTimer = undefined;
      this.histRef = Number(el.value) * MIN;
      this.render();
    });
  }
}

export const fmt = (n: number) => numero(n);

/** Rayo en zigzag (SDF: el color lo pone el mapa según la antigüedad). 2× para pantallas densas. */
function boltImage() {
  const W = 16, H = 22;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.moveTo(10, 1);
  g.lineTo(2, 12.5);
  g.lineTo(7.5, 12.5);
  g.lineTo(5, 21);
  g.lineTo(14, 8.5);
  g.lineTo(8.5, 8.5);
  g.closePath();
  g.fillStyle = '#000';
  g.fill();
  return g.getImageData(0, 0, W, H);
}

/** Ícono del rayo para la leyenda y el menú (SVG, mismo dibujo). */
export function boltSvg(color: string, size = 11) {
  return `<svg width="${Math.round((size * 16) / 22)}" height="${size}" viewBox="0 0 16 22" aria-hidden="true"><path d="M10 1L2 12.5h5.5L5 21l9-12.5H8.5z" fill="${color}" stroke="#111827" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
}
