/** Render del panel/bottom-sheet. Plantillas simples con escape: sin framework. */
import type { SourceStatus, WarningFeature, WarningLevel, WarningsResponse } from '../../shared/warnings.ts';
import { LEVEL_LABEL, acpType, endMs, formatAreaDesc, groupWarnings, inText, maxLevel, relativeAgo, sentenceCase, whenWord, type WarningGroup } from '../warnings/logic.ts';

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

export interface PanelModel {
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
  /** Si los ACP y las alertas se dibujan en el mapa (interruptores del panel). */
  showAcp: boolean;
  showAlerts: boolean;
  /** ACP superpuestos con otro más nuevo. */
  olderAcp: Set<string>;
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

const CABA = 'Ciudad Autónoma de Buenos Aires';
const listJoin = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** Nombres de zona sin repetir (el SMN publica a veces el mismo polígono en dos archivos). */
function zoneNames(fs: WarningFeature[]): string[] {
  return [...new Set(fs.map((f) => f.properties.areaName).filter(Boolean))];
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
  '<p class="muted small">El SMN publica solo el polígono de cada zona: los nombres los estima Nubento cruzándolo con los límites de departamentos del IGN.</p>';

const FIXED_NOTE =
  '<p class="muted small">Hora corregida por Nubento: el SMN publica la hora de los ACP en UTC aunque diga "-03:00".</p>';

function acpCard(g: WarningGroup, m: PanelModel) {
  const sel = m.selectedKey === g.key;
  const type = acpType(g.event);
  const p = g.features[0].properties;
  const areas = formatAreaDesc(p.areaDesc);
  const older = g.features.every((f) => m.olderAcp.has(f.properties.id));
  const end = g.expires ? endMs(g.expires) : null;
  return `
  <article class="card acp acp-${type}${sel ? ' selected' : ''}${older ? ' older' : ''}" data-group="${esc(g.key)}">
    <button class="card-main" type="button" data-action="focus" aria-pressed="${sel}">
      <span class="card-top"><span class="tag tag-${type}">ACP</span><strong>${esc(sentenceCase(g.event))}</strong>
        ${end ? `<span class="left">vence ${inText(end, m.now)}</span>` : ''}</span>
      <span class="where">${areas.length ? areas.map(esc).join('<br>') : esc(provinceSummary(g.features))}</span>
      <span class="muted">${timeText(g, m.now)}</span>
      ${older ? '<span class="note">Hay un ACP más nuevo encima de esta zona: este es el anterior y sigue vigente hasta vencer.</span>' : ''}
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

function alertCard(g: WarningGroup, m: PanelModel) {
  const names = zoneNames(g.features);
  const n = names.length || g.features.length;
  const provs = provinceSummary(g.features);
  const estimated = g.features.some((f) => f.properties.areaNameSource === 'estimado');
  const sel = m.selectedKey === g.key;
  return `
  <article class="card lvl-${g.level}${sel ? ' selected' : ''}" data-group="${esc(g.key)}">
    <button class="card-main" type="button" data-action="focus" aria-pressed="${sel}">
      <span class="card-top"><span class="tag tag-${g.level}">${esc(LEVEL_LABEL[g.level])}</span><strong>${esc(sentenceCase(g.event))}</strong></span>
      ${provs ? `<span class="where">${esc(provs)}</span>` : ''}
      <span class="muted">${esc(timeText(g, m.now))} · ${n} ${n === 1 ? 'zona' : 'zonas'}</span>
    </button>
    <details>
      <summary>Zonas y detalle oficial</summary>
      ${names.length ? `<ul class="zones">${names.map((z) => `<li>${esc(z)}</li>`).join('')}</ul>${estimated ? ESTIMADO_NOTE : ''}` : ''}
      <p>${esc(g.description)}</p>
      ${g.instruction ? `<p class="instr"><strong>Qué hacer:</strong> ${esc(g.instruction)}</p>` : ''}
      ${g.web ? `<p><a href="${esc(g.web)}" target="_blank" rel="noopener">Ver en smn.gob.ar</a></p>` : ''}
    </details>
  </article>`;
}

const groupCard = (g: WarningGroup, m: PanelModel) => (g.kind === 'acp' ? acpCard(g, m) : alertCard(g, m));

/** Encabezado de sección con el interruptor "En el mapa". */
function secHead(h: string, pref: 'mostrarAcp' | 'mostrarAlertas', on: boolean) {
  return `<div class="sec-head">${h}<label class="msw"><span>En el mapa</span>
    <input type="checkbox" class="switch sm" data-pref="${pref}" ${on ? 'checked' : ''} aria-label="Mostrar en el mapa"></label></div>`;
}

function zoneLine(fs: WarningFeature[]) {
  const z = zoneNames(fs)[0];
  return z ? `<span class="zone-of muted">Zona: ${esc(z)}</span>` : '';
}

function pointCard(m: PanelModel) {
  if (!m.point) {
    return `
    <section class="point empty">
      <button class="primary" type="button" data-action="locate" ${m.locating ? 'disabled' : ''}>
        ${m.locating ? 'Buscando tu ubicación…' : 'Ver avisos en mi ubicación'}
      </button>
      <p class="muted">o tocá cualquier lugar del mapa.</p>
    </section>`;
  }
  const p = m.point;
  const lvl = maxLevel(p.now);
  // Un mismo aviso puede venir en varios polígonos superpuestos: se cuentan avisos, no polígonos.
  const nowGroups = groupWarnings(p.now);
  const one = nowGroups[0];
  const head =
    nowGroups.length === 0
      ? `<div class="status ok"><strong>Sin alertas ni ACP</strong><span class="muted">para ${esc(m.momentLabel)}</span></div>`
      : nowGroups.length === 1
        ? `<div class="status lvl-${lvl}"><strong>${title(one.kind, one.level, one.event)}</strong><span class="muted">${esc(timeText(one, m.now))}</span>${zoneLine(one.features)}</div>`
        : `<div class="status lvl-${lvl}"><strong>${nowGroups.length} avisos vigentes</strong><span class="muted">para ${esc(m.momentLabel)}</span></div>`;
  const list = (fs: WarningFeature[]) =>
    groupWarnings(fs)
      .map(
        (g) =>
          `<li>${badge(g.level, g.kind)}<span>${title(g.kind, g.level, g.event)}<br><span class="muted">${esc(timeText(g, m.now))}</span>${zoneLine(g.features)}</span></li>`,
      )
      .join('');
  return `
  <section class="point">
    <div class="point-head">
      <h2>${esc(p.label)}${p.place ? `<span class="place">${esc(p.place)}</span>` : ''}</h2>
      ${p.isUser ? '' : '<button class="link" type="button" data-action="clear-point">Quitar</button>'}
    </div>
    ${head}
    ${m.radarHtml ?? ''}
    ${nowGroups.length > 1 ? `<ul class="mini">${list(p.now)}</ul>` : ''}
    ${p.later.length ? `<h3>Más adelante en este lugar</h3><ul class="mini">${list(p.later)}</ul>` : ''}
  </section>`;
}

function sourceLine(s: SourceStatus, now: number) {
  const state = s.ok ? 'ok' : 'err';
  const what = s.id === 'webmet-radar' ? `${s.items} ${s.items === 1 ? 'radar' : 'radares'}` : `${s.items} ${s.items === 1 ? 'aviso publicado' : 'avisos publicados'}`;
  const note = s.id === 'webmet-radar' && s.note ? `<br><span class="muted">${esc(s.note)}</span>` : '';
  const detail = s.ok
    ? `actualizado ${relativeAgo(s.lastSuccess, now)} · ${what}${note}`
    : `error: ${esc(s.error ?? 'desconocido')}${s.lastSuccess ? ` · último dato ${relativeAgo(s.lastSuccess, now)}` : ''}`;
  return `<li class="src ${state}"><span class="dot"></span><span><strong>${esc(s.label)}</strong><br><span class="muted">${detail}</span></span></li>`;
}

export function renderPanel(m: PanelModel): string {
  if (!m.data) {
    return `${pointCard(m)}<p class="muted pad">${m.error ? `No se pudieron cargar los avisos: ${esc(m.error)}` : 'Cargando avisos del SMN…'}</p>`;
  }
  const groups = groupWarnings(m.visible);
  const acp = groups.filter((g) => g.kind === 'acp');
  const alerts = groups.filter((g) => g.kind !== 'acp');
  const acpSrc = m.data.sources.find((s) => s.id === 'smn-acp');

  return `
  ${pointCard(m)}
  <section class="wsec">
    ${secHead('<h2>Avisos a muy corto plazo <span class="muted">· ACP</span></h2>', 'mostrarAcp', m.showAcp)}
    <p class="sec-help muted">Tormentas que el SMN ya está viendo en el radar. Duran 1 a 2 horas.</p>
    ${
      acp.length
        ? acp.map((g) => groupCard(g, m)).join('')
        : `<p class="muted">${esc(acpSrc?.note ?? 'No hay ACP vigentes para ' + m.momentLabel + '.')}</p>`
    }
  </section>
  <section class="wsec">
    ${secHead(`<h2>Alertas <span class="muted">· ${esc(m.momentLabel)}</span></h2>`, 'mostrarAlertas', m.showAlerts)}
    <p class="sec-help muted">Pronóstico del SMN por zonas, para las próximas horas y días.</p>
    ${alerts.length ? alerts.map((g) => groupCard(g, m)).join('') : `<p class="muted">No hay alertas vigentes para ${esc(m.momentLabel)}.</p>`}
  </section>
  <section class="sources" id="sources">
    <h2>Fuentes</h2>
    <ul>${[...m.data.sources, ...(m.extraSources ?? [])].map((s) => sourceLine(s, m.now)).join('')}</ul>
    <p class="muted small">Avisos oficiales del Servicio Meteorológico Nacional (SMN), licencia CC BY 4.0. Nubento muestra la información oficial sin modificarla y no la reemplaza: ante una emergencia, seguí las indicaciones de las autoridades.</p>
    ${m.extraSources?.some((s) => s.id === 'webmet-radar') ? '<p class="muted small">Radar: imágenes de WebMet (Observatorio Hidro-Meteorológico de Córdoba) a partir de los radares del SINARAME. Muestran reflectividad observada, no lluvia medida ni pronóstico.</p>' : ''}
    ${m.error ? `<p class="warn small">Última actualización falló: ${esc(m.error)}. Se muestran los datos anteriores.</p>` : ''}
  </section>`;
}
