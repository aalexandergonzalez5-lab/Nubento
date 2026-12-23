/**
 * Pronóstico de tormentas de GFS, ECMWF e ICON: en segundo plano se baja la corrida más nueva de cada modelo, paso
 * por paso, y se resume por día (hora de Argentina) en la grilla común: CAPE, SHIP, cortante y ráfaga máximos,
 * isoterma de 0 °C más baja y lluvia del día. Mientras baja una corrida nueva se sigue mostrando la anterior.
 */
import type { SuperficieModelo } from '../../../shared/inicio.ts';
import type { ModelDay, ModelId, ModelPoint, ModelsPointResponse } from '../../../shared/modelos.ts';
import { cellOf, N } from './region.ts';
import { CLAVES_AMBIENTE, CLAVES_CERO, CLAVES_VIENTO, type ClaveViento, type ModelSource, type StepFields } from './fuentes.ts';
import type { VientoAhora } from '../../../shared/peligros.ts';
import { bulboHumedo } from '../../../shared/tipo-precip.ts';
import { STORM_MM, SUP_CAPE, WET_CAPE, WET_MM, WINDEX_CAPE } from '../../../shared/modelos.ts';
import { availableParallelism } from 'node:os';
import { motivo } from '../../github-file.ts';
import type { SavedRun } from './guardado.ts';

const AR_OFFSET_MS = -3 * 3600_000;
const CHECK_MS = 10 * 60_000;
/** Pasos que se bajan a la vez (se suman en orden). */
const ADELANTE = 3;
/** Después de arrancar se espera un poco: primero, atender a quien entró. */
const START_DELAY_MS = 10_000;

/** Lo que se guarda de cada paso para el «ahora»: temperatura, humedad, presión al mar, viento, nubes, ráfaga y lluvia de las `dt` horas anteriores. */
export const CLAVES_HORA = ['te', 'hu', 'pr', 'u', 'v', 'nu', 'ra', 'mm'] as const;
export interface Hora {
  t: number;
  dt: number;
  c: Record<(typeof CLAVES_HORA)[number], Float32Array>;
}
/** Hasta cuántas horas de la corrida: llega de sobra a la corrida siguiente, aunque se atrase. */
const HORAS_MAX = 36;

export interface DayGrid {
  date: string;
  steps: number;
  cape: Float32Array;
  /** SHIP más alto de los pasos con tormenta (0: no hubo). Antes era el del día entero y juntaba la energía de una hora con la lluvia de otra. */
  ship: Float32Array | null;
  /** CAPE más alto de los pasos con tormenta (0: no hubo). null: guardado por una versión anterior. */
  capeStorm?: Float32Array | null;
  /** Índice de supercelda más alto de los pasos con tormenta (0: no hubo); null en ICON. */
  rota?: Float32Array | null;
  /** Lo mismo en todo el día, haya o no tormenta en el modelo: para las que el satélite ya está viendo. */
  shipDia?: Float32Array | null;
  rotaDia?: Float32Array | null;
  shear: Float32Array;
  gust: Float32Array;
  fzl: Float32Array;
  lr75: Float32Array | null;
  shear01: Float32Array | null;
  pwat: Float32Array | null;
  /**
   * Cortante 0–6 km más fuerte de los pasos con tormenta y CAPE de 1000 J/kg o más (lluvia en esas 3–6 h; CAPE al
   * principio o al final): así no se junta el viento de un momento con la energía de otro. NaN si no hubo.
   */
  shearStorm: Float32Array;
  /** WINDEX (nudos) más alto de los pasos con tormenta (lluvia y CAPE de 100 J/kg o más); null en ICON. NaN si no hubo. */
  windex: Float32Array | null;
  /** Temperatura a 2 m más alta y más baja de los pasos del día (°C). */
  tmax: Float32Array;
  tmin: Float32Array;
  /** Hora argentina (0–23) del paso con más CAPE de cada punto. */
  peak: Uint8Array;
  /** Lluvia acumulada desde la corrida al comienzo y al final del día. */
  accStart: Float32Array;
  accEnd: Float32Array;
  /**
   * Por parte del día (madrugada 0–6, mañana 6–12, tarde 12–18, noche 18–24): lluvia (mm) y temperatura media (°C).
   * null si los pasos no cubren esas 6 h justas (los de 6 h caen a caballo de dos partes).
   */
  mm0?: Float32Array | null; mm1?: Float32Array | null; mm2?: Float32Array | null; mm3?: Float32Array | null;
  te0?: Float32Array | null; te1?: Float32Array | null; te2?: Float32Array | null; te3?: Float32Array | null;
  /** CAPE más alto de esa parte (J/kg). */
  ca0?: Float32Array | null; ca1?: Float32Array | null; ca2?: Float32Array | null; ca3?: Float32Array | null;
  /** Superficie paso a paso, solo las primeras horas de la corrida (ver `ModelSource.sup`). */
  horas?: Hora[];
  /** Viento paso a paso de las primeras horas (ver `CLAVES_VIENTO`). */
  vientos?: { t: number; c: Record<ClaveViento, Float32Array> }[];
  /** Índice de supercelda más alto de los pasos con tormenta de esa parte; null en ICON. */
  ro0?: Float32Array | null; ro1?: Float32Array | null; ro2?: Float32Array | null; ro3?: Float32Array | null;
  /** Mientras se arma: horas cubiertas de cada parte. */
  cubre?: number[];
}
const PARTES = [0, 1, 2, 3] as const;

/**
 * Índice de supercelda de un tramo: el promedio entre que empieza y que termina. Con el más alto de los dos se marcaría bastante
 * más de lo que se comparó hora por hora (docs/superceldas.md).
 */
const enTramo = (f: StepFields, prev: Partial<StepFields> | null, i: number) => {
  const b = f.rota?.[i] || 0, a = prev?.rota?.[i];
  return a === undefined || Number.isNaN(a) ? b : (a + b) / 2;
};

/** Lo de esa hora que puede faltar en lo guardado antes. */
const DE_LA_HORA = [...CLAVES_AMBIENTE, ...CLAVES_CERO];

/** Suma un paso a la parte del día donde cae entero. */
function addParte(d: DayGrid, t: number, dtH: number, f: StepFields, prevAcc: Float32Array, prev: Partial<StepFields> | null) {
  const prevCape = prev?.cape ?? null;
  const fin = new Date(t - 60_000 + AR_OFFSET_MS).getUTCHours() + 1, ini = fin - dtH;
  const k = Math.floor((fin - 1) / 6) as 0 | 1 | 2 | 3;
  if (!(dtH > 0) || ini < k * 6) return;
  d.cubre ??= [0, 0, 0, 0];
  const mm = (d[`mm${k}`] ??= new Float32Array(N)), te = (d[`te${k}`] ??= new Float32Array(N)), ca = (d[`ca${k}`] ??= new Float32Array(N)), ro = f.rota ? (d[`ro${k}`] ??= new Float32Array(N)) : null;
  const h = d.cubre[k];
  for (let i = 0; i < N; i++) {
    mm[i] += Math.max(0, f.precip[i] - prevAcc[i]);
    te[i] = (te[i] * h + f.t2[i] * dtH) / (h + dtH);
    const cape = Math.max(f.cape[i] || 0, prevCape?.[i] || 0);
    ca[i] = Math.max(ca[i], cape);
    if (ro && cape >= WET_CAPE && f.precip[i] - prevAcc[i] >= STORM_MM) ro[i] = Math.max(ro[i], enTramo(f, prev, i));
  }
  d.cubre[k] += dtH;
}
/** Deja solo las partes completas. */
function cerrarPartes(days: DayGrid[]) {
  for (const d of days) {
    for (const k of PARTES) if (d.cubre?.[k] !== 6) d[`mm${k}`] = d[`te${k}`] = d[`ca${k}`] = d[`ro${k}`] = null;
    delete d.cubre;
  }
}

interface RunData {
  run: Date;
  days: DayGrid[];
}

/** Fecha local del intervalo que termina en `t` (lo de 00:00 cuenta para el día anterior). */
const localDate = (t: number) => new Date(t - 60_000 + AR_OFFSET_MS).toISOString().slice(0, 10);

const nanMax = (a: Float32Array, b: Float32Array) => {
  for (let i = 0; i < N; i++) if (!(a[i] >= b[i])) a[i] = Number.isNaN(b[i]) ? a[i] : b[i];
};
const nanMin = (a: Float32Array, b: Float32Array) => {
  for (let i = 0; i < N; i++) if (!(a[i] <= b[i])) a[i] = Number.isNaN(b[i]) ? a[i] : b[i];
};

/** Suma un paso al resumen por día. */
export function addStep(days: DayGrid[], t: number, f: StepFields, prevAcc: Float32Array, prev: Partial<StepFields> | null = null, dtH = 0) {
  const prevCape = prev?.cape ?? null;
  const date = localDate(t);
  const hour = new Date(t + AR_OFFSET_MS).getUTCHours();
  let d = days.find((x) => x.date === date);
  if (!d) {
    d = {
      date,
      steps: 0,
      cape: f.cape.slice(),
      ship: f.ship ? new Float32Array(N) : null,
      capeStorm: new Float32Array(N),
      rota: f.rota ? new Float32Array(N) : null,
      shipDia: f.ship ? f.ship.slice() : null,
      rotaDia: f.rota ? f.rota.slice() : null,
      shear: f.shear.slice(),
      gust: f.gust.slice(),
      fzl: f.fzl.slice(),
      lr75: f.lr75 ? f.lr75.slice() : null,
      shear01: f.shear01 ? f.shear01.slice() : null,
      pwat: f.pwat ? f.pwat.slice() : null,
      shearStorm: new Float32Array(N).fill(NaN),
      windex: f.windex ? new Float32Array(N).fill(NaN) : null,
      tmax: f.t2.slice(),
      tmin: f.t2.slice(),
      peak: new Uint8Array(N).fill(hour),
      accStart: prevAcc.slice(),
      accEnd: f.precip.slice(),
    };
    days.push(d);
  } else {
    for (let i = 0; i < N; i++) if (f.cape[i] > d.cape[i]) d.peak[i] = hour;
    nanMax(d.cape, f.cape);
    if (d.lr75 && f.lr75) nanMax(d.lr75, f.lr75);
    if (d.shear01 && f.shear01) nanMax(d.shear01, f.shear01);
    if (d.pwat && f.pwat) nanMax(d.pwat, f.pwat);
    nanMax(d.shear, f.shear);
    nanMax(d.gust, f.gust);
    nanMin(d.fzl, f.fzl);
    nanMax(d.tmax, f.t2);
    nanMin(d.tmin, f.t2);
    d.accEnd = f.precip.slice();
  }
  if (d.shipDia && f.ship) nanMax(d.shipDia, f.ship);
  if (d.rotaDia && f.rota) nanMax(d.rotaDia, f.rota);
  for (let i = 0; i < N; i++) {
    const cape = Math.max(f.cape[i], prevCape ? prevCape[i] : -Infinity);
    if (!(cape >= WET_CAPE) || !(f.precip[i] - prevAcc[i] >= STORM_MM)) continue;
    if (d.capeStorm) d.capeStorm[i] = Math.max(d.capeStorm[i], cape);
    // Al empezar o al terminar el paso: después de la tormenta el aire ya quedó sin energía.
    if (d.ship) d.ship[i] = Math.max(d.ship[i], f.ship?.[i] || 0, prev?.ship?.[i] || 0);
    if (d.rota) d.rota[i] = Math.max(d.rota[i], enTramo(f, prev, i));
    if (cape >= SUP_CAPE && Number.isFinite(f.shear[i]) && !(d.shearStorm[i] >= f.shear[i])) d.shearStorm[i] = f.shear[i];
    if (cape >= WINDEX_CAPE && d.windex && f.windex && !(d.windex[i] >= f.windex[i])) d.windex[i] = f.windex[i];
  }
  addParte(d, t, dtH, f, prevAcc, prev);
  d.steps++;
}

/**
 * Un día con pasos lejanos no tiene los índices de tormenta de todo el día: quedan «sin dato», no con el valor de la
 * mañana. Y el último día, si la corrida lo corta antes de las 21, no se muestra: faltaría la tarde.
 */
export function cerrar(days: DayGrid[], run: number, src: Pick<ModelSource, 'lejos'>) {
  const pasos = src.lejos!.steps.map((h) => run + h * 3600_000);
  const lejanos = new Set(pasos.map(localDate));
  for (const d of days)
    if (lejanos.has(d.date)) for (const a of [d.ship, d.rota, d.shipDia, d.rotaDia, d.shear, d.shear01, d.lr75, d.pwat, d.fzl, d.shearStorm, d.windex]) a?.fill(NaN);
  const h = new Date(pasos.at(-1)! + AR_OFFSET_MS).getUTCHours();
  if (h > 0 && h < 21) days.pop();
}

/** Baja todos los pasos de una corrida y los resume por día. */
export async function computeRun(src: ModelSource, run: Date, pauseMs = 50): Promise<DayGrid[]> {
  const days: DayGrid[] = [];
  let prevAcc: Float32Array = new Float32Array(N);
  let prev: StepFields | null = null;
  let prevH = 0;
  const pasos = [...src.steps.map((h) => ({ h, de: src.step })), ...(src.lejos?.steps ?? []).map((h) => ({ h, de: src.lejos!.step }))];
  const cola: Promise<StepFields>[] = [];
  for (let n = 0; n < pasos.length; n++) {
    while (cola.length < ADELANTE && n + cola.length < pasos.length) {
      const { h, de } = pasos[n + cola.length], p = de(run, h);
      // Si falla uno de los que se adelantaron, el error sale cuando le toca el turno.
      p.catch(() => {});
      cola.push(p);
    }
    const { h } = pasos[n], f = await cola.shift()!;
    const t = run.getTime() + h * 3600_000, ant = prevAcc;
    addStep(days, t, f, prevAcc, prev, h - prevH);
    if (f.sup && h <= HORAS_MAX) {
      const d = days.find((x) => x.date === localDate(t))!;
      (d.horas ??= []).push({ t, dt: h - prevH, c: { te: f.t2, ...f.sup, ra: f.gust, mm: f.precip.map((x, i) => Math.max(0, x - ant[i])) } });
    }
    if (f.viento && h <= HORAS_MAX) (days.find((x) => x.date === localDate(t))!.vientos ??= []).push({ t, c: f.viento });
    prevH = h;
    prevAcc = f.precip;
    prev = f;
    // Dejar respirar al resto del servidor entre paso y paso.
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
  cerrarPartes(days);
  if (src.lejos) cerrar(days, run.getTime(), src);
  return days;
}

/** Quién hace la cuenta pesada (en el servidor: un proceso aparte con prioridad baja, ver proc.ts). */
export type RunComputer = (src: ModelSource, run: Date) => Promise<DayGrid[]>;

/** Dónde se guarda la última corrida de cada modelo (para no recalcular al despertar). */
export type RunStorage = (id: ModelId) => { load(): Promise<SavedRun | null>; save(r: SavedRun, mensaje: string): Promise<void> };

/**
 * El día de un modelo en una casilla de 0,25° (~25 km). El valor en el punto: antes era el máximo de ±1 casilla y un pico
 * a 30 km inflaba el SHIP de todo el día.
 */
function diaEn(x: DayGrid, c: number): ModelDay {
  const at = (a: Float32Array | null) => (a && Number.isFinite(a[c]) ? a[c] : null);
  const r1 = (v: number | null, k = 1) => (v === null ? null : Math.round(v * k) / k);
  return {
    date: x.date,
    steps: x.steps,
    cape: r1(at(x.cape)),
    ship: r1(at(x.ship), 100),
    capeStorm: r1(at(x.capeStorm ?? null)),
    rota: r1(at(x.rota ?? null), 100),
    shipDia: r1(at(x.shipDia ?? null), 100),
    rotaDia: r1(at(x.rotaDia ?? null), 100),
    shear: r1(at(x.shear), 10),
    shear01: r1(at(x.shear01), 10),
    lr75: r1(at(x.lr75), 10),
    gust: r1(at(x.gust), 10),
    precip: r1(Math.max(0, x.accEnd[c] - x.accStart[c]), 10),
    pwat: r1(at(x.pwat)),
    fzl: Number.isFinite(x.fzl[c]) ? Math.round(x.fzl[c] / 10) * 10 : null,
    shearStorm: r1(at(x.shearStorm), 10),
    windex: r1(at(x.windex)),
    tmax: r1(at(x.tmax)),
    tmin: r1(at(x.tmin)),
    partes: PARTES.some((k) => x[`mm${k}`]) ? PARTES.map((k) => ({ mm: r1(at(x[`mm${k}`] ?? null), 10), t: r1(at(x[`te${k}`] ?? null)), cape: r1(at(x[`ca${k}`] ?? null)), rota: r1(at(x[`ro${k}`] ?? null), 100) })) : null,
    peakHour: (at(x.cape) ?? 0) > 0 ? x.peak[c] : null,
  };
}

export class ModelStore {
  private data = new Map<ModelId, RunData>();
  private errors = new Map<ModelId, string>();
  private lastCheck = new Map<ModelId, number>();
  private busy = new Set<ModelId>();
  private hechas = 0;
  private sources: ModelSource[];
  private log: (m: string) => void;
  private compute: RunComputer;
  private storage: RunStorage | null;
  /** Se terminó de leer lo guardado (antes de eso no se calcula nada). */
  private loaded: Promise<void> = Promise.resolve();

  constructor(sources: ModelSource[], log: (m: string) => void = () => {}, compute: RunComputer = (s, r) => computeRun(s, r), storage: RunStorage | null = null) {
    this.sources = sources;
    this.log = log;
    this.compute = compute;
    this.storage = storage;
  }

  /** Lee las corridas guardadas (si hay): la página tiene pronóstico enseguida aunque el servidor recién despierte. */
  async loadSaved() {
    if (!this.storage) return;
    await Promise.all(
      this.sources.map(async (s) => {
        try {
          const r = await this.storage!(s.id).load();
          if (r && !this.data.has(s.id)) {
            this.data.set(s.id, r);
            this.log(`modelos: ${s.name} ${r.run.toISOString()} leído de lo guardado`);
          }
        } catch (e) {
          this.log(`modelos: no se pudo leer lo guardado de ${s.name} (${motivo(e)})`);
        }
      }),
    );
  }

  /** Arranca el chequeo periódico: los tres a la vez si hay procesadores de sobra (cada uno es un proceso aparte). */
  start(delayMs = START_DELAY_MS) {
    // Lo guardado se lee enseguida (es liviano); la cuenta pesada espera.
    this.loaded = this.loadSaved();
    const tick = async () => {
      await this.loaded;
      if (availableParallelism() > this.sources.length) await Promise.all(this.sources.map((s) => this.refresh(s).catch(() => {})));
      else for (const s of this.sources) await this.refresh(s).catch(() => {});
    };
    const t = setTimeout(() => {
      void tick();
      setInterval(() => void tick(), CHECK_MS).unref?.();
    }, delayMs);
    t.unref?.();
  }

  /** Si hay una corrida más nueva, la baja entera y reemplaza la anterior. */
  async refresh(src: ModelSource, now = Date.now()) {
    if (this.busy.has(src.id)) return;
    const have = this.data.get(src.id);
    // Guardada por una versión anterior, sin todos los días o sin el dato por horas: se completa sin dejar de mostrarla.
    const corta = !!have && !!src.lejos && (have.days.length < Math.floor(src.lejos.steps.at(-1)! / 24) || (src.steps.includes(3) && !have.days.some((d) => d.ca2 && d.shipDia && d.vientos?.[0]?.c.sh)) || (!!have.days[0]?.shipDia && !have.days[0].rotaDia) || (src.sup && !have.days.some((d) => d.horas)));
    if (have && !corta && now - have.run.getTime() < src.everyH * 3600_000) return;
    if (now - (this.lastCheck.get(src.id) ?? 0) < CHECK_MS - 1000) return;
    this.lastCheck.set(src.id, now);
    this.busy.add(src.id);
    try {
      const run = await src.latestRun(now);
      if (!run || (have && (corta ? run.getTime() < have.run.getTime() : run.getTime() <= have.run.getTime()))) return;
      const t0 = Date.now();
      const days = await this.compute(src, run);
      this.data.set(src.id, { run, days });
      this.hechas++;
      this.errors.delete(src.id);
      if (this.storage)
        void this.storage(src.id)
          .save({ run, days }, `modelos: ${src.name} ${run.toISOString()}`)
          .catch((e) => this.log(`modelos: no se pudo guardar ${src.name} (${motivo(e)})`));
      this.log(`modelos: ${src.name} ${run.toISOString()} listo en ${Math.round((Date.now() - t0) / 1000)} s`);
    } catch (e) {
      this.errors.set(src.id, (e as Error).message);
      this.log(`modelos: ${src.name} falló (${motivo(e)})`);
    } finally {
      this.busy.delete(src.id);
    }
  }

  /** Qué corridas hay y si se rehízo alguna (la misma corrida puede volver con más datos). */
  version(now = Date.now()): string {
    return `${localDate(now + 60_000)}|${this.sources.map((s) => this.data.get(s.id)?.run.toISOString() ?? '').join('|')}|${this.hechas}`;
  }

  /** Las fechas con pronóstico de acá en más (hasta 3) y, de una de ellas, el día de cada modelo casilla por casilla. */
  fechas(now = Date.now()): string[] {
    const hoy = localDate(now + 60_000);
    return [...new Set([...this.data.values()].flatMap((d) => d.days.map((x) => x.date)))].filter((f) => f >= hoy).sort().slice(0, 3);
  }
  dia(fecha: string): { modelos: { nombre: string; run: string }[]; en: (c: number) => ModelDay[]; llueve: (c: number) => boolean } {
    const xs = this.sources.flatMap((s) => { const r = this.data.get(s.id), d = r?.days.find((x) => x.date === fecha); return r && d ? [{ s, r, d }] : []; });
    return {
      modelos: xs.map(({ s, r }) => ({ nombre: s.name, run: r.run.toISOString() })),
      en: (c) => xs.map(({ d }) => diaEn(d, c)),
      // Para saltear rápido las casillas donde no pasa nada: sin lluvia ni viento fuerte en ningún modelo.
      llueve: (c) => xs.some(({ d }) => d.accEnd[c] - d.accStart[c] >= WET_MM / 2 || d.gust[c] >= 20),
    };
  }

  /** Lo que mediría una estación ahora en ese lugar, según el modelo que da la superficie: entre los dos pasos que rodean la hora. */
  superficie(lon: number, lat: number, now = Date.now()): SuperficieModelo | null {
    const c = cellOf(lon, lat);
    if (c < 0) return null;
    for (const s of this.sources) {
      const d = s.sup ? this.data.get(s.id) : null, hs = d?.days.flatMap((x) => x.horas ?? []) ?? [];
      const k = hs.findIndex((h) => h.t >= now), b = hs[k], a = hs[k - 1];
      if (!d || !a) continue;
      const f = (now - a.t) / (b.t - a.t), en = (q: keyof Hora['c']) => a.c[q][c] + f * (b.c[q][c] - a.c[q][c]);
      const u = en('u'), v = en('v'), v10 = Math.hypot(u, v) * 3.6;
      const r = { temp: en('te'), hum: Math.min(100, en('hu')), presion: en('pr'), viento: v10, rafaga: Math.max(v10, b.c.ra[c] * 3.6), nubes: Math.min(100, Math.max(0, en('nu'))), mm: b.c.mm[c] };
      if (!Object.values(r).every(Number.isFinite)) continue;
      const r1 = (x: number) => Math.round(x * 10) / 10;
      return { nombre: s.name, run: d.run.toISOString(), temp: r1(r.temp), hum: Math.round(r.hum), presion: r1(r.presion), viento: Math.round(v10), dir: (Math.round((Math.atan2(-u, -v) * 180) / Math.PI) + 360) % 360, rafaga: Math.round(r.rafaga), nubes: Math.round(r.nubes), mm: r1(r.mm), horas: b.dt };
    }
    return null;
  }

  /** Bulbo húmedo (°C) a 2 m a esa hora en toda la grilla: para saber si nieva o llueve. null: ningún modelo cubre esa hora. */
  bulbo(t: number): Float32Array | null {
    for (const s of this.sources) {
      const hs = (s.sup ? this.data.get(s.id)?.days.flatMap((x) => x.horas ?? []) : null) ?? [], k = hs.findIndex((h) => h.t >= t), b = hs[k], a = hs[k - 1] ?? b;
      if (!b || (a === b && b.t > t)) continue;
      const f = a === b ? 0 : (t - a.t) / (b.t - a.t);
      return Float32Array.from({ length: N }, (_, i) => bulboHumedo(a.c.te[i] + f * (b.c.te[i] - a.c.te[i]), a.c.hu[i] + f * (b.c.hu[i] - a.c.hu[i])));
    }
    return null;
  }

  /** El viento de esa hora en ese lugar: entre los dos pasos que la rodean, promediando los modelos que lo dan. null: no hay. */
  viento(lon: number, lat: number, now = Date.now()): VientoAhora | null {
    const c = cellOf(lon, lat), xs: VientoAhora[] = [];
    if (c < 0) return null;
    for (const d of this.data.values()) {
      const vs = d.days.flatMap((x) => x.vientos ?? []), k = vs.findIndex((h) => h.t >= now), b = vs[k], a = vs[k - 1] ?? b;
      if (!b || b.t - now > 3.5 * 3600_000) continue;
      const f = b === a ? 0 : (now - a.t) / (b.t - a.t);
      const x = Object.fromEntries(CLAVES_VIENTO.map((q) => [q, a.c[q][c] + f * (b.c[q][c] - a.c[q][c])])) as unknown as VientoAhora;
      if (!Object.values(x).every(Number.isFinite)) continue;
      for (const q of DE_LA_HORA) {
        const e = a.c[q] && b.c[q] ? a.c[q][c] + f * (b.c[q][c] - a.c[q][c]) : NaN;
        if (Number.isFinite(e)) x[q] = e;
      }
      xs.push(x);
    }
    const junta = DE_LA_HORA.flatMap((q) => { const v = xs.flatMap((x) => x[q] ?? []); return v.length ? [[q, v.reduce((s, y) => s + y, 0) / v.length] as const] : []; });
    // Lo que da el modelo que menos ve: para decir «media» tienen que coincidir.
    const menor = (['sh', 'ro'] as const).flatMap((q) => { const v = xs.flatMap((x) => x[q] ?? []); return v.length ? [[`${q}Min`, Math.min(...v)] as const] : []; });
    return xs.length ? (Object.fromEntries([...CLAVES_VIENTO.map((q) => [q, xs.reduce((s, x) => s + x[q], 0) / xs.length]), ...junta, ...menor]) as unknown as VientoAhora) : null;
  }

  /** `max`: cuántos días. Los primeros 3 tienen todo; de ahí en adelante, solo lo básico. */
  point(lon: number, lat: number, now = Date.now(), max = 3): ModelsPointResponse {
    const c = cellOf(lon, lat);
    const today = localDate(now + 60_000);
    const models: ModelPoint[] = this.sources.map((s) => {
      const d = this.data.get(s.id);
      const base = { id: s.id, name: s.name, capeKind: s.capeKind, run: d?.run.toISOString() ?? null };
      if (c < 0) return { ...base, days: [], error: 'Fuera de la zona de los modelos' };
      if (!d) return { ...base, days: [], error: this.errors.get(s.id) ?? (this.busy.has(s.id) ? 'Bajando la corrida…' : 'Todavía sin datos') };
      const days = d.days.filter((x) => x.date >= today).slice(0, max).map((x) => diaEn(x, c));
      return { ...base, days, error: null };
    });
    return { lon, lat, generatedAt: new Date(now).toISOString(), models };
  }
}
