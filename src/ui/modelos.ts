/**
 * Tarjeta «Potencial de tormentas» del punto (tu ubicación o el lugar tocado): para cada día, un medidor por peligro
 * (granizo, ráfagas, superceldas, tornados, lluvia, inestabilidad) con la marca de cada modelo (ECMWF, GFS, ICON)
 * sobre zonas pintadas con los umbrales publicados por el SPC/NWS (citados en shared/modelos.ts). No es una
 * probabilidad: se cuenta cuántos de los 3 modelos muestran cada cosa.
 */
import {
  GUST_SEVERE_MS, GUST_SIG_MS, LEVEL_TEXT, LR_DRY, LR_STABLE, SHIP_FAVORABLE, SHIP_VERY_HIGH, SUPERCELL_SHEAR_MS,
  dayLevel, daySignals, type DayLevel, type ModelDay, type ModelPoint, type ModelsPointResponse,
} from '../../shared/modelos.ts';
import { infoBtn, infoText } from './info.ts';
import { esc } from './panel.ts';

const TTL_MS = 10 * 60_000;
const KT = 1.943844;

const dec = (x: number, d: number) => x.toFixed(d).replace('.', ',');
const key = (lon: number, lat: number) => `${lon.toFixed(2)},${lat.toFixed(2)}`;

export class ModelsCard {
  private cache = new Map<string, { at: number; data: ModelsPointResponse | null; error: string | null }>();
  private loading = new Set<string>();
  /** Día elegido (0 hoy, 1 mañana, 2 pasado). */
  day = 0;
  private onUpdate: () => void;

  constructor(onUpdate: () => void) {
    this.onUpdate = onUpdate;
  }

  /** Cambia el día si se tocó una de sus pestañas; devuelve true si el toque era suyo. */
  click(t: HTMLElement): boolean {
    const b = t.closest<HTMLElement>('[data-md-day]');
    if (!b) return false;
    this.day = Number(b.dataset.mdDay) || 0;
    this.onUpdate();
    return true;
  }

  private load(lon: number, lat: number) {
    const k = key(lon, lat);
    if (this.loading.has(k)) return;
    this.loading.add(k);
    fetch(`/api/modelos/punto?lon=${lon.toFixed(2)}&lat=${lat.toFixed(2)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? 'Este servidor no tiene los modelos' : `HTTP ${r.status}`);
        this.cache.set(k, { at: Date.now(), data: (await r.json()) as ModelsPointResponse, error: null });
      })
      .catch((e) => this.cache.set(k, { at: Date.now(), data: null, error: (e as Error).message }))
      .finally(() => {
        this.loading.delete(k);
        this.onUpdate();
      });
  }

  /** HTML de la tarjeta para el punto (lo que haya en caché; si está vieja, pide de nuevo en segundo plano). */
  html(lon: number, lat: number): string {
    const k = key(lon, lat);
    const c = this.cache.get(k);
    if (!c || Date.now() - c.at > TTL_MS) this.load(lon, lat);
    if (!c) return shell('<p class="muted small">Cargando los modelos…</p>');
    if (!c.data) return shell(`<p class="muted small">No se pudo cargar: ${esc(c.error ?? '')}</p>`);
    return render(c.data, this.day);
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
const C_NONE = 'var(--md-z0)', C_MID = '#facc15', C_HI = '#f59e0b', C_TOP = '#dc2626';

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
const inN = (n: number, of: number) => `${n} de ${of} modelo${of === 1 ? '' : 's'}`;

const ROWS: Row[] = [
  {
    id: 'ship',
    label: 'Granizo grande',
    min: 0,
    max: 5,
    zones: [[0, C_NONE], [SHIP_FAVORABLE, C_HI], [SHIP_VERY_HIGH, C_TOP]],
    value: (d) => d.ship,
    fmt: (v) => dec(v, 1),
    verdict: (ms) => {
      const hi = count(ms, (d) => d.ship! > SHIP_VERY_HIGH, (d) => d.ship !== null);
      const fav = count(ms, (d) => d.ship! > SHIP_FAVORABLE, (d) => d.ship !== null);
      if (!fav.of) return { text: 'Sin dato', cls: '' };
      if (hi.n) return { text: `Granizo de 5 cm o más: ambiente muy favorable (${inN(hi.n, hi.of)})`, cls: 'top' };
      if (fav.n) return { text: `Granizo de 5 cm o más: ambiente favorable (${inN(fav.n, fav.of)})`, cls: 'hi' };
      return { text: 'Granizo de 5 cm o más: ambiente poco favorable (puede haber granizo más chico)', cls: '' };
    },
    note: 'SHIP del SPC. Más de 1: ambiente favorable para granizo de 5 cm o más; cuando cae, suele llegar a 1,5–2. Más de 4: muy alto. No es el tamaño del granizo. ICON: sin dato (no publica el CAPE más inestable).',
  },
  {
    id: 'gust',
    label: 'Ráfagas',
    min: 0,
    max: 140,
    zones: [[0, C_NONE], [GUST_SEVERE_MS * 3.6, C_HI], [GUST_SIG_MS * 3.6, C_TOP]],
    value: (d) => (d.gust === null ? null : d.gust * 3.6),
    fmt: (v) => `${Math.round(v)}`,
    verdict: (ms) => {
      const sig = count(ms, (d) => (d.gust ?? 0) >= GUST_SIG_MS);
      const sev = count(ms, (d) => (d.gust ?? 0) >= GUST_SEVERE_MS);
      const top = Math.max(...ms.map((x) => x.d.gust ?? 0)) * 3.6;
      if (sig.n) return { text: `Ráfagas de 121 km/h o más (${inN(sig.n, sig.of)})`, cls: 'top' };
      if (sev.n) return { text: `Ráfagas de tormenta severa, 93 km/h o más (${inN(sev.n, sev.of)})`, cls: 'hi' };
      return { text: `Hasta ${Math.round(top)} km/h`, cls: '' };
    },
    note: 'Ráfaga más fuerte del día que da cada modelo, en km/h. Para el Servicio Meteorológico de EE.UU. una tormenta es severa con ráfagas de 93 km/h o más (58 mph), y severa significativa con 121 km/h o más (75 mph). Los modelos suavizan: en una tormenta real la ráfaga puede ser bastante mayor.',
  },
  {
    id: 'shear',
    label: 'Superceldas',
    min: 0,
    max: 70,
    zones: [[0, C_NONE], [SUPERCELL_SHEAR_MS * KT, C_HI]],
    value: (d) => (d.shear === null ? null : d.shear * KT),
    fmt: (v) => `${Math.round(v)}`,
    verdict: (ms) => {
      const sup = count(ms, (d) => daySignals(d).sup);
      return sup.n
        ? { text: `Viento en altura para superceldas con inestabilidad (${inN(sup.n, sup.of)})`, cls: 'hi' }
        : { text: 'Poco viento en altura para superceldas', cls: '' };
    },
    note: 'Cortante 0–6 km en nudos: cuánto cambia el viento entre el suelo y 6 km. Según el SPC, las superceldas suelen darse con 35–40 kt o más. Se cuenta solo si además hay CAPE de 100 J/kg o más.',
  },
  {
    id: 'shear01',
    label: 'Tornados',
    min: 0,
    max: 40,
    zones: [[0, C_NONE], [15, C_MID], [20, C_HI]],
    value: (d) => (d.shear01 === null ? null : d.shear01 * KT),
    fmt: (v) => `${Math.round(v)}`,
    verdict: (ms) => {
      const has = ms.filter((x) => x.d.shear01 !== null).length;
      if (!has) return { text: 'Sin dato', cls: '' };
      const tor = count(ms, (d) => daySignals(d).tor, (d) => d.shear01 !== null);
      return tor.n
        ? { text: `Viento cerca del suelo que favorece tornados en superceldas (${inN(tor.n, tor.of)})`, cls: 'hi' }
        : { text: 'Sin señal de tornados', cls: '' };
    },
    note: 'Cortante 0–1 km en nudos. Según el SPC, más de 15–20 kt favorece tornados en superceldas; solo se cuenta si además hay ambiente de superceldas. No es el índice de tornados del SPC (STP): ese necesita datos que estos modelos no publican. ICON: sin dato.',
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
      const pwTxt = pw.length ? ` · agua en el aire hasta ${Math.round(Math.max(...pw))} mm` : '';
      return { text: `${dec(Math.min(...rain), 0)} a ${dec(Math.max(...rain), 0)} mm${pwTxt}`, cls: '' };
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
      const lrMax = lr.length ? Math.max(...lr) : null;
      const lrTxt = lrMax === null ? '' : lrMax >= LR_DRY ? ' · aire muy inestable en altura' : lrMax >= LR_STABLE ? ' · aire en altura que favorece tormentas' : ' · aire estable en altura';
      return { text: `CAPE hasta ${Math.round(Math.max(...ms.map((x) => x.d.cape ?? 0)))} J/kg${lrTxt}`, cls: '' };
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
  const nums = per
    .map(({ m, d }) => {
      const x = d ? r.value(d) : null;
      return `<span><b class="mkt mk-${m.id}">${LETTER[m.id]}</b>${x === null ? '—' : r.fmt(x)}</span>`;
    })
    .join('');
  const unit = { ship: '', gust: 'km/h', shear: 'kt', shear01: 'kt', precip: 'mm', cape: 'J/kg' }[r.id] ?? '';
  return `<div class="hz">
    <div class="hz-h"><strong>${r.label}</strong>${infoBtn(`md-${r.id}`, r.label)}</div>
    <div class="hz-v ${v.cls}">${v.text}</div>
    <div class="hz-bar" style="background:${zoneBg(r)}">${marks}</div>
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
      <br>El nivel del día es un resumen nuestro: «tormentas posibles» si algún modelo da lluvia con CAPE de 100 J/kg o más; «fuertes» si además hay ambiente de granizo grande, superceldas o ráfagas de tormenta severa; «severas» con SHIP mayor a 4 o ráfagas de 121 km/h o más.
      <br>Corridas: ${runs}. Fuentes: ECMWF open data (CC BY 4.0), DWD ICON (CC BY 4.0), NOAA GFS; umbrales: SPC Mesoanalysis y SPC FAQ.`,
    )}
    <div class="md-days" role="group" aria-label="Día">${tabs}</div>
    <div class="md-lv ${LEVEL_CLS[L.level]}">
      <strong>${LEVEL_TEXT[L.level]}</strong>
      <span>Tormentas en ${inN(L.wet, L.of)}${peak !== null && L.wet ? ` · más energía cerca de las ${peak} h` : ''}${fz.length ? ` · 0 °C a ${dec(Math.min(...fz) / 1000, 1)} km` : ''}</span>
    </div>
    ${ROWS.map((row) => gauge(row, per)).join('')}
    ${missing.length ? `<p class="muted small">${missing.join(' · ')}</p>` : ''}
  </div>`;
}
