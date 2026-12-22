/** Pestaña Sondeos: los globos meteorológicos de la zona, con el diagrama y lo que significa. */
import type { PerfilResponse, SondeosResponse } from '../../shared/sondeos.ts';
import { n0, n1 } from '../inicio/texto.ts';
import { esc } from '../ui/panel.ts';
import { infoBtn, infoText } from '../ui/info.ts';
import { PAISES } from '../warnings/logic.ts';
import { kmEntre } from '../rios/logic.ts';
import { dibujar } from './skewt.ts';
import { cuandoSondeo, TZ } from './cuando.ts';
import { capeColorSondeo, capeTexto, lectura } from './texto.ts';

export interface SondeosModel {
  data: SondeosResponse | null;
  error: string | null;
  now: number;
  punto: { lon: number; lat: number } | null;
  id: string | null;
  t: string | null;
  perfil: ((id: string, t: string) => { d: PerfilResponse | null; error: string | null }) | null;
}
const kt = (ms: number) => `${n0(ms / 0.514444)} nudos`;
const km = (m: number | null, alt: number) => (m === null ? '—' : `${n1((m + alt) / 1000)} km`);

function ficha(m: SondeosModel, e: SondeosResponse['estaciones'][0], t: string) {
  const r = m.perfil!(e.id, t), lista = e.sondeos;
  const horas = `<nav class="times sk-h" aria-label="Sondeos de ${esc(e.nombre)}">${lista.map((s) => `<button type="button" class="tchip" data-sond-t="${s.t}" aria-pressed="${s.t === t}">${cuandoSondeo(s.t, m.now, true)}</button>`).join('')}</nav>`;
  const cab = `<div class="rio-fh"><div><h3>${esc(e.nombre)}</h3><span class="muted">${PAISES[e.pais].bandera} Globo de ${esc(cuandoSondeo(t, m.now))}</span></div><button type="button" class="link" data-sond="">Ver todos</button></div>`;
  if (!r.d) return `<section class="rio-ficha sk-ficha">${cab}${horas}<p class="muted small sk-carga">${r.error ? `No se pudo cargar: ${esc(r.error)}` : 'Cargando el sondeo…'}</p></section>`;
  const { c, svg } = dibujar(r.d), L = lectura(c), s = r.d.sondeo;
  const viejo = m.now - Date.parse(t) > 26 * 3600_000;
  const fila = (k: string, v: string, h = '') => `<li><span>${k}</span><b>${v}</b>${h ? `<i>${h}</i>` : ''}</li>`;
  const g = c.mez && c.mas;
  return `<section class="rio-ficha sk-ficha" style="--c:${capeColorSondeo(c.mez?.cape ?? null)}">${cab}${horas}
    <p class="sk-dice"><strong>${L.titulo}</strong><br>${L.texto}</p>
    <div class="sk-caja"><p class="sk-lee" data-sk-lee>Pasá el dedo o el mouse por el dibujo para leer cada altura</p>${svg}
      <p class="sk-ley"><span><i class="a"></i>Temperatura</span><span><i class="b"></i>Punto de rocío</span><span><i class="p"></i>Aire que sube</span>${g && c.mez!.cape >= 1 ? '<span><i class="e"></i>Energía</span><span><i class="n"></i>Tapa</span>' : ''}</p></div>
    <ul class="sk-v2">
      ${g ? fila('CAPE (capa mezclada)', `${n0(c.mez!.cape)} J/kg`, capeTexto(c.mez!.cape)) + fila('CAPE (más inestable)', `${n0(c.mas!.cape)} J/kg`, capeTexto(c.mas!.cape)) + fila('Tapa (CIN)', c.mez!.pLfc === null ? '—' : `${n0(c.mez!.cin)} J/kg`) : ''}
      ${c.li !== null ? fila('Índice de levantamiento', `${n1(c.li)} °C`, c.li < 0 ? 'inestable' : 'estable') : ''}
      ${c.cort6 !== null ? fila('Cortante 0–6 km', kt(c.cort6), c.cort6 >= 18 ? 'alcanza para superceldas' : '') : ''}
      ${c.cort1 !== null ? fila('Cortante 0–1 km', kt(c.cort1)) : ''}
      ${c.hel3 !== null ? fila('Helicidad 0–3 km', `${n0(c.hel3)} m²/s²`) : ''}
      ${c.grad75 !== null ? fila('Gradiente 700–500 hPa', `${n1(c.grad75)} °C/km`) : ''}
      ${c.agua !== null ? fila('Agua en la columna', `${n0(c.agua)} mm`) : ''}
      ${c.cero !== null ? fila('Altura de los 0 °C', c.cero > 0 ? km(c.cero, e.alt) : 'en el suelo') : ''}
      ${g ? fila('Base de nube (LCL)', km(c.mez!.lcl, e.alt)) + (c.mez!.cape >= 100 ? fila('Techo de tormenta (EL)', km(c.mez!.el, e.alt)) : '') : ''}
    </ul>
    <p class="muted small">${viejo ? '<b>No es de hoy.</b> ' : ''}Es lo que midió el globo${s.largada ? `, soltado a las ${new Date(s.largada).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ })}` : ''}: el aire cambia durante el día. Los índices los calcula Nubento con esas mediciones. Alturas sobre el nivel del mar.</p>
  </section>`;
}

export function sondeosTab(m: SondeosModel): string {
  if (!m.data) return `<p class="empty-msg muted">${m.error ? `No se pudieron cargar los sondeos: ${esc(m.error)}` : 'Cargando los sondeos…'}</p>`;
  const es = m.data.estaciones.filter((e) => e.sondeos.length), e = es.find((x) => x.id === m.id);
  const cab = `<div class="sec-row"><span class="ot"><span class="muted">Globos meteorológicos · ${es.length} observatorios</span>${infoBtn('p-sond', 'los sondeos')}</span></div>
  ${infoText('p-sond', '<p>Un <strong>sondeo</strong> es un globo con sensores que sube hasta unos 30 km y mide temperatura, humedad y viento. Se sueltan casi siempre a las 9 y, en pocos lugares, a las 21 (hora argentina).</p><p><strong>Cómo se lee:</strong> donde la temperatura y el punto de rocío se juntan, hay nubes. Si el aire que sube queda más caliente que el de alrededor, hay energía (<strong>CAPE</strong>). La <strong>tapa</strong> (CIN) es lo que frena a las tormentas para arrancar. La <strong>cortante</strong> es cuánto cambia el viento con la altura: con mucha, se organizan. En el hemisferio sur, la <strong>helicidad</strong> negativa favorece la rotación.</p><p>Datos medidos por el SMN (Argentina), la DMC (Chile), la DMH (Paraguay) y la red de Brasil, republicados por la NOAA. Uruguay no tiene sondeos publicados ahí.</p>')}`;
  if (e) return `${cab}${ficha(m, e, e.sondeos.find((s) => s.t === m.t)?.t ?? e.sondeos[0].t)}`;
  const xs = es.map((q) => ({ q, d: m.punto ? kmEntre(m.punto, q) : null })).sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
  if (!xs.length) return `${cab}<p class="empty-msg muted">Todavía no llegó ningún sondeo.</p>`;
  return `${cab}<ul class="rio-l">${xs.map(({ q, d }) => {
    const s = q.sondeos[0], viejo = m.now - Date.parse(s.t) > 26 * 3600_000;
    return `<li><button type="button" class="rio-fila" data-sond="${q.id}" style="--c:${viejo ? '#94a3b8' : capeColorSondeo(s.cape)}"><span class="rio-n"><strong>${esc(q.nombre)}</strong><span class="muted">${PAISES[q.pais].bandera} ${esc(cuandoSondeo(s.t, m.now))}${d !== null ? ` · a ${n0(d)} km` : ''}</span></span>
      <span class="rio-v">${s.cape !== null ? `<b>${n0(s.cape)}</b><span class="rio-d">CAPE, ${capeTexto(s.cape)}</span>` : '<span class="rio-d">no llegó alto</span>'}</span></button></li>`;
  }).join('')}</ul>`;
}
