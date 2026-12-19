/** Render del panel/bottom-sheet. Plantillas simples con escape: sin framework. */
import { infoBtn, infoText } from './info.ts';
import type { SourceStatus, WarningFeature, WarningLevel, WarningsResponse } from '../../shared/warnings.ts';
import { LEVEL_LABEL, LEVEL_ORDER, acpType, endMs, formatAreaDesc, groupWarnings, inText, maxLevel, relativeAgo, sentenceCase, whenWord, type AcpRelation, type WarningGroup } from '../warnings/logic.ts';

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface PointInfo {
  label: string; // "Tu ubicación" | "Punto elegido"
  /** Departamento del punto ("Tandil, Buenos Aires"), si ya se conoce. */
  place: string | null;
  isUser: boolean;
  now: WarningFeature[]; // vigentes en el momento seleccionado
  later: WarningFeature[]; // que empiezan después
}

export type PanelTab = 'inicio' | 'acp' | 'alertas';

export interface PanelModel {
  /** Completar con la emisión anterior del SMN cuando la última vino con un error (Ajustes). */
  respaldoOn?: boolean;
  data: WarningsResponse | null;
  error: string | null;
  visible: WarningFeature[];
  momentLabel: string; // "ahora" | "mañana 15:00"
  point: PointInfo | null;
  selectedKey: string | null;
  locating: boolean;
  now: number;
  /** Lo que mide el radar en el punto (HTML armado por el controlador del radar), o vacío. */
  radarHtml?: string;
  /** Resumen de los próximos días (pestaña Inicio), o vacío. */
  inicioHtml?: string;
  /** Si los ACP y las alertas se dibujan en el mapa (interruptores del panel). */
  showAcp: boolean;
  showAlerts: boolean;
  /** Relación de cada ACP con los más nuevos (departamentos repetidos). */
  acpRel: Map<string, AcpRelation>;
  /** Pestaña abierta. */
  tab: PanelTab;
  /** ACP vigentes ahora (no dependen del momento elegido: duran 1 a 2 horas). */
  acpNow: WarningFeature[];
  /** Momentos para las alertas, con cuántas hay en cada uno. */
  times: { t: number | null; label: string; count: number }[];
  time: number | null;
  /** "Todos los días": todas las alertas que siguen en pie juntas. */
  allDays: boolean;
  allDaysCount: number;
  /** Días con alertas (medianoche hora argentina) y el elegido. */
  days: { t: number; label: string; count: number }[];
  day: number | null;
  /** Otras fuentes (radar) para la lista de fuentes. */
  extraSources?: SourceStatus[];
}

const kindWord = (g: { kind: string }) => (g.kind === 'acp' ? 'ACP' : 'Alerta');

function badge(level: WarningLevel, kind: string) {
  return `<span class="chip lvl-${level}${kind === 'acp' ? ' acp' : ''}" aria-hidden="true"></span>`;
}

function title(kind: string, level: WarningLevel, event: string) {
  const lvl = kind === 'acp' ? '' : ` ${LEVEL_LABEL[level].toLowerCase()}`;
  return `${kindWord({ kind })}${lvl} · ${esc(sentenceCase(event))}`;
}

const sameDay = (a: number, b: number) => Math.floor((a - 3 * 3600_000) / 86400_000) === Math.floor((b - 3 * 3600_000) / 86400_000);

/**
 * Cuándo, en palabras: ACP "emitido 20:41 · vence 21:41"; alerta vigente "hasta mañana 03:00";
 * alerta futura "mañana 09:00 a 15:00".
 */
function timeText(g: { kind: string; onset: string | null; expires: string | null; features: WarningFeature[] }, now: number): string {
  const end = g.expires ? endMs(g.expires) : null;
  if (g.kind === 'acp') {
    const sent = Date.parse(g.features[0].properties.sent);
    return `Emitido ${whenWord(sent, now).replace(/^hoy /, '')} · vence ${end ? whenWord(end, now).replace(/^hoy /, '') : 'sin hora informada'}`;
  }
  const on = g.onset ? Date.parse(g.onset) : null;
  if (!end) return on && on > now ? `Desde ${whenWord(on, now)}` : 'Vigente, sin fin informado';
  if (!on || on <= now) return `Vigente hasta ${whenWord(end, now)}`;
  return `${sentenceCase(whenWord(on, now))} a ${sameDay(on, end) ? whenWord(end, now).split(' ').at(-1) : whenWord(end, now)}`;
}

/** Horarios de un grupo: una alerta puede tener zonas con distinto horario. */
const periodTexts = (g: WarningGroup, now: number) => g.periods.map((p) => timeText({ kind: g.kind, ...p }, now));
const allTimes = (g: WarningGroup, now: number) => (g.periods.length > 1 ? `${timeText(g, now)} (varía según la zona)` : timeText(g, now));

const CABA = 'Ciudad Autónoma de Buenos Aires';
const listJoin = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** Nombres de zona sin repetir (el SMN publica a veces el mismo polígono en dos archivos). */
/** Nombres de las zonas del SMN (uno por polígono; acortado: "A, B, C y 2 más, Provincia"). Para contarlas. */
function zoneNames(fs: WarningFeature[]): string[] {
  // Una zona del SMN es un polígono; en lo cargado a mano, cada departamento cuenta como una zona.
  return [...new Set(fs.flatMap((f) => (f.properties.manual ? f.properties.zones.map((z) => `${z.nombre} (${z.provincia})`) : [f.properties.areaName])).filter(Boolean))];
}

/**
 * Todos los departamentos en alerta, por provincia y sin "y N más": "Corrientes: Capital, Empedrado y Lavalle".
 * "(parte)": el aviso cubre menos de la mitad del departamento (el SMN parte algunos, como los cordilleranos).
 */
function deptLines(fs: WarningFeature[]): string[] {
  const byProv = new Map<string, Map<string, boolean>>();
  const loose = new Set<string>();
  for (const f of fs) {
    const zones = f.properties.zones ?? [];
    if (!zones.length) {
      if (f.properties.areaName) loose.add(f.properties.areaName);
      continue;
    }
    for (const z of zones) {
      const m = byProv.get(z.provincia) ?? new Map<string, boolean>();
      byProv.set(z.provincia, m);
      const partial = (z.cover ?? 1) < 0.5;
      m.set(z.nombre, m.has(z.nombre) ? m.get(z.nombre)! && partial : partial);
    }
  }
  const lines = [...byProv.entries()]
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0], 'es'))
    .map(([prov, m]) => {
      const names = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([n, part]) => (part ? `${n} (parte)` : n));
      return prov === CABA ? listJoin(names) : `${prov}: ${listJoin(names)}`;
    });
  return [...lines, ...loose];
}

/** "Buenos Aires, La Pampa y Córdoba" (ordenadas por cantidad de departamentos). */
function provinceSummary(fs: WarningFeature[], max = 3): string {
  const c = new Map<string, number>();
  for (const f of fs) for (const z of f.properties.zones ?? []) c.set(z.provincia, (c.get(z.provincia) ?? 0) + 1);
  const ps = [...c.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => (p === CABA ? 'CABA' : p));
  if (ps.length > max) return `${ps.slice(0, max).join(', ')} y ${ps.length - max} más`;
  return listJoin(ps);
}

const ESTIMADO_NOTE =
  '<p class="muted small">El SMN publica solo el polígono de cada zona: los departamentos los estima Nubento cruzándolo con los límites del IGN. «(parte)»: la zona cubre menos de la mitad del departamento.</p>';

const MANUAL_NOTE =
  '<p class="manual-note small">✎ Zonas cargadas a mano por Nubento copiando el mapa oficial de <a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">smn.gob.ar/alertas</a>: el SMN las muestra ahí pero no las publica en sus datos abiertos.</p>';

/**
 * Departamentos de lo publicado por el SMN y, aparte: con ↺ los de la emisión anterior (respaldo) y con ✎ los
 * cargados a mano.
 */
function zoneList(fs: WarningFeature[]) {
  const of = fs.filter((f) => !f.properties.manual && !f.properties.respaldo);
  const resp = fs.filter((f) => f.properties.respaldo);
  const man = fs.filter((f) => f.properties.manual);
  const li = (z: string) => `<li>${esc(z)}</li>`;
  return `<ul class="zones">${deptLines(of).map(li).join('')}${deptLines(resp)
    .map((z) => `<li class="manual">↺ ${esc(z)}</li>`)
    .join('')}${deptLines(man)
    .map((z) => `<li class="manual">✎ ${esc(z)}</li>`)
    .join('')}</ul>`;
}

const respaldoNote = (fs: WarningFeature[], now: number) => {
  const t = Math.min(...fs.map((f) => Date.parse(f.properties.respaldo ?? '')).filter(Number.isFinite));
  return `<p class="manual-note small">↺ Zonas de la emisión anterior del SMN${Number.isFinite(t) ? ` (${esc(whenWord(t, now))})` : ''}: la última publicó ese grupo de alertas con los datos de otro (error del SMN). Pueden haber cambiado; ante la duda, mirá <a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">smn.gob.ar/alertas</a>. Se puede apagar en Ajustes.</p>`;
};

const FIXED_NOTE =
  '<p class="muted small">Hora corregida por Nubento: el SMN publica la hora de los ACP en UTC aunque diga "-03:00".</p>';

function acpCard(g: WarningGroup, m: PanelModel) {
  const sel = m.selectedKey === g.key;
  const type = acpType(g.event);
  const p = g.features[0].properties;
  const areas = formatAreaDesc(p.areaDesc);
  const rel = m.acpRel.get(p.id);
  const older = !!rel?.replaced;
  const end = g.expires ? endMs(g.expires) : null;
  const newer = rel?.newerSent ? whenWord(Date.parse(rel.newerSent), m.now).replace(/^hoy /, '') : '';
  const note = !rel
    ? ''
    : rel.replaced
      ? `Toda esta zona tiene un ACP más nuevo (${newer}). Este sigue vigente hasta vencer.`
      : `${listJoin(rel.shared)} ${rel.shared.length === 1 ? 'está' : 'están'} también en el ACP de las ${newer}, más nuevo.`;
  return `
  <article class="card acp acp-${type}${sel ? ' selected' : ''}${older ? ' older' : ''}" data-group="${esc(g.key)}">
    <button class="card-main" type="button" data-action="focus" aria-pressed="${sel}">
      <span class="card-top"><strong>${esc(sentenceCase(g.event))}</strong>
        ${end ? `<span class="left">vence ${inText(end, m.now)}</span>` : ''}</span>
      <span class="where">${areas.length ? areas.map(esc).join('<br>') : esc(provinceSummary(g.features))}</span>
      <span class="muted">${timeText(g, m.now)}</span>
      ${note ? `<span class="note">${esc(note)}</span>` : ''}
    </button>
    <details>
      <summary>Qué dice el SMN</summary>
      <p><strong>${esc(sentenceCase(p.headline || g.description))}</strong></p>
      ${g.instruction ? `<p class="instr"><strong>Qué hacer:</strong> ${esc(g.instruction)}</p>` : ''}
      ${p.timeFixed ? FIXED_NOTE : ''}
      ${g.web ? `<p><a href="${esc(g.web)}" target="_blank" rel="noopener">Ver en smn.gob.ar</a></p>` : ''}
    </details>
  </article>`;
}

const zoneCount = (fs: WarningFeature[]) => {
  const n = zoneNames(fs).length || fs.length;
  return `${n} ${n === 1 ? 'zona' : 'zonas'}`;
};

function alertCard(g: WarningGroup, m: PanelModel) {
  const names = zoneNames(g.features);
  const times = periodTexts(g, m.now);
  const multi = g.periods.length > 1;
  const descs = [...new Set(g.features.map((f) => f.properties.description).filter(Boolean))];
  const provs = provinceSummary(g.features);
  const estimated = g.features.some((f) => f.properties.areaNameSource === 'estimado');
  const manual = g.features.some((f) => f.properties.manual);
  const resp = g.features.filter((f) => f.properties.respaldo);
  const sel = m.selectedKey === g.key;
  return `
  <article class="card lvl-${g.level}${sel ? ' selected' : ''}" data-group="${esc(g.key)}">
    <button class="card-main" type="button" data-action="focus" aria-pressed="${sel}">
      <span class="card-top"><span class="tag tag-${g.level}">${esc(LEVEL_LABEL[g.level])}</span><strong>${esc(sentenceCase(g.event))}</strong>${resp.length ? '<span class="man-tag" title="Incluye zonas de la emisión anterior del SMN">↺</span>' : ''}${manual ? '<span class="man-tag" title="Incluye zonas cargadas a mano">✎</span>' : ''}</span>
      ${provs ? `<span class="where">${esc(provs)}</span>` : ''}
      <span class="muted">${esc(multi ? `${timeText(g, m.now)} (varía según la zona)` : times[0])} · ${zoneCount(g.features)}</span>
    </button>
    <details>
      <summary>Zonas y detalle</summary>
      ${
        !names.length
          ? ''
          : multi
            ? g.periods
                .map((p, i) => `<p class="per">${esc(times[i])} · ${zoneCount(p.features)}</p>${zoneList(p.features)}`)
                .join('')
            : zoneList(g.features)
      }
      ${names.length && estimated ? ESTIMADO_NOTE : ''}
      ${resp.length ? respaldoNote(resp, m.now) : ''}
      ${manual ? MANUAL_NOTE : ''}
      ${descs.map((d) => `<p>${esc(d)}</p>`).join('')}
      ${g.instruction ? `<p class="instr"><strong>Qué hacer:</strong> ${esc(g.instruction)}</p>` : ''}
      ${g.web ? `<p><a href="${esc(g.web)}" target="_blank" rel="noopener">Ver en smn.gob.ar</a></p>` : ''}
    </details>
  </article>`;
}

/** Fila de la pestaña: qué es (corto) y el interruptor "En el mapa". */
function secRow(label: string, help: string, pref: 'mostrarAcp' | 'mostrarAlertas', on: boolean) {
  return `<div class="sec-row"><span class="ot"><span class="muted">${label}</span>${infoBtn(`p-${pref}`, label)}</span><label class="msw"><span>En el mapa</span>
    <input type="checkbox" class="switch sm" data-pref="${pref}" ${on ? 'checked' : ''} aria-label="Mostrar en el mapa"></label></div>${infoText(`p-${pref}`, help)}`;
}

/** Pestañas ACP / Alertas (van fijas arriba del panel). */
export function renderTabs(m: PanelModel): string {
  const nAcp = groupWarnings(m.acpNow).length;
  const nAl = m.times.find((o) => o.t === m.time)?.count ?? 0;
  const tab = (id: PanelTab, label: string, n: number, hot: boolean) =>
    `<button type="button" role="tab" class="tab${hot ? ' hot' : ''}" data-tab="${id}" aria-selected="${m.tab === id}">${label}<span class="n">${n}</span></button>`;
  return `<div class="tabs" role="tablist" aria-label="Secciones"><button type="button" role="tab" class="tab" data-tab="inicio" aria-selected="${m.tab === 'inicio'}">Inicio</button>${tab('acp', 'ACP', nAcp, nAcp > 0)}${tab('alertas', 'Alertas', nAl, false)}</div>`;
}

function zoneLine(fs: WarningFeature[]) {
  const z = zoneNames(fs)[0];
  return z ? `<span class="zone-of muted">Zona: ${esc(z)}</span>` : '';
}

function pointCard(m: PanelModel) {
  if (!m.point) {
    return `
    <section class="point empty">
      <button class="locbtn" type="button" data-action="locate" ${m.locating ? 'disabled' : ''}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/></svg>
        ${m.locating ? 'Buscando…' : 'Mi ubicación'}
      </button>
      <button class="locbtn alt" type="button" data-action="change-place">Buscar localidad</button>
      <span class="muted">o tocá el mapa para ver qué hay en un lugar.</span>
    </section>`;
  }
  const p = m.point;
  const lvl = maxLevel(p.now);
  // Un mismo aviso puede venir en varios polígonos superpuestos: se cuentan avisos, no polígonos.
  const nowGroups = groupWarnings(p.now);
  const one = nowGroups[0];
  const onlyAcp = nowGroups.length > 0 && nowGroups.every((g) => g.kind === 'acp');
  const head =
    nowGroups.length === 0
      ? `<div class="status ok"><strong>Sin alertas ni ACP</strong><span class="muted">para ${esc(m.momentLabel)}</span></div>`
      : nowGroups.length === 1
        ? `<div class="status lvl-${lvl}"><strong>${title(one.kind, one.level, one.event)}</strong><span class="muted">${esc(allTimes(one, m.now))}</span>${zoneLine(one.features)}</div>`
        : `<div class="status lvl-${lvl}"><strong>${nowGroups.length} avisos vigentes</strong><span class="muted">para ${esc(m.momentLabel)}</span></div>`;
  const list = (fs: WarningFeature[]) =>
    groupWarnings(fs)
      .map(
        (g) =>
          `<li>${badge(g.level, g.kind)}<span>${title(g.kind, g.level, g.event)}<br><span class="muted">${esc(allTimes(g, m.now))}</span>${zoneLine(g.features)}</span></li>`,
      )
      .join('');
  return `
  <section class="point">
    <div class="point-head">
      <h2>${esc(p.label)}${p.place ? `<span class="place">${esc(p.place)}</span>` : ''}</h2>
      ${
        p.isUser
          ? '<button class="link" type="button" data-action="change-place">Cambiar</button>'
          : '<span class="ph-acts"><button class="link" type="button" data-action="use-point">Usar como mi ubicación</button><button class="link" type="button" data-action="clear-point">Quitar</button></span>'
      }
    </div>
    ${head}
    ${onlyAcp ? `<p class="muted small sub">Sin alerta por zona para ${esc(m.momentLabel)}: el ACP es por una tormenta que ya se ve en el radar.</p>` : ''}
    ${m.tab === 'inicio' ? '' : (m.radarHtml ?? '')}
    ${nowGroups.length > 1 ? `<ul class="mini">${list(p.now)}</ul>` : ''}
    ${p.later.length ? `<h3>Más adelante en este lugar</h3><ul class="mini">${list(p.later)}</ul>` : ''}
  </section>`;
}

function sourceLine(s: SourceStatus, now: number) {
  const state = s.ok ? 'ok' : 'err';
  const what =
    s.id === 'webmet-radar'
      ? `${s.items} ${s.items === 1 ? 'radar' : 'radares'}`
      : s.id === 'goes-glm'
        ? `${s.items} archivos del satélite (uno cada 20 s)`
        : `${s.items} ${s.items === 1 ? 'aviso publicado' : 'avisos publicados'}`;
  const note = s.id === 'webmet-radar' && s.note ? `<br><span class="muted">${esc(s.note)}</span>` : '';
  const detail = s.ok
    ? `actualizado ${relativeAgo(s.lastSuccess, now)} · ${what}${note}`
    : `error: ${esc(s.error ?? 'desconocido')}${s.lastSuccess ? ` · último dato ${relativeAgo(s.lastSuccess, now)}` : ''}`;
  return `<li class="src ${state}"><span class="dot"></span><span><strong>${esc(s.label)}</strong><br><span class="muted">${detail}</span></span></li>`;
}

function acpTab(m: PanelModel) {
  // Severas primero, después el más nuevo arriba.
  const acp = groupWarnings(m.acpNow).sort(
    (a, b) =>
      (acpType(b.event) === 'severas' ? 1 : 0) - (acpType(a.event) === 'severas' ? 1 : 0) ||
      Date.parse(b.features[0].properties.sent) - Date.parse(a.features[0].properties.sent),
  );
  const src = m.data?.sources.find((s) => s.id === 'smn-acp');
  return `
  ${secRow(
    'Avisos a corto plazo',
    '<p><strong>ACP:</strong> tormentas que el SMN ya ve en el radar, con la zona por donde pueden pasar. Duran 1 a 2 horas.</p><p><strong>Fuertes</strong> (rojo) y <strong>severas</strong> (violeta): las severas pueden traer granizo grande, ráfagas muy fuertes o mucha lluvia en poco tiempo.</p>',
    'mostrarAcp',
    m.showAcp,
  )}
  ${acp.length ? acp.map((g) => acpCard(g, m)).join('') : `<p class="empty-msg muted">${esc(src?.note ?? 'No hay ACP vigentes. Cuando el SMN vea en el radar una tormenta fuerte o severa, aparece acá.')}</p>`}`;
}

function alertTab(m: PanelModel) {
  const alerts = groupWarnings(m.visible.filter((f) => f.properties.kind !== 'acp')).sort(
    (a, b) => LEVEL_ORDER[b.level] - LEVEL_ORDER[a.level] || (a.onset ? Date.parse(a.onset) : 0) - (b.onset ? Date.parse(b.onset) : 0) || a.event.localeCompare(b.event),
  );
  const chips =
    m.times.length > 1
      ? `<nav class="times" aria-label="Momento a mostrar"><button type="button" class="tchip all" data-t="todos" aria-pressed="${m.allDays}" title="Todas las alertas de todos los días juntas en el mapa">Todos los días<span class="n">${m.allDaysCount}</span></button>${m.times
          .map((o) => `<button type="button" class="tchip" data-t="${o.t ?? ''}" aria-pressed="${!m.allDays && m.day === null && o.t === m.time}">${esc(o.label)}<span class="n">${o.count}</span></button>`)
          .join('')}</nav>`
      : '';
  // Por día, como el mapa del SMN: todo lo que toca ese día, de 00:00 a 24:00.
  const days = m.days.length
    ? `<nav class="times days" aria-label="Alertas por día"><span class="times-k">Por día</span>${m.days
        .map((o) => `<button type="button" class="tchip day" data-t="dia:${o.t}" aria-pressed="${m.day === o.t}">${esc(o.label)}<span class="n">${o.count}</span></button>`)
        .join('')}</nav>`
    : '';
  const next = m.times.find((o) => o.t !== null && o.count > 0);
  // Hora de la última emisión del SMN: sirve para comparar con su app o su web ("SAT actualizado a las…").
  const sent = Math.max(...(m.data?.data.features ?? []).filter((f) => f.properties.kind !== 'acp').map((f) => Date.parse(f.properties.sent)).filter(Number.isFinite));
  const issued = Number.isFinite(sent) ? ` Emitido ${whenWord(sent, m.now)}.` : '';
  const dayLabel = m.day !== null ? m.days.find((d) => d.t === m.day)?.label : null;
  const incompleto = m.data?.sources.map((s) => s.incompleto).find(Boolean) ?? null;
  return `
  ${chips}
  ${days}
  ${secRow(
    `Pronóstico por zonas${esc(issued.replace(/\.$/, '').replace(' Emitido', ' · emitido'))}`,
    `<p><strong>Alertas:</strong> pronóstico del SMN para las próximas horas o días, por zonas. <strong>Amarilla</strong>: fenómeno que puede causar daños o molestias. <strong>Naranja</strong>: puede ser peligroso. <strong>Roja</strong>: excepcional, muy peligroso.</p><p>Arriba elegís el momento o el día. ${
      dayLabel || m.allDays ? 'Donde se pisan dos alertas se ve el nivel más alto; cada tarjeta dice el horario de cada zona.' : ''
    }</p>`,
    'mostrarAlertas',
    m.showAlerts,
  )}
  ${dayLabel ? `<p class="muted small alldays-note">${esc(dayLabel)} completo, de 00:00 a 24:00.</p>` : ''}
  ${m.allDays ? '<p class="muted small alldays-note">Todos los días juntos.</p>' : ''}
  ${
    incompleto
      ? /Se completó/.test(incompleto) && m.respaldoOn
        ? `<div class="gap-note small"><span class="ot"><span><strong>Emisión del SMN con error</strong> · completada con la anterior (↺)</span>${infoBtn('p-gap', 'el error')}</span>${infoText(
            'p-gap',
            `Un grupo de alertas salió con los datos de otro. Nubento completó esas zonas con la emisión anterior: aparecen con ↺. Ante la duda, mirá <a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">smn.gob.ar/alertas</a>.<br><span class="muted">Detalle: ${esc(incompleto)}</span>`,
          )}</div>`
        : `<div class="gap-note bad small"><span class="ot"><span><strong>Hoy los datos abiertos del SMN vienen incompletos:</strong> pueden faltar zonas. Mirá <a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">smn.gob.ar/alertas</a>.</span>${infoBtn('p-gap', 'el error')}</span>${infoText(
            'p-gap',
            `Un grupo de alertas salió con los datos de otro (error del SMN, no de Nubento), sobre todo en Cuyo y la Patagonia.<br><span class="muted">Detalle: ${esc(incompleto)}</span>`,
          )}</div>`
      : `<div class="gap-note small"><span class="ot"><span>Datos abiertos del SMN: pueden no estar todas las zonas.</span>${infoBtn('p-gap', 'los datos abiertos')}</span>${infoText(
          'p-gap',
          'El mapa oficial del SMN a veces muestra zonas en alerta que no están en los datos abiertos que publica (tampoco publica alertas por viento). Ante la duda, mirá <a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">smn.gob.ar/alertas</a>.',
        )}</div>`
  }
  ${
    alerts.length
      ? alerts.map((g) => alertCard(g, m)).join('')
      : `<p class="empty-msg muted">No hay alertas para ${esc(m.momentLabel)}.${next ? ` La próxima empieza ${esc(next.label.toLowerCase())}: tocala arriba.` : ''}</p>`
  }`;
}

/** Consejos y mini tutorial de los botones (al final de Inicio, cerrado). */
const TIPS = `<details class="tips">
  <summary>💡 Consejos y cómo usar Nubento</summary>
  <h4>Para que ande mejor</h4>
  <ul>
    <li><b>En el celu, probá el «modo escritorio»</b> del navegador (menú ⋮ → «Sitio de escritorio»): se ve más mapa y más detalle.</li>
    <li><b>Instalala</b>: menú del navegador → «Agregar a pantalla de inicio». Abre más rápido y en iPhone es la única forma de recibir avisos.</li>
    <li>Con internet lento, dejá un solo producto del radar y no uses la pantalla dividida.</li>
    <li>Activá los avisos con la <b>campanita 🔔</b> para que te llegue lo de tu zona.</li>
  </ul>
  <h4>Los botones</h4>
  <ul>
    <li><b>🔍 Lupa</b>: ver cualquier localidad sin cambiar tu ubicación. También podés tocar el mapa.</li>
    <li><b>🔔 Campanita</b>: avisos al celu (tormentas cerca, rayos, ACP y alertas). <b>Ajustes</b> (las barritas): tema, mapa y la bienvenida.</li>
    <li><b>▶ Play y la barra de tiempo</b>: animan el radar; arrastrá la barra para ir para atrás.</li>
    <li><b>Radar / Satélite / Rayos / Densidad</b>: prendé o apagá cada capa con un toque.</li>
    <li><b>Productos del radar</b> (Z máx, Z 0,5°, Velocidad, ZDR, granizo…): tocá uno para verlo; tocá la miniatura para elegir otro.</li>
    <li><b>Mejor resolución del radar</b>: en el botón de opciones del radar (el primero de la fila de capas) prendé <b>Hi-Res</b> y apagá el <b>Suavizado</b> para ver los píxeles reales. Ahí también está la <b>Pantalla dividida</b> (2 o 4 productos a la vez), el alcance y la opacidad.</li>
    <li><b>Inicio / ACP / Alertas</b>: pronóstico simple, avisos a muy corto plazo y alertas del SMN. Tocá cada fila para ver más.</li>
    <li><b>Cambiar</b> (al lado de Tu ubicación): fija tu lugar para los avisos.</li>
  </ul>
</details>`;

function inicioTab(m: PanelModel) {
  if (!m.point) return `<p class="empty-msg muted">Elegí tu ubicación (o tocá el mapa) para ver el pronóstico de tormentas y la temperatura de los próximos días.</p>${TIPS}`;
  const acp = groupWarnings(m.acpNow).length;
  const hint = acp ? `<button type="button" class="mh-acp" data-tab="acp">Hay ${acp} ${acp === 1 ? 'ACP vigente' : 'ACP vigentes'} en el país: ver</button>` : '';
  return `${hint}${m.inicioHtml ?? ''}${m.radarHtml ?? ''}${TIPS}`;
}

export function renderPanel(m: PanelModel): string {
  if (!m.data) {
    return `${pointCard(m)}<p class="muted pad">${m.error ? `No se pudieron cargar los avisos: ${esc(m.error)}` : 'Cargando avisos del SMN…'}</p>`;
  }
  const sources = [...m.data.sources, ...(m.extraSources ?? [])];
  const bad = sources.filter((s) => !s.ok).length;
  return `
  ${pointCard(m)}
  <section class="wsec" role="tabpanel">${m.tab === 'inicio' ? inicioTab(m) : m.tab === 'acp' ? acpTab(m) : alertTab(m)}</section>
  <details class="sources" id="sources">
    <summary>Fuentes y licencia <span class="muted">· ${bad ? `${bad} con error` : 'todo al día'}</span></summary>
    <ul>${sources.map((s) => sourceLine(s, m.now)).join('')}</ul>
    <p class="muted small">Avisos oficiales del Servicio Meteorológico Nacional (SMN), licencia CC BY 4.0. Nubento muestra la información oficial sin modificarla y no la reemplaza: ante una emergencia, seguí las indicaciones de las autoridades.</p>
    ${m.extraSources?.some((s) => s.id === 'goes-glm') ? '<p class="muted small">Rayos: GOES-19 GLM, NOAA (datos abiertos, dominio público), leídos con h5wasm (NIST). El satélite detecta el destello de todos los rayos, entre nubes y a tierra; no mide su polaridad.</p>' : ''}
    ${m.extraSources?.some((s) => s.id === 'webmet-radar') ? '<p class="muted small">Radar: imágenes de WebMet (Observatorio Hidro-Meteorológico de Córdoba) a partir de los radares del SINARAME. Muestran reflectividad observada, no lluvia medida ni pronóstico. Para el granizo por tormenta se usan además las isotermas del modelo GFS de NOAA (datos abiertos, dominio público).</p>' : ''}
  </details>
  ${m.error ? `<p class="warn small">Última actualización falló: ${esc(m.error)}. Se muestran los datos anteriores.</p>` : ''}`;
}
