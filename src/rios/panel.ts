/** Pestaña Ríos: altura de los ríos, crecidas y sudestada. */
import { alDia, DIAS_CURVA, type DiasCurva, cambioTexto, estadoTexto, metros, rioTexto, esActual, esRioDeLaPlata, type CurvaRio, type EstacionRio, type RiosResponse } from '../../shared/rios.ts';
import { esc } from '../ui/panel.ts';
import { infoBtn, infoText } from '../ui/info.ts';
import { PAISES, relativeAgo, whenWord } from '../warnings/logic.ts';
import { alertaPrevista, altaCerca, cercanas, enAlerta, listar, sudestada, type FiltroRios } from './logic.ts';
import { diasHastaAlerta, rioColor, verRiosHtml } from './ver.ts';
import { ninoHtml, type NinoModel } from './nino.ts';
import { topsRioHtml } from './tops.ts';
import { perfilHtml, type RioPerfil } from './perfil.ts';
import { curvaSvg, miniSvg, reglaHtml } from './curva.ts';

export interface RiosModel {
  data: RiosResponse | null;
  error: string | null;
  now: number;
  punto: { lon: number; lat: number } | null;
  elegida: EstacionRio | null;
  curva: { c: CurvaRio | null; error: string | null; busy: boolean } | null;
  filtro: FiltroRios;
  pais: EstacionRio['pais'] | null;
  /** Cuántas se muestran de la lista. */
  tope: number;
  enMapa: boolean;
  /** Qué muestra el mapa (id de ver.ts), el río abierto entero y los días de la curva. */
  ver: string;
  /** Mostrar en el mapa también las que no tienen una medición reciente. */
  viejos: boolean;
  perfil: RioPerfil | null;
  dias: DiasCurva;
  /** Qué parte de la pestaña se ve. */
  parte: ParteRios;
  top: string;
  nino: NinoModel;
}
export type ParteRios = 'ahora' | 'tops' | 'nino';
const PARTES: [ParteRios, string][] = [['ahora', 'Ahora'], ['tops', 'Tops'], ['nino', 'El Niño']];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: 'America/Argentina/Buenos_Aires' });

/** Cuándo se midió: con hora, o solo el día si es una lectura diaria. */
const medido = (e: EstacionRio, now: number) => (e.t === null ? '' : e.dia ? `lectura del ${fechaCorta(e.t)}` : relativeAgo(e.t, now));
const chip = (e: EstacionRio) => `<span class="rio-tag" style="--c:${rioColor(e.estado)}">${esc(estadoTexto(e))}</span>`;
const flecha = (e: EstacionRio) => (e.d24 === null || Math.abs(e.d24) < 0.01 ? '' : `<span class="rio-d ${e.d24 > 0 ? 'up' : 'dn'}">${e.d24 > 0 ? '▲' : '▼'} ${Math.abs(e.d24) >= 1 ? metros(Math.abs(e.d24)) : `${Math.round(Math.abs(e.d24) * 100)} cm`}</span>`);

function fila(e: EstacionRio, now: number, km?: number) {
  const vieja = !esActual(e, now);
  return `<li><button type="button" class="rio-fila" data-rio="${esc(e.id)}" style="--c:${rioColor(e.estado)}">
    <span class="rio-n"><strong>${esc(e.nombre)}</strong><span class="muted">${PAISES[e.pais].bandera} ${esc(e.rio ? cap(rioTexto(e.rio)) : PAISES[e.pais].nombre)}${km !== undefined ? ` · a ${Math.round(km)} km` : ''}</span>
    ${alertaPrevista(e) ? `<span class="rio-prev">Llegaría a nivel de alerta: ${esc(whenWord(Date.parse(e.pr!.alerta!), now))}</span>` : ''}
    ${vieja ? `<span class="muted">Dato viejo: ${esc(medido(e, now))}</span>` : ''}</span>
    ${e.mini && !vieja ? miniSvg(e.mini) : ''}<span class="rio-v">${e.h !== null ? `<b>${metros(e.h)}</b>` : ''}${flecha(e)}${e.estado !== null ? chip(e) : ''}</span></button></li>`;
}

/** Lo que dicen los números, en palabras. */
function quiere(e: EstacionRio, h: number | null, now: number): string {
  if (h === null || !esActual(e, now)) return '';
  const xs: string[] = [], d = e.d24, plata = esRioDeLaPlata(e);
  if (e.alerta !== null) xs.push(h >= e.alerta ? `Está ${metros(h - e.alerta)} arriba de su nivel de alerta${e.evac !== null ? (h >= e.evac ? ' y ya pasó el de evacuación' : `; para el de evacuación faltan ${metros(e.evac - h)}`) : ''}.` : `Le faltan ${metros(e.alerta - h)} para el nivel de alerta.`);
  if (plata) xs.push('Acá el agua sube y baja con la marea; las crecidas grandes las trae el viento del sudeste.');
  else if (d !== null) xs.push(d >= 0.3 ? 'Está creciendo rápido.' : d >= 0.03 ? 'Sigue subiendo, de a poco.' : d <= -0.03 ? 'Está bajando.' : 'Está estable.');
  const t = e.pr ? null : diasHastaAlerta(e, now);
  if (t !== null) xs.push(`Si sigue subiendo igual llegaría a la alerta en ${t < 1.5 ? 'un día' : `unos ${Math.round(t)} días`} (cuenta de Nubento).`);
  if ((e.mm72 ?? 0) >= 30) xs.push(`Cerca cayeron hasta ${Math.round(e.mm72!)} mm en 72 h${!plata && (d ?? 0) < 0.05 ? ': puede subir en los próximos días' : ''}.`);
  return xs.length ? `<ul class="est-lee">${xs.map((x) => `<li>${x}</li>`).join('')}</ul>` : '';
}

function ficha(m: RiosModel) {
  const e = m.elegida!;
  const c = m.curva;
  const h = e.h ?? c?.c?.h ?? null;
  const t = e.t ?? c?.c?.t ?? null;
  const filas: string[] = [];
  if (e.d24 !== null) filas.push(`En 24 h: <b>${cambioTexto(e.d24)}</b>`);
  if (e.alerta !== null) filas.push(`Nivel de alerta: <b>${metros(e.alerta)}</b>${e.evac !== null ? ` · evacuación: <b>${metros(e.evac)}</b>` : ''}`);
  else if (c?.c?.niveles.length) filas.push(c.c.niveles.map((n) => `${n.nombre}: <b>${metros(n.h)}</b>`).join(' · '));
  if (e.pr) filas.push(`Pronóstico del INA: hasta <b>${metros(e.pr.max)}</b>, ${esc(whenWord(Date.parse(e.pr.t), m.now))} <span class="muted">(hecho el ${fechaCorta(e.pr.emitido)})</span>`);
  if (e.max) filas.push(`Máximo del registro de la DMH: <b>${metros(e.max.h)}</b> (${esc(e.max.fecha.slice(0, 10).split('-').reverse().join('/'))})`);
  const fuente = e.fuente === 'INA' ? ['INA', 'https://www.ina.gob.ar/alerta/'] : e.fuente === 'DMH' ? ['DMH de Paraguay', 'https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php'] : ['SGB de Brasil', 'https://sace.sgb.gov.br/'];
  const graf =
    e.fuente === 'DMH'
      ? '<p class="muted small">La DMH publica una lectura por día, sin curva.</p>'
      : c?.c
        ? curvaSvg(c.c, m.now)
        : `<p class="muted small rio-carga">${c?.error ? `No se pudo cargar la curva: ${esc(c.error)}` : 'Cargando la curva…'}</p>`;
  return `<section class="rio-ficha" style="--c:${rioColor(e.estado)}">
    <div class="rio-fh"><div><h3>${esc(e.nombre)}</h3><span class="muted">${PAISES[e.pais].bandera} ${esc(e.rio ? cap(rioTexto(e.rio)) : PAISES[e.pais].nombre)}</span></div><button type="button" class="link" data-rio="">Cerrar</button></div>
    <p class="rio-big">${h !== null ? `<b>${metros(h)}</b>` : ''}${chip(e)}</p>
    ${t !== null ? `<p class="muted small">${e.dia ? cap(medido(e, m.now)) : `Medido ${esc(relativeAgo(t, m.now))}`}</p>` : ''}
    ${esActual(e, m.now) ? '' : '<p class="warn small">Es un dato de hace más de 2 días: no dice cómo está hoy.</p>'}
    ${quiere(e, h, m.now)}
    ${h !== null ? reglaHtml(h, e.alerta, e.evac, e.max?.h ?? null, e.pr?.max ?? null) : ''}
    ${filas.map((f) => `<p>${f}</p>`).join('')}
    ${e.fuente === 'INA' ? `<div class="est-per" role="group" aria-label="Período">${DIAS_CURVA.map((d) => `<button type="button" data-rdias="${d}" aria-pressed="${d === m.dias}">${d} días</button>`).join('')}</div>` : ''}
    ${graf}
    <p class="muted small">Altura sobre el cero de esta escala: no se compara con la de otro lugar.${e.estado === null && esActual(e, m.now) ? ' Esta estación no tiene nivel de alerta publicado.' : ''}${e.fuente === 'DMH' && e.alerta !== null ? ' Los niveles de alerta y evacuación son los que tiene cargados el INA.' : ''} Fuente: <a href="${fuente[1]}" target="_blank" rel="noopener">${fuente[0]}</a>.</p>
  </section>`;
}

function sudestadaHtml(es: EstacionRio[], now: number) {
  if (!es.length) return '';
  const alta = es.some(enAlerta);
  return `<section class="rio-sud${alta ? ' alta' : ''}"><strong>🌊 ${alta ? 'Río de la Plata crecido' : 'Posible sudestada'}</strong>
    <ul>${es
      .map((e) => `<li><button type="button" class="link" data-rio="${esc(e.id)}">${esc(e.nombre)}</button> ${enAlerta(e) ? `${e.h !== null ? metros(e.h) : ''}, en nivel de ${estadoTexto(e).toLowerCase()}` : `llegaría al nivel de alerta (${metros(e.alerta!)}) ${esc(whenWord(Date.parse(e.pr!.alerta!), now))}`}</li>`)
      .join('')}</ul>
    <p class="muted small">Lectura de Nubento con las mediciones y el pronóstico del INA: no es el aviso oficial. Ese lo publica el <a href="https://www.hidro.gob.ar/" target="_blank" rel="noopener">Servicio de Hidrografía Naval</a>.</p></section>`;
}

export function riosTab(m: RiosModel): string {
  if (!m.data) return `<p class="empty-msg muted">${m.error ? `No se pudo cargar la altura de los ríos: ${esc(m.error)}` : 'Cargando la altura de los ríos…'}</p>`;
  const es = m.data.estaciones;
  const dePais = es.filter((e) => !m.pais || e.pais === m.pais);
  const lista = listar(es, m.filtro, m.pais);
  const cuenta = (f: FiltroRios) => listar(es, f, m.pais).length;
  const f = (id: FiltroRios, l: string) => `<button type="button" class="tchip" data-rf="${id}" aria-pressed="${m.filtro === id}">${l}<span class="n">${cuenta(id)}</span></button>`;
  const cerca = m.punto ? cercanas(es, m.punto, 80, 4) : [];
  const n3 = dePais.filter((e) => e.estado === 3).length;
  const n2 = dePais.filter((e) => e.estado === 2).length;
  const paises = (['AR', 'PY', 'UY', 'BR'] as const).filter((p) => es.some((e) => e.pais === p));
  const plata = m.pais && m.pais !== 'AR' && m.pais !== 'UY' ? [] : sudestada(es, m.now);
  const frescos = es.filter((e) => alDia(e, m.now));
  const vacio = m.filtro === 'altos' ? 'Ninguna estación está en nivel de alerta.' : m.filtro === 'suben' ? 'Ninguna estación subió 5 cm o más en 24 h.' : 'No hay estaciones para mostrar.';
  const ahora = () => `${sudestadaHtml(plata, m.now)}
  ${verRiosHtml(m.ver, m.viejos ? es : frescos, m.now)}
  ${es.length > frescos.length ? `<div class="ev-c ev-m"><button type="button" data-rviejos aria-pressed="${m.viejos}">${m.viejos ? 'Ocultar datos viejos' : 'Mostrar datos viejos'}</button><span class="muted small">${es.length - frescos.length} estaciones no tienen una medición reciente (12 horas, o la lectura diaria).</span></div>` : ''}
  ${perfilHtml(frescos, m.perfil, m.now)}
  ${n3 || n2 ? `<p class="rio-res">${[n3 ? `<b style="--c:${rioColor(3)}">${n3} en evacuación${paises.includes('BR') && (!m.pais || m.pais === 'BR') ? ' o inundación' : ''}</b>` : '', n2 ? `<b style="--c:${rioColor(2)}">${n2} en alerta</b>` : ''].filter(Boolean).join('')}</p>` : ''}
  ${cerca.length ? `<h3 class="rio-h">Las más cercanas</h3><ul class="rio-l">${cerca.map((x) => fila(x.e, m.now, x.km)).join('')}</ul>` : ''}
  <nav class="times rio-f" aria-label="Qué estaciones">${f('altos', 'Alerta o más')}${f('suben', 'Las que más suben')}${f('todas', 'Todas')}</nav>
  <nav class="times paises" aria-label="Ríos por país"><button type="button" class="tchip" data-rp="" aria-pressed="${m.pais === null}">Todos</button>${paises.map((p) => `<button type="button" class="tchip" data-rp="${p}" aria-pressed="${m.pais === p}">${PAISES[p].bandera} ${PAISES[p].nombre}</button>`).join('')}</nav>
  ${m.filtro === 'suben' ? '<p class="muted small">Cambio en 24 h. Sin el Río de la Plata, donde el agua sube y baja con la marea (en el Delta también influye). Los sensores automáticos pueden tener errores.</p>' : ''}
  ${lista.length ? `<ul class="rio-l">${lista.slice(0, m.tope).map((e) => fila(e, m.now)).join('')}</ul>` : `<p class="empty-msg muted">${vacio}</p>`}
  ${lista.length > m.tope ? `<button type="button" class="mh-more" data-rio-mas>Ver más (${lista.length - m.tope})</button>` : ''}`;
  return `
  <div class="sec-row"><span class="ot"><span class="muted">Altura de los ríos · ${es.length} estaciones</span>${infoBtn('p-rios', 'la altura de los ríos')}</span><label class="msw"><span>En el mapa</span>
    <input type="checkbox" class="switch sm" data-pref="mostrarRios" ${m.enMapa ? 'checked' : ''} aria-label="Mostrar los ríos en el mapa"></label></div>
  ${infoText(
    'p-rios',
    '<p><strong>Alerta:</strong> el río llegó a la altura en que empieza a haber problemas en la costa. <strong>Evacuación</strong> (en Brasil, <strong>inundación</strong>): la altura en que el agua ya entra en zonas habitadas. Cada puerto tiene las suyas.</p><p>La altura se mide desde el cero de cada escala, que es distinto en cada lugar: 5 m puede ser normal en un puerto y una inundación en otro.</p><p><strong>Fuentes:</strong> INA (con las escalas de Prefectura Naval), DMH de Paraguay y SGB del sur de Brasil. El pronóstico es del INA. No hay datos abiertos de Chile ni de los ríos interiores de Uruguay.</p>',
  )}
  ${m.elegida ? ficha(m) : ''}
  <div class="rio-pt" role="group" aria-label="Qué ver de los ríos">${PARTES.map(([k, t]) => `<button type="button" data-rpt="${k}" aria-pressed="${k === m.parte}">${t}</button>`).join('')}</div>
  ${m.parte === 'tops' ? topsRioHtml(es, m.top, m.tope, m.now) : m.parte === 'nino' ? ninoHtml(m.nino) : ahora()}`;
}

/** Botón de Inicio cuando hay un río cerca en alerta o más, o previsto. */
export function rioInicio(data: RiosResponse | null, p: { lon: number; lat: number } | null, now: number): string {
  const e = data && p ? altaCerca(data.estaciones, p, now) : null;
  if (!e) return '';
  const que = enAlerta(e) ? `${e.h !== null ? `${metros(e.h)}, ` : ''}en ${estadoTexto(e).toLowerCase()}` : `llegaría a nivel de alerta ${whenWord(Date.parse(e.pr!.alerta!), now)}`;
  return `<button type="button" class="mh-acp rio-ini" style="--c:${enAlerta(e) ? rioColor(e.estado) : rioColor(2)}" data-rio="${esc(e.id)}">🌊 ${esc(esRioDeLaPlata(e) ? 'Río de la Plata' : e.rio ? cap(rioTexto(e.rio)) : 'Río')} en ${esc(e.nombre)}: ${esc(que)}</button>`;
}

export const riosAltos = (data: RiosResponse | null) => (data ? listar(data.estaciones, 'altos', null).length : 0);
