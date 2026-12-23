/** Pestaña Sondeos: los globos meteorológicos de la zona, con el diagrama y lo que significa. */
import type { PerfilResponse, SondeosResponse } from '../../shared/sondeos.ts';
import { n0, n1 } from '../inicio/texto.ts';
import { esc } from '../ui/panel.ts';
import { infoBtn, infoText } from '../ui/info.ts';
import { PAISES } from '../warnings/logic.ts';
import { kmEntre } from '../rios/logic.ts';
import { bulbo, enP, es, levantamiento, type Parcela } from '../../shared/sondeo-calc.ts';
import { CAPAS, hodografa } from './hodografa.ts';
import { dibujar, parcelaElegida } from './skewt.ts';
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

const RUMBOS = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
/** «23 nudos hacia el noreste». */
const hacia = (r: { u: number; v: number } | null) => (r ? `${kt(Math.hypot(r.u, r.v))} hacia el ${RUMBOS[Math.round((((Math.atan2(r.u, r.v) * 180) / Math.PI + 360) % 360) / 45) % 8]}` : '—');
const SERVICIO = { AR: 'SMN', CL: 'DMC', PY: 'DMH', BR: 'Red de Brasil' } as const;
const grados = (n: number, a: string, b: string) => `${Math.abs(n).toFixed(2).replace('.', ',')}° ${n < 0 ? a : b}`;

let abierto = false;
export const alAbrir = (si: boolean) => (abierto = si);

/** Las tres parcelas una al lado de la otra, como en un parte de observatorio. */
function parcelas(c: ReturnType<typeof dibujar>['c'], alt: number) {
  const ps: (Parcela | null)[] = [c.sup, c.mez, c.mas];
  if (!c.mez) return '';
  const fila = (n: string, q: string, v: (p: Parcela) => string) => `<tr><th scope="row">${n}<i>${q}</i></th>${ps.map((p) => `<td>${p ? v(p) : '—'}</td>`).join('')}</tr>`;
  const km1 = (m: number | null) => (m === null ? '—' : n1((m + alt) / 1000));
  return `<table class="sk-tab"><thead><tr><td></td><th scope="col">Del suelo</th><th scope="col">Mezclada</th><th scope="col">Más inestable</th></tr></thead><tbody>
    ${fila('CAPE', 'energía, J/kg', (p) => `<b style="--c:${capeColorSondeo(p.cape)}">${n0(p.cape)}</b>`)}
    ${fila('CIN', 'tapa, J/kg', (p) => (p.pLfc === null ? '—' : n0(p.cin)))}
    ${fila('LI', 'a 500 hPa, °C', (p) => { const l = levantamiento(c.perfil, p); return l === null ? '—' : n1(l); })}
    ${fila('LCL', 'base, km', (p) => km1(p.lcl))}${fila('LFC', 'arranque, km', (p) => km1(p.lfc))}${fila('EL', 'techo, km', (p) => km1(p.el))}</tbody></table>`;
}

function niveles(d: PerfilResponse, c: ReturnType<typeof dibujar>['c']) {
  const s = c.perfil[0];
  if (!s) return '';
  const viento = (p: number) => { const n = d.sondeo.niveles.filter((q) => q.dir !== null && Math.abs(q.p - p) <= Math.max(2, p * 0.015)).sort((a, b) => Math.abs(a.p - p) - Math.abs(b.p - p))[0]; return n ? `${n0(n.dir!)}° / ${n0(n.v! / 0.514444)}` : '—'; };
  const ps = [s.p, ...[1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100].filter((p) => p < s.p - 3 && enP(c.perfil, p, 't') !== null)];
  return `<details class="sk-niv"${abierto ? ' open' : ''}><summary>Tabla de niveles</summary><table class="sk-tab"><thead><tr><th scope="col">hPa</th><th scope="col">Altura m</th><th scope="col">Temp. °C</th><th scope="col">Rocío °C</th><th scope="col">Hum. %</th><th scope="col">Viento ° / nudos</th></tr></thead><tbody>${ps.map((p) => {
    const t = enP(c.perfil, p, 't')!, td = enP(c.perfil, p, 'td')!;
    return `<tr><th scope="row">${n0(p)}</th><td>${n0(enP(c.perfil, p, 'z')! + d.estacion.alt)}</td><td>${n1(t)}</td><td>${n1(td)}</td><td>${n0(Math.min(100, (100 * es(td)) / es(t)))}</td><td>${viento(p)}</td></tr>`;
  }).join('')}</tbody></table></details>`;
}

function ficha(m: SondeosModel, e: SondeosResponse['estaciones'][0], t: string) {
  const r = m.perfil!(e.id, t), lista = e.sondeos;
  const horas = `<nav class="times sk-h" aria-label="Sondeos de ${esc(e.nombre)}">${lista.map((s) => `<button type="button" class="tchip" data-sond-t="${s.t}" aria-pressed="${s.t === t}">${cuandoSondeo(s.t, m.now, true)}</button>`).join('')}</nav>`;
  const cab = `<div class="rio-fh"><div><h3>${esc(e.nombre)}</h3><span class="muted">${PAISES[e.pais].bandera} Globo de ${esc(cuandoSondeo(t, m.now))}</span><span class="muted small sk-id">${SERVICIO[e.pais]} · estación ${e.id} · ${grados(e.lat, 'S', 'N')}, ${grados(e.lon, 'O', 'E')} · ${n0(e.alt)} m · ${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)} ${t.slice(11, 13)} UTC</span></div><button type="button" class="link" data-sond="">Ver todos</button></div>`;
  if (!r.d) return `<section class="rio-ficha sk-ficha">${cab}${horas}<p class="muted small sk-carga">${r.error ? `No se pudo cargar: ${esc(r.error)}` : 'Cargando el sondeo…'}</p></section>`;
  const { c, svg } = dibujar(r.d), L = lectura(c), s = r.d.sondeo;
  const viejo = m.now - Date.parse(t) > 26 * 3600_000;
  const fila = (k: string, v: string, h = '') => `<li><span>${k}</span><b>${v}</b>${h ? `<i>${h}</i>` : ''}</li>`;
  const g = c.mez && c.mas, ho = hodografa(r.d, c), ini = c.perfil[0], q = parcelaElegida(), pa = c[q];
  const op = (k: string, n: string) => `<button type="button" data-sk-parc="${k}" aria-pressed="${k === q}">${n}</button>`;
  const mt = (z: number | null) => (z === null ? '—' : z > 0 ? km(z, e.alt) : 'en el suelo');
  const lista2 = (t: string, xs: string) => (xs.trim() ? `<h4 class="sec">${t}</h4><ul class="sk-v2">${xs}</ul>` : '');
  const si = (v: number | null, k: string, x: (v: number) => string, h: (v: number) => string = () => '') => (v === null ? '' : fila(k, x(v), h(v)));
  return `<section class="rio-ficha sk-ficha" style="--c:${capeColorSondeo(c.mez?.cape ?? null)}">${cab}${horas}
    <p class="sk-dice"><strong>${L.titulo}</strong><br>${L.texto}</p>
    <div class="sk-caja"><h4 class="sec">Temperatura y humedad (Skew-T)</h4>
      ${g ? `<div class="seg" role="group" aria-label="Aire que sube">${op('sup', 'Del suelo')}${op('mez', 'Mezclado')}${op('mas', 'Más inestable')}</div>` : ''}
      <p class="sk-lee" data-sk-lee>Pasá el dedo o el mouse por el dibujo para leer cada altura</p>${svg}
      <p class="sk-ley"><span><i class="a"></i>Temperatura</span><span><i class="b"></i>Punto de rocío</span><span><i class="w"></i>Bulbo húmedo</span>${g ? '<span><i class="p"></i>Aire que sube</span>' : ''}${pa && pa.cape >= 1 ? '<span><i class="e"></i>Energía (CAPE)</span><span><i class="n"></i>Tapa (CIN)</span>' : ''}</p></div>
    <div class="sk-caja"><h4 class="sec"><span class="ot">Viento con la altura (hodógrafa)${infoBtn('p-hodo', 'la hodógrafa')}</span></h4>
      ${infoText('p-hodo', '<p>Es el viento visto desde arriba. Cada punto de la línea es una altura: cuanto más lejos del centro, más fuerte sopla, y el lado dice <strong>hacia dónde va</strong>. Los aros son nudos.</p><p><strong>Línea larga:</strong> el viento cambia mucho con la altura y las tormentas se organizan. <strong>Línea curva cerca del suelo:</strong> ayuda a que giren.</p><p><strong>Izquierda y Derecha</strong> son hacia dónde irían las superceldas (método de Bunkers). Acá, en el hemisferio sur, suele ser más fuerte la que se desvía a la izquierda. La zona sombreada es la helicidad de 0 a 3 km para esa.</p>')}
      ${ho ? `${ho}<p class="sk-ley ho-ley">${CAPAS.map((n, i) => `<span><i class="c${i}"></i>${n}</span>`).join('')}</p>` : '<p class="muted small">Este globo no mandó viento suficiente para dibujarla.</p>'}</div>
    ${g ? `<h4 class="sec">Energía según de dónde sube el aire</h4>${parcelas(c, e.alt)}` : ''}
    ${lista2('Viento', si(c.cort1, 'Cortante 0–1 km', kt) + si(c.cort3, 'Cortante 0–3 km', kt) + si(c.cort6, 'Cortante 0–6 km', kt, (v) => (v >= 18 ? 'alcanza para superceldas' : '')) + si(c.hel1, 'Helicidad 0–1 km', (v) => `${n0(v)} m²/s²`) + si(c.hel3, 'Helicidad 0–3 km', (v) => `${n0(v)} m²/s²`, () => 'para la que se desvía a la izquierda: negativa favorece que gire') + (c.media ? fila('Viento medio 0–6 km', hacia(c.media)) + fila('Supercelda a la izquierda', hacia(c.izq)) + fila('Supercelda a la derecha', hacia(c.der)) : ''))}
    ${lista2('Temperatura y humedad', (ini ? fila('En el suelo', `${n1(ini.t)} °C, rocío ${n1(ini.td)} °C`, `bulbo húmedo ${n1(bulbo(ini.t, ini.td, ini.p))} °C`) : '') + si(c.agua, 'Agua en la columna', (v) => `${n0(v)} mm`) + si(c.grad75, 'Gradiente 700–500 hPa', (v) => `${n1(v)} °C/km`) + fila('Altura de 0 °C', mt(c.cero)) + fila('Altura de −10 °C', mt(c.m10)) + fila('Altura de −20 °C', mt(c.m20)))}
    ${lista2('Índices clásicos', si(c.dcape, 'DCAPE', (v) => `${n0(v)} J/kg`, () => 'energía del aire que baja: cuanta más, más fuertes pueden ser las ráfagas') + si(c.k, 'Índice K', (v) => `${n0(v)} °C`) + si(c.tt, 'Total de Totales', (v) => `${n0(v)} °C`) + si(c.sho, 'Showalter', (v) => `${n1(v)} °C`, (v) => (v < 0 ? 'inestable' : 'estable')))}
    ${niveles(r.d, c)}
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
