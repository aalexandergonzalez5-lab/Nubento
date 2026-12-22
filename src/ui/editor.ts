/**
 * PRIV: la parte privada de Nubento (como la Intramet del SMN). Se entra con la clave configurada en el servidor
 * (NUBENTO_PRIV_CLAVE) y adentro están las herramientas. Por ahora: alertas a mano; más adelante, reportes.
 * Se carga solo cuando alguien lo abre: no pesa para el resto de los visitantes.
 *
 * Alertas a mano:
 *
 * Sirve para copiar a mano, mirando smn.gob.ar/alertas, las zonas que el mapa oficial muestra y que el SMN no
 * publica en sus datos abiertos (CAP). Se entra con la clave que está configurada en el servidor; lo que se
 * guarda aparece para todos marcado como "cargado a mano". Ver server/editor.ts.
 *
 * Los departamentos se eligen tocándolos en el mapa, buscándolos por nombre o agregando una provincia entera.
 */
import type { Map as MlMap, MapMouseEvent } from 'maplibre-gl';
import type { WarningLevel } from '../../shared/warnings.ts';
import { esc } from './panel.ts';
import type { Denuncia, Limitada } from '../../shared/comunidad.ts';
import { LEVEL_COLORS } from '../warnings/layers.ts';

type Nivel = Exclude<WarningLevel, 'desconocido'>;

export interface AlertaManual {
  id?: string;
  nivel: Nivel;
  fenomeno: string;
  desde: string;
  hasta: string;
  deptos: string[];
  nota: string;
  editada?: string;
}

/** Un horario de alerta oficial vigente o por venir, para copiarlo con un toque. */
export interface HorarioOficial {
  label: string;
  fenomeno: string;
  nivel: Nivel;
  desde: string;
  hasta: string;
}

export interface EditorCtx {
  map(): MlMap | undefined;
  /** Mientras se eligen departamentos, los toques en el mapa son del editor (devuelve true si lo usó). */
  setClickHook(fn: ((e: MapMouseEvent) => boolean) | null): void;
  /** Vuelve a pedir /api/warnings (después de guardar). */
  refresh(): void;
  horariosOficiales(): HorarioOficial[];
}

interface Depto {
  id: string;
  n: string;
  p: string;
}

const TOKEN_KEY = 'nb.priv';
const SRC = 'nb-ed-deptos';
const L_LINE = 'nb-ed-line';
const L_SEL = 'nb-ed-sel';
const L_SEL_LINE = 'nb-ed-sel-line';
const L_HIT = 'nb-ed-hit';
const NIVELES: [Nivel, string][] = [
  ['amarillo', 'Amarilla'],
  ['naranja', 'Naranja'],
  ['rojo', 'Roja'],
];
const FENOMENOS = ['Tormentas', 'Lluvias', 'Nevadas', 'Viento', 'Viento zonda', 'Calor extremo', 'Frío extremo'];
const HOUR = 3600_000;

// ---------- horas (siempre hora argentina, UTC−3, como el SMN) ----------
const toLocalInput = (iso: string) => new Date(Date.parse(iso) - 3 * HOUR).toISOString().slice(0, 16);
const fromLocalInput = (v: string) => (v ? new Date(`${v}:00-03:00`).toISOString() : '');
const fmt = (iso: string) => {
  const d = new Date(Date.parse(iso) - 3 * HOUR);
  const dias = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  return `${dias[d.getUTCDay()]} ${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

let ctx: EditorCtx;
let dlg: HTMLElement;
let bar: HTMLElement;
let token: string | null = sessionStorage.getItem(TOKEN_KEY);
let vista: 'entrar' | 'inicio' | 'lista' | 'editar' | 'historial' | 'comentarios' | 'comunidad' = 'entrar';
let comu: { prendida: boolean; cuentas: number; conectados: number; limitadas: Limitada[]; denuncias: Denuncia[] } | null = null;
let coms: { id: string; t: string; tipo: string; texto: string; contacto: string | null; donde: string | null }[] | null = null;

interface HistGrupo { nombre: string; emision: string; avisos: number; provincias: string[]; copiaDe?: string; respaldoDe?: string }
let historial: { leida: string; grupos: HistGrupo[] }[] | null = null;
/** "20261217093144" → "jue 17 09:31" */
const fmtEmision = (ts: string) => (ts.length >= 12 ? fmt(`${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}T${ts.slice(8, 10)}:${ts.slice(10, 12)}:00-03:00`) : ts);
let alertas: AlertaManual[] = [];
let info = { persistente: true, guardado: '', error: null as string | null };
let draft: AlertaManual | null = null;
/** Índice en `alertas` de lo que se está editando (null = nueva). */
let editIdx: number | null = null;
let msg = '';
let busy = false;
let deptos: Map<string, Depto> | null = null;
let deptosGeo: unknown = null;

// ---------- red ----------
async function api(path: string, init: RequestInit = {}) {
  const r = await fetch(`/api/priv/${path}`, {
    ...init,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.body ? { 'content-type': 'application/json' } : {}) },
  });
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : {};
  if (r.status === 401 && path !== 'entrar') {
    salir('La sesión venció: volvé a entrar.');
    throw new Error('sesión');
  }
  if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
  return j;
}

function salir(m = '') {
  token = null;
  sessionStorage.removeItem(TOKEN_KEY);
  vista = 'entrar';
  msg = m;
  draft = null;
  pickMode(false);
  render();
}

async function cargar() {
  const j = await api('alertas');
  alertas = j.alertas;
  info = { persistente: j.persistente, guardado: j.guardado, error: j.error };
}

async function cargarDeptos() {
  if (deptos) return;
  const fc = (await api('deptos')) as { features: { properties: Depto }[] };
  deptosGeo = fc;
  deptos = new Map(fc.features.map((f) => [f.properties.id, f.properties]));
}

// ---------- vistas ----------
function nivelTag(n: Nivel) {
  return `<span class="tag tag-${n}">${esc(NIVELES.find((x) => x[0] === n)![1])}</span>`;
}

function resumenDeptos(ids: string[]) {
  if (!deptos) return `${ids.length} departamentos`;
  const c = new Map<string, number>();
  for (const id of ids) {
    const p = deptos.get(id)?.p ?? '?';
    c.set(p, (c.get(p) ?? 0) + 1);
  }
  return [...c.entries()].map(([p, n]) => `${p} (${n})`).join(', ');
}

function estadoDe(a: AlertaManual) {
  const now = Date.now();
  if (Date.parse(a.hasta) <= now) return '<span class="ed-st off">vencida</span>';
  if (Date.parse(a.desde) > now) return '<span class="ed-st">por empezar</span>';
  return '<span class="ed-st on">vigente</span>';
}

function vistaEntrar() {
  return `
    <p class="muted small">Acceso privado de Nubento.</p>
    <form class="ed-form" data-ed="entrar">
      <label class="ed-f"><span>Clave</span><input type="password" name="clave" autocomplete="current-password" autocapitalize="off" spellcheck="false" required minlength="8"></label>
      <button class="primary" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Entrando…' : 'Entrar'}</button>
    </form>`;
}

/** Pantalla principal de PRIV: las herramientas. */
function vistaInicio() {
  const vigentes = alertas.filter((a) => Date.parse(a.hasta) > Date.now()).length;
  return `
    <div class="priv-tools">
      <button type="button" class="priv-tool" data-ed="ir-alertas">
        <strong>✎ Alertas a mano</strong>
        <span class="muted">Copiar del mapa del SMN las zonas que no publica en sus datos abiertos.${vigentes ? ` ${vigentes} cargada${vigentes > 1 ? 's' : ''} sin vencer.` : ''}</span>
      </button>
      <button type="button" class="priv-tool" data-ed="ir-historial">
        <strong>↺ Historial de emisiones del SMN</strong>
        <span class="muted">Qué publicó el SMN en cada emisión y si algún grupo vino roto (copia de otro).</span>
      </button>
      <button type="button" class="priv-tool" data-ed="ir-comentarios">
        <strong>💬 Comentarios de la gente</strong>
        <span class="muted">Errores e ideas que mandan desde la app (caja de comentarios).</span>
      </button>
      <button type="button" class="priv-tool" data-ed="ir-comunidad">
        <strong>🛡️ Comunidad: denuncias</strong>
        <span class="muted">Mensajes y cuentas que denunció la gente: borrar, sacar la foto o suspender.</span>
      </button>
    </div>
    <button type="button" class="link" data-ed="salir">Salir de PRIV</button>`;
}

const TIPO_TXT: Record<string, string> = { error: '🐞 Error', idea: '💡 Idea', otro: '💬 Otro' };
function vistaComentarios() {
  if (!coms) return '<p class="muted">Cargando…</p>';
  if (!coms.length) return '<p class="muted">Todavía no hay comentarios.</p>';
  return `<p class="muted small">${coms.length} comentario${coms.length > 1 ? 's' : ''}, del más nuevo al más viejo.</p>
    <ul class="priv-coms">${coms
      .map(
        (c) => `<li><div class="pc-h"><b>${TIPO_TXT[c.tipo] ?? esc(c.tipo)}</b><span class="muted small">${esc(fmt(c.t))}${c.donde ? ` · ${esc(c.donde)}` : ''}</span></div>
        <p>${esc(c.texto)}</p>${c.contacto ? `<p class="muted small">Contacto: ${esc(c.contacto)}</p>` : ''}
        <button type="button" class="link" data-ed="borrar-com" data-id="${esc(c.id)}">Borrar</button></li>`,
      )
      .join('')}</ul>`;
}

function vistaComunidad() {
  if (!comu) return '<p class="muted">Cargando…</p>';
  const b = (a: string, t: string, id: number) => `<button type="button" class="link" data-ed="comu" data-a="${a}" data-id="${id}">${t}</button>`;
  return `<p class="muted small">${comu.prendida ? `${comu.cuentas} cuenta${comu.cuentas === 1 ? '' : 's'}, ${comu.conectados} conectada${comu.conectados === 1 ? '' : 's'} ahora.` : 'La comunidad está apagada: se prende en el servidor con deploy/correo.sh.'}</p>
    ${comu.denuncias.length ? '' : '<p class="muted">No hay denuncias.</p>'}<ul class="priv-coms">${comu.denuncias
      .map(
        (d) => `<li><div class="pc-h">${d.img ? `<img src="${esc(d.img)}" alt="Foto de la cuenta" width="48" height="48" style="border-radius:50%">` : ''}<b>${esc(d.contra.nombre)}</b><span class="muted small">${esc(d.motivo)} · ${esc(fmt(new Date(d.t).toISOString()))} · la denunciaron ${d.total} persona${d.total === 1 ? '' : 's'}${d.contra.suspendido ? ' · SUSPENDIDA' : ''}${d.contra.existe ? '' : ' · borró su cuenta'}</span></div>
        ${d.txt ? `<p>${esc(d.txt)}</p>` : '<p class="muted small">Denunció el perfil, no un mensaje.</p>'}
        ${d.mid && d.contra.existe ? b('mensaje', 'Borrar mensaje', d.id) : ''} ${d.img ? b('foto', 'Sacar foto', d.id) : ''} ${d.contra.suspendido ? b('perdonar', 'Levantar suspensión', d.id) : b('suspender', 'Suspender cuenta', d.id)} ${b('cerrar', 'Descartar denuncia', d.id)}</li>`,
      )
      .join('')}</ul>${comu.limitadas.length ? `<h3 class="sec">No pueden escribir (10 mensajes frenados)</h3><ul class="priv-coms">${comu.limitadas.map((x) => `<li><div class="pc-h"><b>${esc(x.nombre)}</b><span class="muted small">desde ${esc(fmt(new Date(x.t).toISOString()))}</span></div><button type="button" class="link" data-ed="comu" data-a="habilitar" data-uid="${esc(x.id)}">Volver a habilitar</button></li>`).join('')}</ul>` : ''}`;
}

function vistaHistorial() {
  if (!historial) return '<p class="muted">Cargando…</p>';
  if (!historial.length)
    return `<p class="empty-msg">Todavía no hay emisiones anotadas: se anotan desde que el servidor arranca.${info.persistente ? '' : ' Sin NUBENTO_GH_TOKEN se borran cuando Render duerme la web.'}</p>
      <button type="button" class="link" data-ed="inicio">← Volver a PRIV</button>`;
  const items = [...historial]
    .reverse()
    .map(
      (h) => `<article class="card ed-card"><div class="ed-card-in">
        <span class="muted small">Leída ${esc(fmt(h.leida))}</span>
        ${h.grupos
          .map(
            (g) => `<div class="hist-g${g.copiaDe ? ' roto' : ''}"><strong>${esc(g.nombre.replace(/_/g, ' '))}</strong>
              <span class="muted small">emisión ${esc(fmtEmision(g.emision))} · ${g.avisos} avisos</span>
              ${g.copiaDe ? `<span class="ed-st off">copia de ${esc(g.copiaDe.replace(/_/g, ' '))}</span>` : ''}
              ${g.respaldoDe ? `<span class="ed-st on">completado con ${esc(fmtEmision(g.respaldoDe))}</span>` : ''}
              <span class="small">${esc(g.provincias.join(', ') || '—')}</span></div>`,
          )
          .join('')}
      </div></article>`,
    )
    .join('');
  return `<p class="muted small">Cada vez que el SMN publica, el servidor anota qué grupos de archivos vinieron, cuántos avisos y qué provincias tocan. «Copia de»: ese grupo vino con los datos de otro (error del SMN).</p>
    <div class="ed-list">${items}</div>
    <button type="button" class="link" data-ed="inicio">← Volver a PRIV</button>`;
}

function vistaLista() {
  const items = alertas
    .map(
      (a, i) => `
      <article class="card lvl-${a.nivel} ed-card">
        <div class="ed-card-in">
          <span class="card-top">${nivelTag(a.nivel)}<strong>${esc(a.fenomeno)}</strong>${estadoDe(a)}</span>
          <span class="where">${esc(resumenDeptos(a.deptos))}</span>
          <span class="muted">${esc(fmt(a.desde))} → ${esc(fmt(a.hasta))}</span>
          ${a.nota ? `<span class="muted small">${esc(a.nota)}</span>` : ''}
          <span class="ed-acts">
            <button type="button" class="chipbtn" data-ed="editar" data-i="${i}">Editar</button>
            <button type="button" class="chipbtn" data-ed="duplicar" data-i="${i}">Duplicar</button>
            <button type="button" class="chipbtn danger" data-ed="borrar" data-i="${i}">Borrar</button>
          </span>
        </div>
      </article>`,
    )
    .join('');
  const vencidas = alertas.filter((a) => Date.parse(a.hasta) <= Date.now()).length;
  return `
    ${!info.persistente ? `<p class="gap-note small"><strong>Ojo:</strong> se guarda en un ${esc(info.guardado)}. Para que no se borre, configurá NUBENTO_GH_TOKEN en Render (ver README).</p>` : ''}
    ${info.error ? `<p class="gap-note small">No se pudo leer lo guardado: ${esc(info.error)}</p>` : ''}
    <button type="button" class="primary" data-ed="nueva">+ Nueva alerta a mano</button>
    <div class="ed-list">${items || '<p class="empty-msg">Todavía no cargaste ninguna.</p>'}</div>
    ${vencidas ? `<button type="button" class="chipbtn" data-ed="limpiar">Borrar las ${vencidas} vencidas</button>` : ''}
    <p class="muted small">Se guarda en: ${esc(info.guardado)}.</p>
    <button type="button" class="link" data-ed="inicio">← Volver a PRIV</button>`;
}

function vistaEditar() {
  const d = draft!;
  const horarios = ctx.horariosOficiales();
  const sel = [...d.deptos];
  const porProv = new Map<string, Depto[]>();
  for (const id of sel) {
    const x = deptos?.get(id);
    if (!x) continue;
    porProv.set(x.p, [...(porProv.get(x.p) ?? []), x]);
  }
  const provincias = deptos ? [...new Set([...deptos.values()].map((x) => x.p))].sort((a, b) => a.localeCompare(b, 'es')) : [];
  const elegidos = [...porProv.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'es'))
    .map(
      ([p, ds]) => `<div class="ed-prov"><strong>${esc(p)}</strong> <span class="muted">(${ds.length})</span>
        <button type="button" class="link small" data-ed="quitar-prov" data-p="${esc(p)}">quitar</button>
        <div class="ed-chips">${ds
          .sort((a, b) => a.n.localeCompare(b.n, 'es'))
          .map((x) => `<button type="button" class="ed-chip" data-ed="quitar" data-id="${esc(x.id)}" aria-label="Quitar ${esc(x.n)}">${esc(x.n)} ×</button>`)
          .join('')}</div></div>`,
    )
    .join('');
  return `
    <form class="ed-form" data-ed="guardar">
      ${
        horarios.length
          ? `<label class="ed-f"><span>Copiar de una alerta oficial <span class="muted">(fenómeno, nivel y horario)</span></span>
        <select data-ed="copiar"><option value="">—</option>${horarios.map((h, i) => `<option value="${i}">${esc(h.label)}</option>`).join('')}</select></label>`
          : ''
      }
      <div class="ed-f"><span>Nivel</span><div class="seg" role="group">${NIVELES.map(
        ([v, l]) => `<button type="button" data-ed="nivel" value="${v}" aria-pressed="${d.nivel === v}">${l}</button>`,
      ).join('')}</div></div>
      <label class="ed-f"><span>Fenómeno <span class="muted">(igual que el SMN, así se junta con su alerta)</span></span>
        <input name="fenomeno" list="ed-fen" value="${esc(d.fenomeno)}" required maxlength="40">
        <datalist id="ed-fen">${FENOMENOS.map((f) => `<option value="${f}">`).join('')}</datalist></label>
      <div class="ed-row">
        <label class="ed-f"><span>Desde <span class="muted">(hora arg.)</span></span><input type="datetime-local" name="desde" value="${toLocalInput(d.desde)}" required></label>
        <label class="ed-f"><span>Hasta</span><input type="datetime-local" name="hasta" value="${toLocalInput(d.hasta)}" required></label>
      </div>
      <div class="ed-f"><span>Departamentos <span class="muted">(${sel.length})</span></span>
        <button type="button" class="primary ed-pick" data-ed="mapa">Elegir tocando el mapa</button>
        <div class="ed-row">
          <input data-ed="buscar" list="ed-dl" placeholder="Buscar departamento…" autocomplete="off">
          <datalist id="ed-dl">${deptos ? [...deptos.values()].map((x) => `<option value="${esc(`${x.n} — ${x.p}`)}">`).join('') : ''}</datalist>
        </div>
        <div class="ed-row">
          <select data-ed="prov"><option value="">Agregar provincia entera…</option>${provincias.map((p) => `<option>${esc(p)}</option>`).join('')}</select>
        </div>
        ${elegidos || '<p class="muted small">Ninguno todavía.</p>'}
      </div>
      <label class="ed-f"><span>Nota <span class="muted">(opcional, se muestra en la tarjeta)</span></span>
        <input name="nota" value="${esc(d.nota)}" maxlength="300" placeholder="Ej.: copiado de smn.gob.ar/alertas"></label>
      <div class="ed-row">
        <button class="primary" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" class="chipbtn" data-ed="cancelar">Cancelar</button>
      </div>
    </form>`;
}

function render() {
  if (!dlg) return;
  const titulo =
    vista === 'editar' ? (editIdx === null ? 'Nueva alerta a mano' : 'Editar alerta') : vista === 'lista' ? 'Alertas a mano' : vista === 'historial' ? 'Historial de emisiones' : vista === 'comentarios' ? 'Comentarios' : vista === 'comunidad' ? 'Comunidad' : 'PRIV';
  const body =
    vista === 'entrar' ? vistaEntrar() : vista === 'inicio' ? vistaInicio() : vista === 'lista' ? vistaLista() : vista === 'historial' ? vistaHistorial() : vista === 'comentarios' ? vistaComentarios() : vista === 'comunidad' ? vistaComunidad() : vistaEditar();
  const scroll = dlg.querySelector('.sheet')?.scrollTop ?? 0;
  dlg.innerHTML = `
    <div class="sheet ed-sheet" role="document">
      <div class="sheet-head"><h2>${titulo}</h2><button type="button" class="link" data-ed="cerrar">Cerrar</button></div>
      ${msg ? `<p class="ed-msg" role="status">${esc(msg)}</p>` : ''}
      ${body}
    </div>`;
  dlg.querySelector('.sheet')!.scrollTop = scroll;
  if (!bar.hidden) renderBar();
}

// ---------- elegir en el mapa ----------
function ensureLayers(m: MlMap) {
  if (!m.getSource(SRC)) m.addSource(SRC, { type: 'geojson', data: deptosGeo as never });
  const c = LEVEL_COLORS[draft?.nivel ?? 'amarillo'];
  if (!m.getLayer(L_HIT)) m.addLayer({ id: L_HIT, type: 'fill', source: SRC, paint: { 'fill-color': '#000', 'fill-opacity': 0 } });
  if (!m.getLayer(L_SEL)) m.addLayer({ id: L_SEL, type: 'fill', source: SRC, paint: { 'fill-color': c.fill, 'fill-opacity': 0.5 } });
  if (!m.getLayer(L_LINE)) m.addLayer({ id: L_LINE, type: 'line', source: SRC, paint: { 'line-color': '#64748b', 'line-width': 0.7, 'line-opacity': 0.8 } });
  if (!m.getLayer(L_SEL_LINE)) m.addLayer({ id: L_SEL_LINE, type: 'line', source: SRC, paint: { 'line-color': c.line, 'line-width': 1.6 } });
  m.setPaintProperty(L_SEL, 'fill-color', c.fill);
  m.setPaintProperty(L_SEL_LINE, 'line-color', c.line);
  const f = ['in', ['get', 'id'], ['literal', draft?.deptos ?? []]] as never;
  m.setFilter(L_SEL, f);
  m.setFilter(L_SEL_LINE, f);
}

function removeLayers(m: MlMap) {
  for (const l of [L_SEL_LINE, L_LINE, L_SEL, L_HIT]) if (m.getLayer(l)) m.removeLayer(l);
  if (m.getSource(SRC)) m.removeSource(SRC);
}

function renderBar() {
  bar.innerHTML = `<span><strong>Tocá los departamentos</strong><br><span class="muted small">${draft?.deptos.length ?? 0} elegidos · tocá de nuevo para sacar</span></span>
    <button type="button" class="primary" data-ed="listo">Listo</button>`;
}

function pickMode(on: boolean) {
  const m = ctx?.map();
  bar.hidden = !on;
  dlg.hidden = on;
  // Más mapa para tocar: se esconden las referencias y el panel mientras se elige.
  document.documentElement.classList.toggle('ed-picking', on);
  if (!m) return;
  if (on) {
    ensureLayers(m);
    renderBar();
    ctx.setClickHook((e) => {
      if (!draft) return false;
      if (!m.getLayer(L_HIT)) ensureLayers(m); // el mapa base se recargó (cambio de tema)
      const hit = m.queryRenderedFeatures(e.point, { layers: [L_HIT] })[0];
      const id = hit?.properties?.id as string | undefined;
      if (id) {
        draft.deptos = draft.deptos.includes(id) ? draft.deptos.filter((x) => x !== id) : [...draft.deptos, id];
        ensureLayers(m);
        renderBar();
      }
      return true;
    });
  } else {
    ctx.setClickHook(null);
    removeLayers(m);
  }
}

// ---------- acciones ----------
function leerForm() {
  const f = dlg.querySelector<HTMLFormElement>('form[data-ed="guardar"]');
  if (!f || !draft) return;
  const fd = new FormData(f);
  draft.fenomeno = String(fd.get('fenomeno') ?? '').trim();
  draft.desde = fromLocalInput(String(fd.get('desde') ?? '')) || draft.desde;
  draft.hasta = fromLocalInput(String(fd.get('hasta') ?? '')) || draft.hasta;
  draft.nota = String(fd.get('nota') ?? '');
}

async function guardarLista(list: AlertaManual[], ok: string) {
  busy = true;
  msg = '';
  render();
  try {
    const j = await api('alertas', { method: 'PUT', body: JSON.stringify({ alertas: list }) });
    alertas = j.alertas;
    info = { persistente: j.persistente, guardado: j.guardado, error: j.error };
    msg = ok;
    vista = 'lista';
    draft = null;
    ctx.refresh();
  } catch (e) {
    if ((e as Error).message !== 'sesión') msg = (e as Error).message;
  } finally {
    busy = false;
    render();
  }
}

function nuevaDraft(): AlertaManual {
  const t = Math.floor(Date.now() / HOUR) * HOUR;
  return { nivel: 'amarillo', fenomeno: 'Tormentas', desde: new Date(t).toISOString(), hasta: new Date(t + 24 * HOUR).toISOString(), deptos: [], nota: '' };
}

async function abrirEditar(a: AlertaManual, idx: number | null) {
  draft = structuredClone(a);
  editIdx = idx;
  vista = 'editar';
  msg = deptos ? '' : 'Cargando departamentos…';
  render();
  try {
    await cargarDeptos();
    msg = '';
  } catch (e) {
    msg = (e as Error).message;
  }
  render();
}

function onClick(e: Event) {
  const t = e.target as HTMLElement;
  if (t === dlg) return cerrar();
  const b = t.closest<HTMLElement>('[data-ed]');
  if (!b || b.tagName === 'FORM' || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
  const a = b.dataset.ed;
  const i = Number(b.dataset.i);
  if (a === 'cerrar') return cerrar();
  if (a === 'salir') return salir();
  if (a === 'ir-comentarios') {
    vista = 'comentarios';
    msg = '';
    coms = null;
    render();
    void api('comentarios')
      .then((j) => (coms = j.comentarios))
      .catch((err) => {
        coms = [];
        if ((err as Error).message !== 'sesión') msg = (err as Error).message;
      })
      .finally(render);
    return;
  }
  if (a === 'ir-comunidad' || a === 'comu') {
    if (b.dataset.a === 'suspender' && !confirm('¿Suspender esta cuenta? No va a poder volver a entrar con ese correo y se borran sus mensajes del grupo.')) return;
    if (a === 'ir-comunidad') comu = null;
    vista = 'comunidad';
    msg = '';
    render();
    void api('comunidad', a === 'comu' ? { method: 'POST', body: JSON.stringify({ accion: b.dataset.a, id: Number(b.dataset.id), uid: b.dataset.uid }) } : undefined)
      .then((j) => (comu = j))
      .catch((err) => {
        comu ??= { prendida: false, cuentas: 0, conectados: 0, limitadas: [], denuncias: [] };
        if ((err as Error).message !== 'sesión') msg = (err as Error).message;
      })
      .finally(render);
    return;
  }
  if (a === 'borrar-com') {
    const id = b.dataset.id ?? '';
    if (!confirm('¿Borrar este comentario?')) return;
    void api(`comentarios?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      .then(() => (coms = (coms ?? []).filter((c) => c.id !== id)))
      .catch((err) => (msg = (err as Error).message))
      .finally(render);
    return;
  }
  if (a === 'ir-historial') {
    vista = 'historial';
    msg = '';
    historial = null;
    render();
    void api('historial')
      .then((j) => (historial = j.historial))
      .catch((err) => {
        historial = [];
        if ((err as Error).message !== 'sesión') msg = (err as Error).message;
      })
      .finally(render);
    return;
  }
  if (a === 'inicio' || a === 'ir-alertas') {
    vista = a === 'inicio' ? 'inicio' : 'lista';
    msg = '';
    return render();
  }
  if (a === 'nueva') return void abrirEditar(nuevaDraft(), null);
  if (a === 'editar') return void abrirEditar(alertas[i], i);
  if (a === 'duplicar') return void abrirEditar({ ...alertas[i], id: undefined }, null);
  if (a === 'borrar') {
    if (confirm(`¿Borrar la alerta ${alertas[i].nivel} por ${alertas[i].fenomeno}? Deja de verse para todos.`))
      void guardarLista(alertas.filter((_, j) => j !== i), 'Borrada.');
    return;
  }
  if (a === 'limpiar') return void guardarLista(alertas.filter((x) => Date.parse(x.hasta) > Date.now()), 'Listo, saqué las vencidas.');
  if (!draft) return;
  leerForm();
  if (a === 'cancelar') {
    draft = null;
    vista = 'lista';
    msg = '';
    return render();
  }
  if (a === 'nivel') draft.nivel = (b as HTMLButtonElement).value as Nivel;
  if (a === 'quitar') draft.deptos = draft.deptos.filter((x) => x !== b.dataset.id);
  if (a === 'quitar-prov') draft.deptos = draft.deptos.filter((x) => deptos?.get(x)?.p !== b.dataset.p);
  if (a === 'mapa') {
    if (!deptos) return;
    return pickMode(true);
  }
  render();
}

function onChange(e: Event) {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const a = el.dataset.ed;
  if (!draft || !a) return;
  leerForm();
  if (a === 'copiar' && el.value !== '') {
    const h = ctx.horariosOficiales()[Number(el.value)];
    if (h) Object.assign(draft, { fenomeno: h.fenomeno, nivel: h.nivel, desde: h.desde, hasta: h.hasta });
  }
  if (a === 'buscar' && deptos) {
    const v = el.value.trim();
    const x = [...deptos.values()].find((d) => `${d.n} — ${d.p}` === v);
    if (!x) return;
    if (!draft.deptos.includes(x.id)) draft.deptos.push(x.id);
  }
  if (a === 'prov' && deptos && el.value) {
    for (const d of deptos.values()) if (d.p === el.value && !draft.deptos.includes(d.id)) draft.deptos.push(d.id);
  }
  render();
}

async function onSubmit(e: Event) {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  if (f.dataset.ed === 'entrar') {
    busy = true;
    msg = '';
    render();
    try {
      const clave = String(new FormData(f).get('clave') ?? '');
      const j = await api('entrar', { method: 'POST', body: JSON.stringify({ clave }) });
      token = j.token as string;
      sessionStorage.setItem(TOKEN_KEY, token);
      await cargar();
      vista = 'inicio';
      void cargarDeptos().then(render).catch(() => {});
    } catch (err) {
      msg = (err as Error).message;
    } finally {
      busy = false;
      render();
    }
    return;
  }
  if (f.dataset.ed === 'guardar' && draft) {
    leerForm();
    if (!draft.deptos.length) {
      msg = 'Elegí al menos un departamento.';
      return render();
    }
    if (Date.parse(draft.hasta) <= Date.parse(draft.desde)) {
      msg = '"Hasta" tiene que ser después de "Desde".';
      return render();
    }
    const list = [...alertas];
    if (editIdx === null) list.push(draft);
    else list[editIdx] = { ...draft, editada: new Date().toISOString() };
    void guardarLista(list, editIdx === null ? 'Guardada: ya se ve en el mapa.' : 'Cambios guardados.');
  }
}

function cerrar() {
  pickMode(false);
  dlg.hidden = true;
  bar.hidden = true;
}

/** Abre PRIV (crea el diálogo la primera vez). */
export async function openEditor(c: EditorCtx) {
  ctx = c;
  if (!dlg) {
    dlg = document.createElement('div');
    dlg.className = 'ropts';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'PRIV');
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('change', onChange);
    dlg.addEventListener('submit', (e) => void onSubmit(e));
    bar = document.createElement('div');
    bar.className = 'ed-bar';
    bar.hidden = true;
    bar.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-ed="listo"]')) {
        pickMode(false);
        render();
      }
    });
    document.body.append(dlg, bar);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !dlg.hidden) cerrar();
    });
  }
  dlg.hidden = false;
  msg = '';
  if (token && vista === 'entrar') {
    try {
      await cargar();
      vista = 'inicio';
      void cargarDeptos().then(render).catch(() => {});
    } catch {
      /* salir() ya dejó la vista de entrar */
    }
  }
  if (!token) {
    vista = 'entrar';
    try {
      const st = await (await fetch('/api/priv/estado')).json();
      if (st.error) msg = 'El servidor todavía tiene la versión anterior de Nubento: esperá a que Render termine de publicar y recargá.';
      else if (!st.habilitado) msg = `PRIV todavía no está configurado en el servidor: ${st.motivo ?? 'falta NUBENTO_PRIV_CLAVE en Render'}.`;
    } catch {
      /* sin conexión: el formulario lo dirá al enviar */
    }
  }
  render();
  dlg.querySelector<HTMLInputElement>('input[name="clave"]')?.focus();
}
