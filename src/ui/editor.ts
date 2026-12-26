/**
 * PRIV: la parte privada de Nubento (como la Intramet del SMN). Se entra con la clave configurada en el servidor
 * (NUBENTO_PRIV_CLAVE). Es una pantalla entera, con su menú y su dirección (/#priv): resumen, estado de las fuentes, accesos,
 * alertas a mano, historial del SMN, comentarios y comunidad. Con la sesión abierta se tienen todos los accesos (src/acceso.ts).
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
import { diaAr, EQUIPOS, ORIGENES, PAISES, resumir, SECCIONES, type Estadisticas } from '../../shared/estadisticas.ts';
import { diasParaLlenar, holgura, pct, traficoMes, TRAFICO_MES } from '../../shared/servidor.ts';
import type { ResumenPriv } from '../../shared/accesos.ts';
import { guardarPriv, tokenPriv } from '../acceso.ts';
import { markSvg } from './marca.ts';
import './priv.css';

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
  /** Muestra el mapa (si estaba el inicio) y avisa cuando está listo. */
  alMapa(listo: () => void): void;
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

/** Hasta qué comentario ya se leyó. */
const VISTO_KEY = 'nb.priv.visto';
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
let token: string | null = tokenPriv();
type Vista = 'entrar' | 'inicio' | 'numeros' | 'servidor' | 'estado' | 'accesos' | 'lista' | 'editar' | 'historial' | 'comentarios' | 'comunidad';
let vista: Vista = 'entrar';
let resumen: ResumenPriv | null = null;
let est: Estadisticas | null = null;
let rango = 30;
/** Día tocado en el gráfico. */
let diaVisto = '';
let eligiendo = false;
let tipoCom = '';
/** Hasta dónde estaba leído al abrir los comentarios: los de después se marcan como nuevos. */
let leidoHasta = '';
let comu: { prendida: boolean; social: boolean; cuentas: number; conectados: number; limitadas: Limitada[]; denuncias: Denuncia[] } | null = null;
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
  guardarPriv(null);
  resumen = est = null;
  coms = comu = historial = null;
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
    <div class="pv-login">${markSvg('pv-logo')}
      <h1>Intranet de Nubento</h1>
      <p class="muted">Solo para quien administra la web.</p>
      ${aviso()}
      <form class="ed-form" data-ed="entrar">
        <label class="ed-f"><span>Clave</span><input type="password" name="clave" autocomplete="current-password" autocapitalize="off" spellcheck="false" required minlength="8"></label>
        <button class="primary" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <button type="button" class="link" data-ed="cerrar">Volver a Nubento</button>
    </div>`;
}
const aviso = () => (msg ? `<p class="ed-msg" role="status">${esc(msg)}</p>` : '');

const trazo = (d: string) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MENU: [Vista, string, string][] = [
  ['inicio', 'Resumen', trazo('<path d="M4 11.500 12 4l8 7.500V20h-5.500v-5h-5v5H4z"/>')],
  ['numeros', 'Estadísticas', trazo('<path d="M4 20h16M7 16v-4M12 16V6M17 16V9"/>')],
  ['servidor', 'Servidor', trazo('<rect x="3.500" y="4.500" width="17" height="6.500" rx="1.800"/><rect x="3.500" y="13" width="17" height="6.500" rx="1.800"/><path d="M7 7.750v.1M7 16.250v.1M11 7.750h6M11 16.250h6"/>')],
  ['estado', 'Fuentes', trazo('<path d="M3 12h4l2.500-7 5 14 2.500-7h4"/>')],
  ['accesos', 'Accesos', trazo('<circle cx="8" cy="15" r="4"/><path d="M11 12l8.500-8.500M16 7l3 3"/>')],
  ['lista', 'Alertas a mano', trazo('<path d="M12 4 21 19.500H3z"/><path d="M12 10v4.500M12 17v.1"/>')],
  ['historial', 'Historial del SMN', trazo('<path d="M4 12a8 8 0 1 0 2.500-5.800M4 4.500V9h4.500"/><path d="M12 8v4.500l3 1.500"/>')],
  ['comentarios', 'Comentarios', trazo('<path d="M4 5h16v11H10l-4.500 4v-4H4z"/>')],
  ['comunidad', 'Comunidad', trazo('<circle cx="9" cy="9" r="3.200"/><path d="M3 19c.6-3.500 3-5 6-5s5.400 1.500 6 5M15.500 6.200a3 3 0 0 1 0 5.600M17.500 14.300c2 .6 3.200 2.200 3.500 4.700"/>')],
];
const nuevos = () => (coms ? coms.filter((c) => c.t > (localStorage.getItem(VISTO_KEY) ?? '')).length : 0);
/** Lo que espera algo de quien administra: el número al lado de la sección. */
const pendientes = (v: Vista) => (v === 'comentarios' ? nuevos() : v === 'comunidad' ? (resumen?.comunidad.denuncias ?? 0) : v === 'estado' ? fallan().length : v === 'servidor' ? limites().filter((l) => holgura(l.p) !== 'bien').length : 0);
const fallan = () => (resumen?.fuentes ?? []).filter((f) => f.error);
const haceDe = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return m < 1 ? 'recién' : m < 60 ? `hace ${m} min` : m < 2880 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`;
};
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function vistaInicio() {
  const vigentes = alertas.filter((a) => Date.parse(a.hasta) > Date.now()).length, r = resumen, n = nuevos(), mal = fallan().length;
  const t = (v: Vista, valor: string, que: string, ojo = '') => `<button type="button" class="pv-dato${ojo}" data-ed="ir" data-v="${v}"><b>${valor}</b><span>${que}</span></button>`;
  if (!r) return '<p class="muted">Cargando…</p>';
  const hoyP = est ? resumir(est.dias, diaAr(Date.now()), 1).hoy : 0;
  return `<div class="pv-datos">
      ${t('numeros', nf(est?.ahora ?? 0), 'con la web abierta ahora')}
      ${t('numeros', nf(hoyP), hoyP === 1 ? 'persona hoy' : 'personas hoy')}
      ${t('estado', mal ? String(mal) : 'Todo bien', mal ? (mal === 1 ? 'fuente con error' : 'fuentes con error') : `${plural(r.fuentes.length, 'fuente', 'fuentes')} de datos`, mal ? ' ojo' : '')}
      ${t('comentarios', String(n), n === 1 ? 'comentario nuevo' : 'comentarios nuevos', n ? ' hay' : '')}
      ${t('comunidad', !r.comunidad.prendida ? 'Apagadas' : String(r.comunidad.social ? r.comunidad.denuncias : r.comunidad.cuentas), !r.comunidad.prendida ? 'cuentas' : r.comunidad.social ? 'denuncias por mirar' : r.comunidad.cuentas === 1 ? 'cuenta creada' : 'cuentas creadas', r.comunidad.denuncias ? ' ojo' : '')}
      ${t('lista', String(vigentes), vigentes === 1 ? 'alerta a mano sin vencer' : 'alertas a mano sin vencer')}
    </div>
    ${limites().length ? `<section class="pv-caja"><h2>Servidor</h2><p>${esc(comoViene())}</p>${limites().filter((l) => l.corto).map(medida).join('')}<button type="button" class="chipbtn" data-ed="ir" data-v="servidor">Ver todo</button></section>` : ''}
    <section class="pv-caja"><h2>Tu sesión</h2><p>Tenés <b>todos los accesos</b>${token ? ` hasta las ${esc(fmt(new Date(Number(token.split('.')[0])).toISOString()).split(' ').pop()!)}` : ''}. Al cerrar la pestaña del navegador, se cierra.</p>
      <button type="button" class="chipbtn" data-ed="salir">Cerrar sesión</button></section>`;
}

const nf = (n: number) => n.toLocaleString('es-AR');
const fechaCorta = (d: string) => new Date(`${d}T12:00Z`).toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** Barras con una línea que dice los números de la tocada (o de la última). */
const barras = (vs: { k: string; n: number; txt: string }[], elegida: string, clase = '') => {
  const max = Math.max(1, ...vs.map((v) => v.n));
  return `<div class="pv-bars ${clase}"><span class="pv-max">${nf(max)}</span>${vs.map((v) => `<button type="button" data-ed="dia" data-v="${v.k}" aria-label="${esc(v.txt)}" title="${esc(v.txt)}" ${v.k === elegida ? 'aria-pressed="true"' : ''}><i style="height:${v.n ? Math.max(2, (v.n / max) * 100) : 0}%"></i></button>`).join('')}</div>`;
};
function vistaNumeros() {
  if (!est || !resumen) return '<p class="muted">Cargando…</p>';
  const hoy = diaAr(Date.now()), r = resumir(est.dias, hoy, rango);
  const dato = (v: string, q: string) => `<div class="pv-dato"><b>${v}</b><span>${q}</span></div>`;
  const vis = r.serie.find((x) => x.d === diaVisto) ?? r.serie.at(-1)!;
  const lista = (t: string, xs: [string, number][], nombres: Record<string, string>, nota = '') => {
    if (!xs.length) return '';
    return `<section class="pv-caja"><h2>${t}</h2>${nota ? `<p class="muted small">${nota}</p>` : ''}<ul class="pv-lis">${xs.map(([k, n]) => { const pc = Math.min(100, Math.round((n / Math.max(1, r.personasDia)) * 100)); return `<li><span>${esc(nombres[k] ?? k)}</span><b>${pc || '<1'} %</b><i style="width:${pc}%"></i></li>`; }).join('')}</ul></section>`;
  };
  const max = Math.max(...r.horas);
  return `<div class="pv-datos">${dato(nf(est.ahora), 'con la web abierta ahora')}${dato(nf(r.hoy), r.hoy === 1 ? 'persona hoy' : 'personas hoy')}${dato(nf(r.semana), 'personas esta semana')}${dato(nf(r.mes), 'personas este mes')}${dato(resumen.avisos === null ? '—' : nf(resumen.avisos), 'celulares con avisos activados')}${resumen.comunidad.prendida ? dato(nf(resumen.comunidad.cuentas), 'cuentas en la comunidad') : ''}</div>
    <div class="pv-filtro pv-rango" role="group" aria-label="Período">${[7, 30, 90].map((n) => `<button type="button" class="chipbtn" data-ed="rango" data-v="${n}" aria-pressed="${n === rango}">${n} días</button>`).join('')}</div>
    ${r.entradas ? '' : '<p class="muted">Todavía no hay visitas contadas. Se cuentan desde que se actualizó la web; las tuyas con PRIV abierto no suman.</p>'}
    <section class="pv-caja"><h2>Personas por día</h2><p class="pv-lee"><b>${esc(fechaCorta(vis.d))}</b>: ${plural(vis.personas, 'persona', 'personas')}, ${plural(vis.nuevas, 'nueva', 'nuevas')}, ${plural(vis.entradas, 'entrada', 'entradas')}</p>
      ${barras(r.serie.map((x) => ({ k: x.d, n: x.personas, txt: `${fechaCorta(x.d)}: ${plural(x.personas, 'persona', 'personas')}` })), vis.d, rango > 30 ? 'fino' : '')}
      <div class="pv-eje"><span>${esc(fechaCorta(r.serie[0].d))}</span><span>hoy</span></div>
      <dl class="pv-dl"><div><dt>Personas nuevas</dt><dd>${nf(r.nuevas)}</dd></div><div><dt>Veces que se abrió la web</dt><dd>${nf(r.entradas)}</dd></div><div><dt>Más gente a la vez</dt><dd>${nf(r.pico)}</dd></div></dl></section>
    ${max ? `<section class="pv-caja"><h2>A qué hora entran</h2><p class="pv-lee">Lo más fuerte: a las <b>${r.horas.indexOf(max)} h</b></p><div class="pv-bars hs" role="img" aria-label="Entradas por hora: ${r.horas.map((n, h) => `${h} h, ${n}`).join('; ')}">${r.horas.map((n, h) => `<span title="${h} h: ${plural(n, 'entrada', 'entradas')}"><i style="height:${n ? Math.max(2, (n / max) * 100) : 0}%"></i></span>`).join('')}</div><div class="pv-eje"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div></section>` : ''}
    ${lista('Qué usan', r.usos, SECCIONES, 'De cada 100 personas que entran en un día, cuántas abren cada parte.')}
    ${lista('Desde dónde', r.pais, PAISES, 'Por el huso horario del aparato: es aproximado.')}
    ${lista('Con qué entran', r.equipo, EQUIPOS)}
    ${lista('Cómo llegan', r.origen, ORIGENES)}
    <p class="muted small">Se guardan solo cantidades, sin datos de nadie. Cada navegador cuenta como una persona: quien usa celu y compu suma dos.</p>`;
}

const uni = (b: number) => { const [n, u] = b >= 1e12 ? [b / 1e12, 'TB'] : b >= 1e9 ? [b / 1e9, 'GB'] : [b / 1e6, 'MB']; return `${n.toLocaleString('es-AR', { maximumFractionDigits: n < 100 && u !== 'MB' ? 1 : 0 })} ${u}`; };
interface Limite { n: string; p: number; usa: string; queda: string; nota?: string; corto?: boolean }
/** Todo lo que tiene un techo, con lo que falta para llegar. */
function limites(): Limite[] {
  const s = resumen?.servidor, l: Limite[] = [];
  if (s) {
    if (s.cpu !== null) l.push({ n: 'Procesador', p: s.cpu, usa: `${Math.round(s.cpu)} %`, queda: `Queda libre el ${100 - Math.round(s.cpu)} %`, corto: true, nota: 'Sube por ratos cuando se arman los mapas: es normal.' });
    l.push({ n: 'Memoria', p: pct(s.mem.usada, s.mem.total), usa: `${uni(s.mem.usada)} de ${uni(s.mem.total)}`, queda: `Quedan ${uni(s.mem.total - s.mem.usada)}`, corto: true });
    if (s.disco) {
      const d = diasParaLlenar(s.dias, s.disco.total);
      l.push({ n: 'Disco', p: pct(s.disco.usado, s.disco.total), usa: `${uni(s.disco.usado)} de ${uni(s.disco.total)}`, queda: `Quedan ${uni(s.disco.total - s.disco.usado)}`, corto: true, nota: d === null ? '' : d > 730 ? 'A este ritmo alcanza para más de dos años.' : `A este ritmo se llena en unos ${d > 90 ? `${Math.round(d / 30)} meses` : `${d} días`}.` });
    }
    const tx = traficoMes(s.dias, diaAr(Date.now()));
    l.push({ n: 'Tráfico del mes', p: pct(tx, TRAFICO_MES), usa: `${uni(tx)} de ${uni(TRAFICO_MES)}`, queda: `Quedan ${uni(TRAFICO_MES - tx)}`, nota: 'Lo que manda el servidor. Si se pasa mucho, Contabo baja la velocidad.' });
    l.push({ n: 'Memoria del programa', p: pct(s.programa.usada, s.programa.total), usa: `${uni(s.programa.usada)} de ${uni(s.programa.total)}`, queda: `Quedan ${uni(s.programa.total - s.programa.usada)}`, nota: 'Si llega al tope, Nubento se cae y vuelve solo en segundos.' });
  }
  const c = resumen?.cupos;
  if (c?.ia) l.push({ n: 'Preguntas a la IA de Nubi, hoy', p: pct(c.ia.usadas, c.ia.tope), usa: `${c.ia.usadas} de ${c.ia.tope}`, queda: `Quedan ${Math.max(0, c.ia.tope - c.ia.usadas)}`, nota: 'Plan gratis. Se renueva a las 21 h.' });
  if (c?.correos) l.push({ n: 'Correos para entrar, últimas 24 h', p: pct(c.correos.usados, c.correos.tope), usa: `${c.correos.usados} de ${c.correos.tope}`, queda: `Quedan ${Math.max(0, c.correos.tope - c.correos.usados)}`, nota: 'Plan gratis de Brevo.' });
  return l;
}
const comoViene = () => {
  const mal = limites().filter((l) => holgura(l.p) !== 'bien'), lleno = mal.filter((l) => holgura(l.p) === 'lleno');
  return lleno.length ? `Cerca del límite: ${lleno.map((l) => l.n.toLowerCase()).join(', ')}.` : mal.length ? `Para ir mirando: ${mal.map((l) => l.n.toLowerCase()).join(', ')}.` : 'Va holgado: nada está cerca del límite.';
};
const medida = (l: Limite) => `<div class="pv-med ${holgura(l.p)}"><div><b>${esc(l.n)}</b><span>${esc(l.usa)}</span></div><i role="meter" aria-label="${esc(l.n)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(l.p)}"><i style="width:${Math.max(1, l.p).toFixed(1)}%"></i></i><p>${esc(l.queda)}${l.nota ? `. ${esc(l.nota)}` : ''}</p></div>`;
const CARPETAS: Record<string, string> = { historia: 'Últimas 24 h de nubes, rayos y avisos', estaciones: 'Historial de las estaciones', lluvia: 'Lluvia por satélite', modelos: 'Pronósticos', vientos: 'Vientos por satélite', comunidad: 'Comunidad', smn: 'Respaldo del SMN', avisos: 'Celulares con avisos', comentarios: 'Comentarios', estadisticas: 'Estadísticas', servidor: 'Medidas del servidor', 'sondeos.json': 'Sondeos', 'sinoptica.json': 'Frentes', 'sinoptica-mapas': 'Mapas de frentes', 'sinoptica-campos': 'Viento, presión y CAPE' };

function vistaServidor() {
  if (!resumen) return '<p class="muted">Cargando…</p>';
  const s = resumen.servidor;
  if (!s) return '<p class="muted">No se pudo medir el servidor.</p>';
  const dl = (xs: [string, string][]) => `<dl class="pv-dl">${xs.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`;
  const hoy = s.dias.at(-1), h = (t: number) => fmt(new Date(t).toISOString()).split(' ').pop()!;
  const graf = (t: string, k: 'cpu' | 'mem') => `<h3>${t}</h3><div class="pv-bars hs" role="img" aria-label="${t}: máximo ${Math.round(Math.max(...s.puntos.map((p) => p[k])))} %"><span class="pv-max">100 %</span>${s.puntos.map((p) => `<span title="${h(p.t)}: ${Math.round(p[k])} %"><i style="height:${Math.max(1, p[k]).toFixed(1)}%"></i></span>`).join('')}</div><div class="pv-eje"><span>${h(s.puntos[0].t)}</span><span>ahora</span></div>`;
  return `<section class="pv-caja pv-prim"><h2>Cuánto falta para el límite</h2><p>${esc(comoViene())}</p>${s.reiniciar ? '<p class="ed-msg">Ubuntu pide reiniciar la máquina para terminar de instalar mejoras. Cuando no haya tormentas, en Termius: <code>reboot</code>. La web vuelve sola en un par de minutos.</p>' : ''}${limites().map(medida).join('')}</section>
    <section class="pv-caja"><h2>Velocidad</h2>${dl([
      ['Tarda en contestar', s.tarda === null ? 'Sin pedidos recién' : s.tarda < 1000 ? `${Math.max(1, Math.round(s.tarda))} ms` : `${(s.tarda / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} s`],
      ['Pedidos por minuto', nf(Math.round(s.porMinuto))],
      ['Pedidos en 24 h', nf(s.pedidos24)],
      ['Pedidos que fallaron', s.fallas24 ? `${nf(s.fallas24)} (${((s.fallas24 / s.pedidos24) * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %)` : 'Ninguno'],
    ])}</section>
    ${s.puntos.length > 1 ? `<section class="pv-caja"><h2>Últimas 24 horas</h2>${graf('Procesador', 'cpu')}${graf('Memoria', 'mem')}</section>` : ''}
    <section class="pv-caja"><h2>Nubento</h2>${dl([
      ['Prendido', haceDe(resumen.desde)],
      ...(hoy ? [['Arranques de hoy', String(hoy.arranques)] as [string, string]] : []),
      ...(s.version ? [['Última actualización', haceDe(s.version.cuando)], ['Versión', s.version.que]] as [string, string][] : []),
      ['Núcleos del procesador', String(s.nucleos)],
      ['Memoria total de Nubento', uni(s.programa.todo)],
      ['Celulares con avisos', resumen.avisos === null ? 'Avisos apagados' : nf(resumen.avisos)],
      ['Avisos mandados desde que se prendió', nf(resumen.avisosMandados)],
    ])}<p class="muted small">Cada vez que actualizás suma un arranque. Si hay más que eso, se cayó y volvió solo.</p></section>
    ${s.carpetas.length ? `<section class="pv-caja"><h2>Qué ocupa lugar</h2>${dl(s.carpetas.map((c) => [CARPETAS[c.nombre] ?? c.nombre, uni(c.bytes)]))}</section>` : ''}`;
}

function vistaEstado() {
  if (!resumen) return '<p class="muted">Cargando…</p>';
  const grupos = [...new Set(resumen.fuentes.map((f) => f.grupo))];
  return `<p class="muted">Se actualiza cada minuto. Si una fuente falla, la web sigue con las demás.</p>${grupos.map((g) => `<section class="pv-caja"><h2>${esc(g)}</h2><ul class="pv-fu">${resumen!.fuentes
    .filter((f) => f.grupo === g)
    .map((f) => {
      const [c, t] = f.error ? ['mal', 'Con error'] : f.ok ? ['bien', 'Bien'] : ['', 'Sin pedir'];
      return `<li><div><b>${esc(f.nombre)}</b><span class="muted">${f.ultima ? `Última vez bien: ${esc(haceDe(f.ultima))}` : f.error ? 'Todavía no anduvo' : 'Todavía no se pidió desde que arrancó'}</span>${f.error ? `<span class="pv-err">${esc(f.error)}</span>` : ''}</div><span class="pv-st ${c}">${t}</span></li>`;
    })
    .join('')}</ul></section>`).join('')}`;
}

function vistaAccesos() {
  if (!resumen) return '<p class="muted">Cargando…</p>';
  const fila = (n: string, d: string) => `<li><div><b>${esc(n)}</b><span class="muted">${esc(d)}</span></div><span class="pv-st bien">Habilitado</span></li>`;
  return `<section class="pv-caja"><h2>Funciones de la web</h2><ul class="pv-fu">${fila('Todo lo gratis', 'Mapa, tormentas, ríos, estaciones, sondeos, análisis, capturas y videos')}${resumen.pagas.map((p) => fila(p, 'Función paga')).join('')}</ul>
      ${resumen.pagas.length ? '' : '<p class="muted">Todavía no hay funciones pagas. Cuando existan, van a aparecer acá, habilitadas para tu sesión sin pagar.</p>'}</section>
    <section class="pv-caja"><h2>Intranet</h2><ul class="pv-fu">${MENU.filter(([v]) => v !== 'inicio' && v !== 'accesos').map(([v, n]) => fila(n, { servidor: 'Cuánto falta para cada límite', numeros: 'Cuánta gente entra y qué usa', estado: 'Si anda cada fuente de datos', lista: 'Cargar zonas que el SMN no publica en sus datos', historial: 'Qué publicó el SMN en cada emisión', comentarios: 'Errores e ideas de la gente', comunidad: 'Denuncias y cuentas' }[v as string]!)).join('')}</ul></section>
    <p class="muted">Los accesos valen en este navegador mientras dure la sesión: 12 horas, o hasta que cierres la pestaña o se reinicie el servidor.</p>`;
}

const TIPO_TXT: Record<string, string> = { error: '🐞 Error', idea: '💡 Idea', otro: '💬 Otro' };
function vistaComentarios() {
  if (!coms) return '<p class="muted">Cargando…</p>';
  if (!coms.length) return '<p class="muted">Todavía no hay comentarios.</p>';
  const ver = coms.filter((c) => !tipoCom || c.tipo === tipoCom);
  return `<div class="pv-filtro" role="group" aria-label="Qué comentarios ver">${[['', 'Todos'], ['error', 'Errores'], ['idea', 'Ideas'], ['otro', 'Otros']].map(([k, t]) => `<button type="button" class="chipbtn" data-ed="tipo-com" data-v="${k}" aria-pressed="${tipoCom === k}">${t} (${k ? coms!.filter((c) => c.tipo === k).length : coms!.length})</button>`).join('')}</div>
    ${ver.length ? '' : '<p class="muted">No hay de este tipo.</p>'}<ul class="priv-coms">${ver
      .map(
        (c) => `<li><div class="pc-h"><b>${TIPO_TXT[c.tipo] ?? esc(c.tipo)}</b>${c.t > leidoHasta ? '<span class="pv-st bien">Nuevo</span>' : ''}<span class="muted small">${esc(fmt(c.t))}${c.donde ? ` · ${esc(c.donde)}` : ''}</span></div>
        <p>${esc(c.texto)}</p>${c.contacto ? `<p class="muted small">Contacto: ${esc(c.contacto)}</p>` : ''}
        <button type="button" class="link" data-ed="borrar-com" data-id="${esc(c.id)}">Borrar</button></li>`,
      )
      .join('')}</ul>`;
}

function vistaComunidad() {
  if (!comu) return '<p class="muted">Cargando…</p>';
  const b = (a: string, t: string, id: number) => `<button type="button" class="link" data-ed="comu" data-a="${a}" data-id="${id}">${t}</button>`;
  return `<p class="muted small">${comu.prendida ? `${comu.cuentas} cuenta${comu.cuentas === 1 ? '' : 's'}, ${comu.conectados} conectada${comu.conectados === 1 ? '' : 's'} ahora.${comu.social ? '' : ' El chat y la gente en el mapa están apagados: por ahora hay solo cuentas.'}` : 'El registro está apagado: se prende en el servidor con deploy/correo.sh.'}</p>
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
    return `<p class="empty-msg">Todavía no hay emisiones anotadas: se anotan desde que el servidor arranca.${info.persistente ? '' : ' Sin NUBENTO_GH_TOKEN se borran cuando Render duerme la web.'}</p>`;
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
    <div class="ed-list">${items}</div>`;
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
    <p class="muted small">Se guarda en: ${esc(info.guardado)}.</p>`;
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

const CUERPO: Record<Vista, () => string> = { entrar: vistaEntrar, inicio: vistaInicio, numeros: vistaNumeros, servidor: vistaServidor, estado: vistaEstado, accesos: vistaAccesos, lista: vistaLista, editar: vistaEditar, historial: vistaHistorial, comentarios: vistaComentarios, comunidad: vistaComunidad };
let pintada: Vista | null = null;
function render() {
  if (!dlg) return;
  if (vista === 'entrar') dlg.innerHTML = vistaEntrar();
  else {
    const en = vista === 'editar' ? 'lista' : vista;
    const titulo = vista === 'editar' ? (editIdx === null ? 'Nueva alerta a mano' : 'Editar alerta') : MENU.find(([v]) => v === vista)![1];
    const main = dlg.querySelector('.pv-main'), menu = dlg.querySelector('.pv-menu');
    const y = pintada === vista ? (main?.scrollTop ?? 0) : 0, x = menu?.scrollLeft ?? 0;
    const foco = (document.activeElement as HTMLElement | null)?.closest?.('.pv-menu') ? true : false;
    dlg.innerHTML = `
      <header class="pv-top">${markSvg('pv-mark')}<span class="pv-nom"><b>Nubento</b><span>Intranet</span></span><button type="button" class="chipbtn" data-ed="cerrar">Ver la web</button></header>
      <nav class="pv-menu" aria-label="Secciones de la intranet">${MENU.map(([v, t, i]) => { const n = pendientes(v); return `<button type="button" data-ed="ir" data-v="${v}" ${v === en ? 'aria-current="page"' : ''}>${i}<span>${t}</span>${n ? `<i>${n}</i>` : ''}</button>`; }).join('')}</nav>
      <main class="pv-main"><div class="pv-in"><h1>${titulo}</h1>${aviso()}${CUERPO[vista]()}</div></main>`;
    const nuevo = dlg.querySelector<HTMLElement>('.pv-menu')!, act = nuevo.querySelector<HTMLElement>('[aria-current]')!;
    dlg.querySelector('.pv-main')!.scrollTop = y;
    nuevo.scrollLeft = x;
    // En el celu el menú se desliza: que se vea entera la sección elegida.
    if (pintada !== vista && nuevo.scrollWidth > nuevo.clientWidth) nuevo.scrollLeft = act.offsetLeft - (nuevo.clientWidth - act.offsetWidth) / 2;
    if (foco) act.focus({ preventScroll: true });
  }
  pintada = vista;
  if (!bar.hidden) renderBar();
}

/** Los números del resumen y del menú. */
async function cargarResumen() {
  try {
    const [r, c, e] = await Promise.all([api('resumen'), api('comentarios'), api('estadisticas')]);
    resumen = r;
    est = e;
    coms = c.comentarios;
  } catch (e) {
    if ((e as Error).message !== 'sesión') msg = (e as Error).message;
  }
}

/** Cambia de sección y pide lo suyo. */
function ir(v: Vista) {
  vista = v;
  msg = '';
  draft = null;
  const falla = (e: unknown) => { if ((e as Error).message !== 'sesión') msg = (e as Error).message; };
  const pedir = v === 'historial' ? api('historial').then((j) => (historial = j.historial), (e) => { historial ??= []; falla(e); })
    : v === 'comunidad' ? api('comunidad').then((j) => (comu = j), (e) => { comu ??= { prendida: false, social: false, cuentas: 0, conectados: 0, limitadas: [], denuncias: [] }; falla(e); })
      : v === 'lista' ? cargar().catch(falla) : cargarResumen();
  if (v === 'comentarios') {
    leidoHasta = localStorage.getItem(VISTO_KEY) ?? '';
    tipoCom = '';
  }
  render();
  void pedir.then(() => {
    if (vista !== v) return;
    if (v === 'comentarios' && coms?.length) localStorage.setItem(VISTO_KEY, coms[0].t);
    render();
  });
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
  bar.innerHTML = `<span><strong>Tocá los departamentos</strong><br><span class="muted small">${plural(draft?.deptos.length ?? 0, 'elegido', 'elegidos')} · tocá de nuevo para sacar</span></span>
    <button type="button" class="primary" data-ed="listo">Listo</button>`;
}

function pickMode(on: boolean) {
  const m = ctx?.map();
  eligiendo = on;
  if (!dlg) return;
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
  const b = t.closest<HTMLElement>('[data-ed]');
  if (!b || b.tagName === 'FORM' || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
  const a = b.dataset.ed;
  const i = Number(b.dataset.i);
  if (a === 'cerrar') return volver();
  if (a === 'salir') return salir();
  if (a === 'ir') return ir(b.dataset.v as Vista);
  if (a === 'rango' || a === 'dia') {
    if (a === 'dia') diaVisto = b.dataset.v!;
    else rango = Number(b.dataset.v);
    return render();
  }
  if (a === 'tipo-com') {
    tipoCom = b.dataset.v ?? '';
    return render();
  }
  if (a === 'comu') {
    if (b.dataset.a === 'suspender' && !confirm('¿Suspender esta cuenta? No va a poder volver a entrar con ese correo y se borran sus mensajes del grupo.')) return;
    msg = '';
    void api('comunidad', { method: 'POST', body: JSON.stringify({ accion: b.dataset.a, id: Number(b.dataset.id), uid: b.dataset.uid }) })
      .then((j) => {
        comu = j;
        if (resumen) resumen.comunidad.denuncias = j.denuncias.length;
      })
      .catch((err) => {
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
    // Con el inicio detrás, primero hay que mostrar el mapa.
    eligiendo = true;
    bar.hidden = false;
    renderBar();
    dlg.hidden = true;
    return ctx.alMapa(() => eligiendo && pickMode(true));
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
      guardarPriv(token);
      await cargar();
      ir('inicio');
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
}
/** Cómo se entró; va en el historial del navegador, así sigue después de recargar. */
const entro = () => (history.state as { priv?: 'web' | 'link' } | null)?.priv;
const enPriv = () => !!entro();
/** Sale a la web. Si se entró desde la web, es ir para atrás; si se entró por el link, queda la web en su lugar. */
function volver() {
  if (entro() === 'web') return history.back();
  history.replaceState({ ...(history.state as object | null), priv: undefined }, '', location.pathname + location.search);
  cerrar();
}
/** «Listo» de elegir en el mapa: vuelve a la intranet, deshaciendo el paso al mapa si lo hubo. */
function dejarDeElegir() {
  if (!enPriv()) return history.back();
  pickMode(false);
  render();
}

/** Abre PRIV (crea el diálogo la primera vez). */
export async function openEditor(c: EditorCtx) {
  ctx = c;
  if (!dlg) {
    dlg = document.createElement('div');
    dlg.className = 'pv';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Intranet de Nubento');
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('change', onChange);
    dlg.addEventListener('submit', (e) => void onSubmit(e));
    bar = document.createElement('div');
    bar.className = 'ed-bar';
    bar.hidden = true;
    bar.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-ed="listo"]')) dejarDeElegir();
    });
    document.body.append(dlg, bar);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !dlg.hidden && !draft) volver();
    });
    addEventListener('popstate', () => {
      if (!enPriv()) return cerrar();
      if (eligiendo) pickMode(false);
      dlg.hidden = false;
      render();
    });
    setInterval(() => {
      if (dlg.hidden || document.hidden || !token || !['inicio', 'estado', 'numeros', 'servidor'].includes(vista)) return;
      void cargarResumen().then(() => ['inicio', 'estado', 'numeros', 'servidor'].includes(vista) && render());
    }, 60_000);
  }
  if (/^#(priv|editor)$/.test(location.hash) && !enPriv()) {
    history.replaceState({ ...(history.state as object | null), priv: 'link' }, '', '#priv');
  } else if (!enPriv()) {
    history.pushState({ ...(history.state as object | null), priv: 'web' }, '', '#priv');
  }
  dlg.hidden = false;
  msg = '';
  token = tokenPriv();
  if (!token) vista = 'entrar';
  if (token && vista === 'entrar') {
    try {
      await cargar();
      ir('inicio');
      void cargarDeptos().then(render).catch(() => {});
    } catch {
      /* salir() ya dejó la vista de entrar */
    }
  }
  if (!token) {
    vista = 'entrar';
    try {
      const st = await (await fetch('/api/priv/estado')).json();
      if (st.error) msg = 'El servidor todavía tiene la versión anterior de Nubento: actualizalo y recargá.';
      else if (!st.habilitado) msg = `PRIV todavía no está configurado en el servidor: ${st.motivo ?? 'falta NUBENTO_PRIV_CLAVE'}.`;
    } catch {
      /* sin conexión: el formulario lo dirá al enviar */
    }
  }
  render();
  dlg.querySelector<HTMLInputElement>('input[name="clave"]')?.focus();
}
