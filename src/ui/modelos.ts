/**
 * Tarjeta «Tormentas según los modelos» del punto (tu ubicación o el lugar tocado): lo más fuerte de cada día en
 * ECMWF, GFS e ICON. Los valores salen tal cual de cada modelo; los umbrales que se marcan son los del SPC (citados).
 */
import { SHIP_FAVORABLE, SHIP_VERY_HIGH, SUPERCELL_SHEAR_MS, daySignals, type ModelDay, type ModelPoint, type ModelsPointResponse } from '../../shared/modelos.ts';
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

const shell = (body: string) => `<div class="rcard md"><div class="rc-st"><span>Tormentas según los modelos</span></div>${body}</div>`;

const dayWord = (i: number, date: string) => {
  const d = new Date(`${date}T12:00:00-03:00`);
  const wd = d.toLocaleDateString('es-AR', { weekday: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).replace('.', '');
  return i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : wd.charAt(0).toUpperCase() + wd.slice(1);
};

const runWord = (m: ModelPoint) => {
  if (!m.run) return '';
  const r = new Date(m.run);
  return `${String(r.getUTCHours()).padStart(2, '0')} UTC ${r.getUTCDate()}/${r.getUTCMonth() + 1}`;
};

/** Valor + clase para cada fila. */
const cells: { id: string; label: string; v: (d: ModelDay, m: ModelPoint) => { t: string; cls?: string } }[] = [
  {
    id: 'cape',
    label: 'CAPE',
    v: (d, m) => ({ t: d.cape === null ? '—' : `${Math.round(d.cape)}<i>${m.capeKind}</i>` }),
  },
  {
    id: 'ship',
    label: 'Granizo grande (SHIP)',
    v: (d) =>
      d.ship === null
        ? { t: '—' }
        : { t: dec(d.ship, 2), cls: d.ship > SHIP_VERY_HIGH ? 'hi2' : d.ship > SHIP_FAVORABLE ? 'hi' : '' },
  },
  {
    id: 'shear',
    label: 'Cortante 0–6 km',
    v: (d) =>
      d.shear === null ? { t: '—' } : { t: `${Math.round(d.shear * KT)} kt`, cls: d.shear >= SUPERCELL_SHEAR_MS ? 'hi' : '' },
  },
  { id: 'gust', label: 'Ráfaga máx.', v: (d) => ({ t: d.gust === null ? '—' : `${Math.round(d.gust * 3.6)} km/h` }) },
  { id: 'precip', label: 'Lluvia del día', v: (d) => ({ t: d.precip === null ? '—' : `${d.precip < 0.1 ? 0 : dec(d.precip, d.precip < 10 ? 1 : 0)} mm` }) },
  { id: 'fzl', label: 'Isoterma 0 °C', v: (d) => ({ t: d.fzl === null ? '—' : `${dec(d.fzl / 1000, 1)} km` }) },
];

/** Resumen en palabras: solo cuenta modelos contra los umbrales del SPC, no inventa una probabilidad. */
function summary(ms: { m: ModelPoint; d: ModelDay }[]): string {
  if (!ms.length) return '';
  const sg = ms.map((x) => daySignals(x.d));
  const withShip = ms.filter((x) => x.d.ship !== null).length;
  const ship4 = sg.filter((x) => x.ship4).length;
  const ship1 = sg.filter((x) => x.ship1).length;
  const sup = sg.filter((x) => x.sup).length;
  const wet = sg.filter((x) => x.wet).length;
  const n = (k: number, of: number) => `${k} de ${of} modelo${of === 1 ? '' : 's'}`;
  const out: string[] = [];
  if (ship4) out.push(`<li class="hi2">${n(ship4, withShip)}: ambiente <strong>muy favorable para granizo grande</strong> (SHIP mayor a 4)</li>`);
  else if (ship1) out.push(`<li class="hi">${n(ship1, withShip)}: ambiente <strong>favorable para granizo grande</strong> (SHIP mayor a 1)</li>`);
  if (sup) out.push(`<li class="hi">${n(sup, ms.length)}: cortante de <strong>supercelda</strong> (35 kt o más) con CAPE de 100 J/kg o más</li>`);
  if (wet) out.push(`<li>${n(wet, ms.length)}: lluvia con inestabilidad: puede haber tormentas</li>`);
  if (!out.length) out.push(`<li>Ningún modelo muestra lluvia con inestabilidad en la zona.</li>`);
  return `<ul class="md-sum">${out.join('')}</ul>`;
}

function render(r: ModelsPointResponse, dayIdx: number): string {
  const ok = r.models.filter((m) => m.days.length);
  if (!ok.length) {
    const why = r.models.map((m) => `${esc(m.name)}: ${esc(m.error ?? 'sin datos')}`).join(' · ');
    return shell(`<p class="muted small">Todavía no hay corridas cargadas. ${why}</p>`);
  }
  const dates = [...new Set(ok.flatMap((m) => m.days.map((d) => d.date)))].sort().slice(0, 3);
  const i = Math.min(dayIdx, dates.length - 1);
  const date = dates[i];
  const tabs = dates
    .map((d, j) => `<button type="button" class="md-day${j === i ? ' on' : ''}" data-md-day="${j}" aria-pressed="${j === i}">${dayWord(j, d)}</button>`)
    .join('');
  const per = r.models.map((m) => ({ m, d: m.days.find((x) => x.date === date) ?? null }));
  const have = per.filter((x): x is { m: ModelPoint; d: ModelDay } => !!x.d);
  const head = per.map(({ m }) => `<th scope="col">${esc(m.name)}<span>${esc(runWord(m))}</span></th>`).join('');
  const rows = cells
    .map(
      (c) =>
        `<tr><th scope="row">${c.label}</th>${per
          .map(({ m, d }) => {
            if (!d) return `<td class="muted">—</td>`;
            const v = c.v(d, m);
            return `<td${v.cls ? ` class="${v.cls}"` : ''}>${v.t}</td>`;
          })
          .join('')}</tr>`,
    )
    .join('');
  const missing = per.filter((x) => !x.d).map((x) => `${esc(x.m.name)}: ${esc(x.m.error ?? 'sin pasos para este día')}`);
  const partial = i === 0 ? ' Hoy cuenta desde la hora de la corrida de cada modelo (debajo de su nombre).' : '';
  return `<div class="rcard md">
    <div class="rc-st"><span>Tormentas según los modelos</span>${infoBtn('md-help', 'el pronóstico de los modelos')}</div>
    ${infoText(
      'md-help',
      `Lo más fuerte del día en unos 25 km alrededor del punto (lluvia e isoterma: el punto mismo), en hora argentina, mirando cada 3 h (ICON cada 6 h).${partial}
      <br><strong>CAPE</strong>: energía para que suba el aire (J/kg). MU: la parcela más inestable (ECMWF, GFS); ML: la capa baja mezclada (ICON).
      <br><strong>SHIP</strong> (índice de granizo significativo del SPC de EE.UU.): mayor a 1, ambiente favorable para granizo de 5 cm o más; mayor a 4, muy alto. <em>No es el tamaño del granizo.</em> El ICON no publica el CAPE más inestable, así que no se calcula.
      <br><strong>Cortante 0–6 km</strong>: cuánto cambia el viento con la altura. Según el SPC, las superceldas suelen darse con 35–40 kt o más.
      <br><strong>Ráfaga</strong>: la más fuerte de las horas que miramos (GFS: en el instante; ECMWF e ICON: máxima de la hora).
      <br><strong>Isoterma 0 °C</strong>: altura sobre el suelo donde empieza a helar; baja ayuda a que el granizo llegue entero.
      <br><strong>Lluvia con inestabilidad</strong> es un criterio simple nuestro (no del SPC): 0,1 mm o más en el día y CAPE de 100 J/kg o más.
      <br>Son pronósticos de modelos, no observaciones. Fuentes: ECMWF open data (CC BY 4.0), DWD ICON (CC BY 4.0), NOAA GFS; SHIP y cortante: SPC Mesoanalysis.`,
    )}
    <div class="md-days" role="group" aria-label="Día">${tabs}</div>
    ${summary(have)}
    <div class="md-wrap"><table class="md-t"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    ${missing.length ? `<p class="muted small">${missing.join(' · ')}</p>` : ''}
  </div>`;
}
