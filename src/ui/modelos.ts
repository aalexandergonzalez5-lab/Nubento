/**
 * Tarjeta «Potencial de tormentas» del punto (tu ubicación o el lugar tocado): para cada día, un medidor por peligro
 * (granizo, ráfagas del modelo y de tormenta, superceldas, lluvia, inestabilidad) con la marca de cada modelo (ECMWF, GFS, ICON)
 * sobre zonas pintadas con los umbrales publicados por el SPC/NWS (citados en shared/modelos.ts). No es una
 * probabilidad: se cuenta cuántos de los 3 modelos muestran cada cosa.
 */
import {
  GUST_SEVERE_MS, GUST_SIG_MS, KT_MS, LEVEL_TEXT, nivelTexto, LR_DRY, LR_STABLE, SHIP_FAVORABLE, SHIP_VERY_HIGH, SUP_CAPE, SUP_SHEAR_MS,
  CHANCE_TEXT, chanceOf, consensus, consensusDay, dayTemps, dayLevel, dayProbs, daySignals, type DayLevel, type Prob, type ModelDay, type ModelPoint, type ModelsPointResponse,
} from '../../shared/modelos.ts';
import { infoBtn, infoText } from './info.ts';
import { esc } from './panel.ts';

const TTL_MS = 10 * 60_000;
const RETRY_MS = 20_000;
/** Lo último que se vio de cada lugar, para mostrarlo al instante mientras llega lo nuevo. */
const LS = 'nb.modelos';
type Guardado = { at: number; data: ModelsPointResponse | null; error: string | null };
const KT = 1.943844;

const dec = (x: number, d: number) => x.toFixed(d).replace('.', ',');
const key = (lon: number, lat: number) => `${lon.toFixed(2)},${lat.toFixed(2)}`;

/** Saca los días que ya pasaron: lo guardado ayer sirve hoy, pero sin mostrar «hoy» lo de ayer. null: no queda nada. */
export function vigente(d: ModelsPointResponse, now = Date.now()): ModelsPointResponse | null {
  const hoy = new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
  const models = d.models.map((m) => ({ ...m, days: m.days.filter((x) => x.date >= hoy) }));
  return models.some((m) => m.days.length) ? { ...d, models } : null;
}
function leerGuardado(): Map<string, Guardado> {
  const out = new Map<string, Guardado>();
  try {
    for (const [k, d] of JSON.parse(localStorage.getItem(LS) ?? '[]') as [string, ModelsPointResponse][]) {
      const v = vigente(d);
      // at 0: se muestra ya y se pide lo nuevo igual.
      if (v) out.set(k, { at: 0, data: v, error: null });
    }
  } catch { /* sin nada guardado */ }
  return out;
}

export class ModelsCard {
  private cache = leerGuardado();
  private loading = new Set<string>();
  /** Día elegido (0 hoy, 1 mañana, 2 pasado). */
  day = 0;
  private onUpdate: () => void;

  constructor(onUpdate: () => void) {
    this.onUpdate = onUpdate;
  }

  /** Cambia el día si se tocó una de sus pestañas; devuelve true si el toque era suyo. */
  /** Si se ve el detalle técnico (barras por modelo) debajo del resumen. */
  expert = false;

  click(t: HTMLElement): boolean {
    if (t.closest('[data-md-more]')) {
      this.expert = !this.expert;
      this.onUpdate();
      return true;
    }
    const b = t.closest<HTMLElement>('[data-md-day]');
    if (!b) return false;
    this.day = Number(b.dataset.mdDay) || 0;
    this.onUpdate();
    return true;
  }

  private guardar(k: string, d: ModelsPointResponse) {
    try {
      const xs = (JSON.parse(localStorage.getItem(LS) ?? '[]') as [string, unknown][]).filter(([q]) => q !== k);
      localStorage.setItem(LS, JSON.stringify([[k, d], ...xs].slice(0, 5)));
    } catch { /* sin lugar: no pasa nada */ }
  }

  private load(lon: number, lat: number) {
    const k = key(lon, lat);
    if (this.loading.has(k)) return;
    this.loading.add(k);
    fetch(`/api/modelos/punto?lon=${lon.toFixed(2)}&lat=${lat.toFixed(2)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? 'Este servidor no tiene los modelos' : `HTTP ${r.status}`);
        const data = (await r.json()) as ModelsPointResponse;
        // Si el servidor todavía está calculando, se vuelve a preguntar en un minuto en vez de en 10.
        const empty = !data.models.some((m) => m.days.length);
        this.cache.set(k, { at: empty ? Date.now() - TTL_MS + RETRY_MS : Date.now(), data, error: null });
        if (!empty) this.guardar(k, data);
        if (empty) setTimeout(() => this.onUpdate(), RETRY_MS + 500);
      })
      .catch((e) => {
        // Se cortó la conexión: queda lo que ya se veía y se prueba de nuevo enseguida.
        const antes = this.cache.get(k)?.data ?? null;
        this.cache.set(k, { at: Date.now() - TTL_MS + RETRY_MS, data: antes && vigente(antes), error: (e as Error).message });
        setTimeout(() => this.onUpdate(), RETRY_MS + 500);
      })
      .finally(() => {
        this.loading.delete(k);
        this.onUpdate();
      });
  }

  /** Lo que dan los modelos en un punto (lo pide si hace falta y avisa con onUpdate). */
  punto(lon: number, lat: number): { data: ModelsPointResponse | null; error: string | null } | null {
    const k = key(lon, lat);
    const c = this.cache.get(k);
    if (!c || Date.now() - c.at > TTL_MS) this.load(lon, lat);
    return c ?? null;
  }

  /** Resumen simple para la pestaña Inicio (y debajo, si se pide, el detalle técnico). */
  homeHtml(lon: number, lat: number): string {
    const k = key(lon, lat);
    const c = this.cache.get(k);
    if (!c || Date.now() - c.at > TTL_MS) this.load(lon, lat);
    const box = (body: string) => `<div class="rcard mh"><div class="rc-st"><span>Próximos días</span></div>${body}</div>`;
    if (!c) return box('<p class="muted small">Cargando el pronóstico…</p>');
    if (!c.data) return box(`<p class="muted small">No se pudo cargar: ${esc(c.error ?? '')}</p>`);
    const simple = home(c.data, this.day, this.expert);
    return simple + (this.expert ? render(c.data, this.day) : '');
  }
}

const TITLE = 'Potencial de tormentas';
const shell = (body: string) => `<div class="rcard md"><div class="rc-st"><span>${TITLE}</span></div>${body}</div>`;

const dayWord = (i: number, date: string) => {
  const d = new Date(`${date}T12:00:00-03:00`);
  const wd = d.toLocaleDateString('es-AR', { weekday: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).replace('.', '');
  return i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : wd.charAt(0).toUpperCase() + wd.slice(1);
};

const runWord = (m: ModelPoint) => {
  if (!m.run) return '';
  const r = new Date(m.run);
  return `${String(r.getUTCHours()).padStart(2, '0')} UTC del ${r.getUTCDate()}/${r.getUTCMonth() + 1}`;
};

const LETTER: Record<string, string> = { ecmwf: 'E', gfs: 'G', icon: 'I' };
const C_NONE = 'var(--md-z0)', C_HI = '#f59e0b', C_TOP = '#dc2626';

type Row = {
  id: string;
  label: string;
  /** Escala del medidor. */
  min: number;
  max: number;
  /** Zonas de color [desde, color] (de menor a mayor). */
  zones: [number, string][];
  value: (d: ModelDay) => number | null;
  fmt: (v: number) => string;
  /** Qué dice el medidor, según cuántos modelos pasan el umbral. */
  verdict: (ms: { m: ModelPoint; d: ModelDay }[]) => { text: string; cls: string };
  note: string;
};

const count = (ms: { m: ModelPoint; d: ModelDay }[], f: (d: ModelDay) => boolean | null, need: (d: ModelDay) => boolean = () => true) => {
  const of = ms.filter((x) => need(x.d)).length;
  return { n: ms.filter((x) => need(x.d) && f(x.d)).length, of };
};
/** Valor de acuerdo entre modelos de una fila (mediana; con dos, promedio). */
const agree = (ms: { m: ModelPoint; d: ModelDay }[], f: (d: ModelDay) => number | null) => consensus(ms.map((x) => f(x.d)));
const inN = (n: number, of: number) => `${n} de ${of} modelo${of === 1 ? '' : 's'}`;

const ROWS: Row[] = [
  {
    id: 'ship',
    label: 'Granizo',
    min: 0,
    max: 5,
    zones: [[0, C_NONE], [SHIP_FAVORABLE, C_HI], [SHIP_VERY_HIGH, C_TOP]],
    value: (d) => d.ship,
    fmt: (v) => dec(v, 1),
    verdict: (ms) => {
      const fav = count(ms, (d) => d.ship! > SHIP_FAVORABLE, (d) => d.ship !== null);
      if (!fav.of) return { text: 'Sin dato', cls: '' };
      const c = agree(ms, (d) => d.ship)!;
      const n = `≈ ${dec(c, 1)} entre modelos`;
      if (c > SHIP_VERY_HIGH) return { text: `${n}: ambiente muy favorable para granizo de 5 cm o más`, cls: 'top' };
      if (c > SHIP_FAVORABLE) return { text: `${n}: ambiente favorable para granizo de 5 cm o más (${inN(fav.n, fav.of)} pasan 1)`, cls: 'hi' };
      if (fav.n) return { text: `${n}: poco favorable; solo ${inN(fav.n, fav.of)} pasa 1`, cls: 'mid' };
      return { text: `${n}: poco favorable para granizo grande (puede haber granizo más chico)`, cls: '' };
    },
    note: 'SHIP del SPC. Más de 1: ambiente favorable para granizo de 5 cm o más; cuando cae, suele llegar a 1,5–2. Más de 4: muy alto. No es el tamaño del granizo. ICON: sin dato (no publica el CAPE más inestable).',
  },
  {
    id: 'gust',
    label: 'Ráfagas del modelo',
    min: 0,
    max: 140,
    zones: [[0, C_NONE], [GUST_SEVERE_MS * 3.6, C_HI], [GUST_SIG_MS * 3.6, C_TOP]],
    value: (d) => (d.gust === null ? null : d.gust * 3.6),
    fmt: (v) => `${Math.round(v)}`,
    verdict: (ms) => {
      const sev = count(ms, (d) => (d.gust ?? 0) >= GUST_SEVERE_MS);
      const c = (agree(ms, (d) => d.gust) ?? 0) * 3.6;
      const n = `≈ ${Math.round(c)} km/h entre modelos`;
      if (c >= GUST_SIG_MS * 3.6) return { text: `${n}: ráfagas de tormenta severa significativa`, cls: 'top' };
      if (c >= GUST_SEVERE_MS * 3.6) return { text: `${n}: ráfagas de tormenta severa`, cls: 'hi' };
      if (sev.n) return { text: `${n}; ${inN(sev.n, sev.of)} llega a 93 km/h`, cls: 'mid' };
      return { text: n, cls: '' };
    },
    note: 'Ráfaga más fuerte del día que da cada modelo, en km/h. Para el Servicio Meteorológico de EE.UU. una tormenta es severa con ráfagas de 93 km/h o más (58 mph), y severa significativa con 121 km/h o más (75 mph). Los modelos suavizan: en una tormenta real la ráfaga puede ser bastante mayor.',
  },
  {
    id: 'windex',
    label: 'Ráfagas',
    min: 0,
    max: 140,
    zones: [[0, C_NONE], [GUST_SEVERE_MS * 3.6, C_HI], [GUST_SIG_MS * 3.6, C_TOP]],
    value: (d) => (d.windex === null ? null : d.windex * KT_MS * 3.6),
    fmt: (v) => `${Math.round(v)}`,
    verdict: (ms) => {
      const has = ms.filter((x) => x.d.lr75 !== null);
      if (!has.length) return { text: 'Sin dato', cls: '' };
      if (!has.some((x) => x.d.windex !== null)) return { text: 'Sin tormentas en los modelos que lo calculan', cls: '' };
      const c = (consensusDay(has.map((x) => x.d)).windex ?? 0) * KT_MS * 3.6;
      const n = `Hasta ≈ ${Math.round(c)} km/h si hay tormenta`;
      if (c >= GUST_SIG_MS * 3.6) return { text: `${n}: ráfagas de tormenta severa significativa`, cls: 'top' };
      if (c >= GUST_SEVERE_MS * 3.6) return { text: `${n}: ráfagas de tormenta severa`, cls: 'hi' };
      return { text: n, cls: '' };
    },
    note: 'Lo que podría soplar debajo de una tormenta (reventón), con el WINDEX de McCann (1994): sale de la altura de la isoterma de 0 °C, de cuánto baja la temperatura hasta ahí y de la humedad abajo y arriba. Es la ráfaga máxima posible si se forma una tormenta, no un pronóstico de que la haya; se calcula solo en los momentos en que el modelo da tormenta. Para el Servicio Meteorológico de EE.UU., 93 km/h o más es tormenta severa. ICON: sin dato.',
  },
  {
    id: 'shear',
    label: 'Viento en altura',
    min: 0,
    max: 70,
    zones: [[0, C_NONE], [SUP_SHEAR_MS * KT, C_HI]],
    value: (d) => (d.shearStorm === null ? null : d.shearStorm * KT),
    fmt: (v) => `${Math.round(v)}`,
    verdict: (ms) => {
      const sup = count(ms, (d) => daySignals(d).sup);
      const c = daySignals(consensusDay(ms.map((x) => x.d))).sup;
      if (c) return { text: `Alcanza para superceldas (${inN(sup.n, sup.of)})`, cls: 'hi' };
      if (sup.n) return { text: `Señal débil: solo ${inN(sup.n, sup.of)}`, cls: 'mid' };
      return { text: 'No alcanza para superceldas', cls: '' };
    },
    note: `Cortante 0–6 km en nudos (cuánto cambia el viento entre el suelo y 6 km) en el momento en que el modelo da tormenta con CAPE de ${SUP_CAPE} J/kg o más; sin eso, no hay marca. Alcanza para superceldas desde ${Math.round(SUP_SHEAR_MS * KT)} kt (20 m/s): son los valores con que el SPC normaliza su índice de superceldas (SCP). Acá no se mira si el viento además gira: eso está en la probabilidad de superceldas de arriba.`,
  },
  {
    id: 'precip',
    label: 'Lluvia del día',
    min: 0,
    max: 60,
    zones: [[0, C_NONE]],
    value: (d) => d.precip,
    fmt: (v) => dec(v, v < 10 ? 1 : 0),
    verdict: (ms) => {
      const rain = ms.map((x) => x.d.precip ?? 0);
      const pw = ms.map((x) => x.d.pwat).filter((x): x is number => x !== null);
      const pwTxt = pw.length ? ` · agua en el aire ≈ ${Math.round(consensus(pw)!)} mm` : '';
      const c = consensus(rain)!;
      return { text: `≈ ${dec(c, c < 10 ? 1 : 0)} mm entre modelos (de ${dec(Math.min(...rain), 0)} a ${dec(Math.max(...rain), 0)})${pwTxt}`, cls: '' };
    },
    note: 'Lluvia total del día en el punto, en mm. «Agua en el aire» es el agua precipitable: toda el agua que hay en la columna de aire (mm); cuanta más, más lluvia puede dar una tormenta. Con lluvias intensas, mirá también las alertas del SMN.',
  },
  {
    id: 'cape',
    label: 'Energía para tormentas',
    min: 0,
    max: 4000,
    zones: [[0, C_NONE]],
    value: (d) => d.cape,
    fmt: (v) => `${Math.round(v)}`,
    verdict: (ms) => {
      const lr = ms.map((x) => x.d.lr75).filter((x): x is number => x !== null);
      const lrMax = consensus(lr);
      const lrTxt = lrMax === null ? '' : lrMax >= LR_DRY ? ' · aire muy inestable en altura' : lrMax >= LR_STABLE ? ' · aire en altura que favorece tormentas' : ' · aire estable en altura';
      return { text: `CAPE ≈ ${Math.round(agree(ms, (d) => d.cape) ?? 0)} J/kg entre modelos${lrTxt}`, cls: '' };
    },
    note: 'CAPE: energía que tiene el aire para subir y armar tormentas (J/kg); ECMWF y GFS dan la de la parcela más inestable (MU), ICON la de la capa baja (ML). «Aire en altura»: cuánto baja la temperatura entre 3 y 5,5 km (700–500 hPa): menos de 6 °C/km es estable y 9,8 o más es absolutamente inestable (SPC).',
  },
];

const zoneBg = (r: Row) => {
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - r.min) / (r.max - r.min)) * 100));
  const stops: string[] = [];
  r.zones.forEach(([from, c], i) => {
    const to = i + 1 < r.zones.length ? r.zones[i + 1][0] : r.max;
    stops.push(`${c} ${pct(from).toFixed(1)}%`, `${c} ${pct(to).toFixed(1)}%`);
  });
  return `linear-gradient(90deg,${stops.join(',')})`;
};

function gauge(r: Row, per: { m: ModelPoint; d: ModelDay | null }[]): string {
  const have = per.filter((x): x is { m: ModelPoint; d: ModelDay } => !!x.d);
  if (!have.length) return '';
  const v = r.verdict(have);
  // Marcas de cada modelo; si caen muy cerca se apilan.
  const used: number[] = [];
  const marks = have
    .map(({ m, d }) => {
      const x = r.value(d);
      if (x === null) return '';
      const p = Math.max(0, Math.min(100, ((x - r.min) / (r.max - r.min)) * 100));
      const row = used.filter((u) => Math.abs(u - p) < 7).length;
      used.push(p);
      return `<i class="mk mk-${m.id}" style="left:${p.toFixed(1)}%;top:${row * 9 - 3}px" title="${esc(m.name)}: ${r.fmt(x)}">${LETTER[m.id] ?? '?'}</i>`;
    })
    .join('');
  // Línea del valor de acuerdo entre modelos.
  const cv = consensus(have.map(({ d }) => r.value(d)));
  const cMark = cv === null || have.filter(({ d }) => r.value(d) !== null).length < 2 ? '' : `<b class="mk-c" style="left:${Math.max(0, Math.min(100, ((cv - r.min) / (r.max - r.min)) * 100)).toFixed(1)}%" title="Acuerdo entre modelos: ${r.fmt(cv)}"></b>`;
  const nums = per
    .map(({ m, d }) => {
      const x = d ? r.value(d) : null;
      return `<span><b class="mkt mk-${m.id}">${LETTER[m.id]}</b>${x === null ? '—' : r.fmt(x)}</span>`;
    })
    .join('');
  const unit = { ship: '', gust: 'km/h', windex: 'km/h', shear: 'kt', shear01: 'kt', precip: 'mm', cape: 'J/kg' }[r.id] ?? '';
  return `<div class="hz">
    <div class="hz-h"><strong>${r.label}</strong>${infoBtn(`md-${r.id}`, r.label)}</div>
    <div class="hz-v ${v.cls}">${v.text}</div>
    <div class="hz-bar" style="background:${zoneBg(r)}">${cMark}${marks}</div>
    <div class="hz-n">${nums}${unit ? `<em>${unit}</em>` : ''}</div>
    ${infoText(`md-${r.id}`, esc(r.note))}
  </div>`;
}

const LEVEL_CLS: Record<DayLevel, string> = { 0: 'l0', 1: 'l1', 2: 'l2', 3: 'l3' };

function render(r: ModelsPointResponse, dayIdx: number): string {
  const ok = r.models.filter((m) => m.days.length);
  if (!ok.length) {
    const why = r.models.map((m) => `${esc(m.name)}: ${esc(m.error ?? 'sin datos')}`).join(' · ');
    return shell(`<p class="muted small">Todavía no hay corridas cargadas. ${why}</p>`);
  }
  const dates = [...new Set(ok.flatMap((m) => m.days.map((d) => d.date)))].sort().slice(0, 3);
  const i = Math.min(dayIdx, dates.length - 1);
  const date = dates[i];
  const perDay = (dt: string) => r.models.map((m) => ({ m, d: m.days.find((x) => x.date === dt) ?? null }));
  const levelOf = (dt: string) => dayLevel(perDay(dt).flatMap((x) => (x.d ? [x.d] : [])));
  const tabs = dates
    .map((d, j) => {
      const L = levelOf(d).level;
      return `<button type="button" class="md-day${j === i ? ' on' : ''}" data-md-day="${j}" aria-pressed="${j === i}"><i class="md-dot ${LEVEL_CLS[L]}" aria-hidden="true"></i>${dayWord(j, d)}</button>`;
    })
    .join('');
  const per = perDay(date);
  const have = per.filter((x): x is { m: ModelPoint; d: ModelDay } => !!x.d);
  const L = dayLevel(have.map((x) => x.d));
  // Momento con más energía: la mediana de los modelos que dan CAPE.
  const hours = have.filter((x) => (x.d.cape ?? 0) >= 100 && x.d.peakHour !== null).map((x) => x.d.peakHour!).sort((a, b) => a - b);
  const peak = hours.length ? hours[Math.floor(hours.length / 2)] : null;
  const fz = have.map((x) => x.d.fzl).filter((x): x is number => x !== null);
  const runs = r.models.filter((m) => m.run).map((m) => `${esc(m.name)} ${esc(runWord(m))}`).join(' · ');
  const missing = per.filter((x) => !x.d).map((x) => `${esc(x.m.name)}: ${esc(x.m.error ?? 'sin datos para este día')}`);
  return `<div class="rcard md">
    <div class="rc-st"><span>${TITLE}</span>${infoBtn('md-help', 'el potencial de tormentas')}</div>
    ${infoText(
      'md-help',
      `Lo que muestran tres modelos de pronóstico (ECMWF, GFS e ICON) para este punto, día por día en hora argentina. Cada barra es un peligro: las zonas de color son los umbrales que publica el SPC / Servicio Meteorológico de EE.UU., y cada letra es un modelo (<b>E</b> ECMWF, <b>G</b> GFS, <b>I</b> ICON).
      <br><strong>No es una probabilidad</strong>: los modelos no dicen «70 %». Lo que se cuenta es cuántos de los 3 lo muestran; si coinciden, es más confiable.
      <br>El nivel del día es un resumen nuestro: «tormentas posibles» si algún modelo da lluvia con CAPE de 100 J/kg o más; «fuertes» si además hay ambiente de granizo grande, superceldas o ráfagas de tormenta severa; «severas» con ambiente de supercelda y además granizo grande o ráfagas de 121 km/h, o con SHIP mayor a 4.
      <br>Corridas: ${runs}. Fuentes: ECMWF open data (CC BY 4.0), DWD ICON (CC BY 4.0), NOAA GFS; umbrales: SPC Mesoanalysis y SPC FAQ.`,
    )}
    <div class="md-days" role="group" aria-label="Día">${tabs}</div>
    <div class="md-lv ${LEVEL_CLS[L.level]}">
      <strong>${nivelTexto(L)}</strong>
      <span>Tormentas en ${inN(L.wet, L.of)}${peak !== null && L.wet ? ` · más energía cerca de las ${peak} h` : ''}${fz.length ? ` · 0 °C a ${dec(Math.min(...fz) / 1000, 1)} km` : ''}</span>
    </div>
    ${ROWS.map((row) => gauge(row, per)).join('')}
    ${missing.length ? `<p class="muted small">${missing.join(' · ')}</p>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- resumen simple (pestaña Inicio)

const STORM = (cls: string) =>
  `<svg class="mh-ic ${cls}" viewBox="0 0 32 32" aria-hidden="true"><path d="M9 21h14.5a5.5 5.5 0 0 0 .6-11A7.5 7.5 0 0 0 9.6 11.6 5 5 0 0 0 9 21z" fill="currentColor" opacity=".9"/>${
    cls === 'l0' ? '' : '<path d="M17 19l-3.4 5.6h3l-1.8 5.2 5.4-7h-3.1l1.9-3.8z" fill="#fde047" stroke="#7c2d12" stroke-width=".8" stroke-linejoin="round"/>'
  }</svg>`;

const meter = (n: number, max = 3) =>
  `<span class="mh-m" aria-hidden="true">${Array.from({ length: max }, (_, i) => `<i${i < n ? ` class="on r${n}"` : ''}></i>`).join('')}</span>`;

function home(r: ModelsPointResponse, dayIdx: number, expert: boolean): string {
  const ok = r.models.filter((m) => m.days.length);
  if (!ok.length) {
    const busy = r.models.some((m) => m.error === 'Bajando la corrida…');
    const msg = busy
      ? 'Calculando el pronóstico con los 3 modelos: tarda unos minutos. Se actualiza solo.'
      : 'Todavía no hay pronóstico cargado (los modelos se actualizan dos veces por día).';
    return `<div class="rcard mh"><div class="rc-st"><span>Próximos días</span></div><p class="muted small">${msg}</p></div>`;
  }
  const dates = [...new Set(ok.flatMap((m) => m.days.map((d) => d.date)))].sort().slice(0, 3);
  const i = Math.min(dayIdx, dates.length - 1);
  const dsOf = (dt: string) => r.models.flatMap((m) => m.days.filter((x) => x.date === dt));
  const lv = dates.map((dt) => dayLevel(dsOf(dt)));
  const deg = (x: number | null) => (x === null ? '–' : `${Math.round(x)}°`);
  const cards = dates
    .map((dt, j) => {
      const tp = dayTemps(r.models, dt);
      const L = lv[j];
      const ch = chanceOf(L.wet, L.of);
      return `<button type="button" class="mh-d${j === i ? ' on' : ''}" data-md-day="${j}" aria-pressed="${j === i}">
        <span class="mh-dn">${dayWord(j, dt)}</span>
        ${STORM(LEVEL_CLS[L.level])}
        <span class="mh-t" title="Temperatura: ${tp.from}"><b>${deg(tp.tmax)}</b> ${deg(tp.tmin)}</span>
        <span class="mh-p ${LEVEL_CLS[L.level]}">${L.level ? `Prob. ${CHANCE_TEXT[ch].toLowerCase()}` : 'Sin tormentas'}</span>
      </button>`;
    })
    .join('');
  // El día con más potencial (el primero si empatan).
  let best = 0;
  lv.forEach((x, j) => {
    if (x.level > lv[best].level || (x.level === lv[best].level && x.wet > lv[best].wet)) best = j;
  });
  const bestTxt = lv[best].level >= 1 ? `<p class="mh-best ${LEVEL_CLS[lv[best].level]}">Mayor potencial: <b>${dayWord(best, dates[best]).toLowerCase()}</b> · ${LEVEL_TEXT[lv[best].level].toLowerCase()}</p>` : '<p class="mh-best l0">Sin tormentas a la vista en los próximos días.</p>';

  const ds = dsOf(dates[i]);
  const k = dayProbs(ds);
  const L = lv[i];
  // Sin ningún modelo que dé tormenta no hay nada: «nula», no «muy baja». La lluvia tiene su propia cuenta.
  const palDe = (x: Prob) => (!x.c && !(x === k.rain ? (k.cd.precip ?? 0) > 0 : k.storm.n) ? 'Nula' : CHANCE_TEXT[x.c]);
  const probTxt = (x: Prob) => `Prob. ${palDe(x).toLowerCase()}`;
  const byTxt = (x: Prob) => (x.of ? `${inN(x.n, x.of)}` : 'sin dato');
  const sub = (label: string, x: Prob) =>
    x.of ? `<li><span>${label}</span>${meter(x.c)}<b class="r${x.c}">${palDe(x)}</b><em>${byTxt(x)}</em></li>` : '';
  const row = (label: string, x: Prob, subs: string, help: string) =>
    x.of
      ? `<details class="mh-r">
      <summary><span class="mh-rl">${label}</span>${meter(x.c)}<span class="mh-rv r${x.c}">${probTxt(x)}</span></summary>
      <ul class="mh-sub">${subs}</ul>
      <p>${help}</p>
    </details>`
      : '';
  const cd = k.cd;
  const rain = cd.precip;
  return `<div class="rcard mh">
    <div class="rc-st"><span>Próximos días</span>${infoBtn('mh-help', 'el resumen')}</div>
    ${infoText(
      'mh-help',
      'Resumen de tres modelos de pronóstico (ECMWF, GFS e ICON). Cada número es el <b>acuerdo entre modelos</b> (el del medio; con dos, el promedio), no el más alto. La <b>probabilidad</b> sale de cuántos modelos lo muestran: ninguno, muy baja (o nula, si no hay tormentas ese día); la mitad o menos, baja; más de la mitad, media; todos, alta. Es un criterio de Nubento, no una probabilidad calculada. Tocá cada fila para ver el detalle. Los umbrales son los del SPC (Servicio Meteorológico de EE.UU.). Temperaturas del <b>ECMWF</b> (si no tiene el día, el acuerdo entre modelos), aproximadas: salen de los pasos cada 3 o 6 h.',
    )}
    <div class="mh-days" role="group" aria-label="Día">${cards}</div>
    ${bestTxt}
    <div class="mh-sel ${LEVEL_CLS[L.level]}">
      <strong>${dayWord(i, dates[i])}: ${nivelTexto(L).toLowerCase()}</strong>
      ${row('Tormentas', k.storm, `${sub('Tormentas eléctricas', k.storm)}`, `Según cuántos modelos dan lluvia con energía para tormentas (CAPE de 100 J/kg o más) ese día. Energía de acuerdo entre modelos: ≈ ${Math.round(cd.cape ?? 0)} J/kg${k.storm.n && cd.peakHour !== null ? `, más cerca de las ${cd.peakHour} h` : ''}.`)}
      ${row('Granizo', k.hail, `${sub('Granizo de 5 cm o más', k.hail)}${sub('Ambiente muy favorable', k.hail4)}`, `Ambiente para granizo de 5 cm o más según el índice SHIP del SPC (más de 1; muy favorable, más de 4). Acuerdo entre modelos: ${cd.ship === null ? '–' : dec(cd.ship, 1)}. No dice el tamaño exacto: puede caer granizo más chico igual. El ICON no lo da.`)}
      ${row('Ráfagas', k.sgust, `${sub('93 km/h o más (tormenta severa)', k.sgust)}${sub('121 km/h o más', k.sgust2)}`, `Lo que podría soplar debajo de una tormenta (reventón), calculado con el WINDEX de McCann (1994): ${cd.windex === null ? 'sin dato' : `hasta ≈ ${Math.round(cd.windex * KT_MS * 3.6)} km/h de acuerdo entre modelos`}. Es lo máximo posible si se forma una tormenta, no que vaya a pasar. Lo calculan ECMWF y GFS.`)}
      ${row('Ráfagas del modelo', k.gust, `${sub('93 km/h o más', k.gust)}${sub('121 km/h o más', k.gust2)}`, `La ráfaga que da cada modelo en su grilla (de unos 25 km): ≈ ${Math.round((cd.gust ?? 0) * 3.6)} km/h de acuerdo entre modelos. Los modelos suavizan; dentro de una tormenta puede ser bastante más (mirá «Ráfagas de tormenta»).`)}
      ${row('Superceldas', k.sup, `${sub('Superceldas (tormentas que rotan)', k.sup)}`, `Tormentas que rotan; suelen ser las más peligrosas. Se cuenta si, en la hora de la tormenta, se juntan energía, viento que gira con la altura y mucho viento en altura. El ICON no da el giro: ahí se miran la energía (CAPE ${SUP_CAPE} J/kg o más) y el viento (20 m/s o más entre el suelo y 6 km).`)}
      ${row('Lluvia', k.rain, `${sub('1 mm o más', k.rain)}`, `Lluvia del día de acuerdo entre modelos: ${rain === null ? '–' : `≈ ${dec(rain, rain < 10 ? 1 : 0)} mm`}.`)}
    </div>
    <button type="button" class="mh-more" data-md-more aria-expanded="${expert}">${expert ? 'Ocultar detalle técnico' : 'Ver detalle técnico (barras por modelo)'}</button>
  </div>`;
}
