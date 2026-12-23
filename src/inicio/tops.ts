/** Pestaña «Tops»: rankings de lo que midieron las estaciones y los ríos. Se baja recién al entrar. */
import type { DatoTop, FilaTop, PeriodoTop, TopsResponse, ValorTop, ZonaTop } from '../../shared/tops.ts';
import { alDia, type EstacionRio, type RiosResponse } from '../../shared/rios.ts';
import { LLUVIA, TEMPS, VIENTO, banda } from '../estaciones/ver.ts';
import { colorVista, vistaRio } from '../rios/ver.ts';
import { esc } from '../ui/panel.ts';

type Punto = { lon: number; lat: number };
export interface TopsCtx {
  lugar(): Punto | null;
  abrirEstacion(f: { id: string; lon: number; lat: number }): void;
  abrirRio(id: string): void;
}
type Zona = 'todas' | 'cerca' | ZonaTop;
export const ZONA_NOMBRE: Record<ZonaTop, string> = { AR: 'Argentina', UY: 'Uruguay', PY: 'Paraguay', CL: 'Chile', BR: 'Sur de Brasil', AQ: 'Antártida' };
const PERIODOS: [PeriodoTop, string][] = [['ahora', 'Ahora'], ['24h', '24 horas'], ['ayer', 'Ayer'], ['7d', '7 días'], ['30d', '30 días'], ['anio', '1 año']];
/** Radio de «Cerca tuyo» (km). */
const CERCA = 300;
const CORTOS = 10;

const n1 = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ',')).replace('-', '−');
const grados = (v: number) => `${n1(v)} °C`;
const kmh = (v: number) => `${Math.round(v)} km/h`;
interface Dato {
  id: string;
  k: DatoTop;
  nombre: string;
  corto: string;
  /** El que gana: el más bajo. */
  menor?: boolean;
  tx(v: number): string;
  color(v: number): string;
  /** Desde cero tiene sentido una barra. */
  barra?: boolean;
  vale?(v: number): boolean;
  que: string;
}
const cT = (v: number) => TEMPS[banda(v, TEMPS)][1], cV = (v: number) => VIENTO[banda(v, VIENTO)][1];
export const DATOS: Dato[] = [
  { id: 'max', k: 'max', nombre: 'Lo más caluroso', corto: 'Calor', tx: grados, color: cT, que: '' },
  { id: 'min', k: 'min', nombre: 'Lo más frío', corto: 'Frío', menor: true, tx: grados, color: cT, que: '' },
  { id: 'mm', k: 'mm', nombre: 'Donde más llovió', corto: 'Lluvia', tx: (v) => `${n1(v)} mm`, color: (v) => LLUVIA[banda(v, LLUVIA)][1], barra: true, vale: (v) => v > 0, que: 'El SMN no publica la lluvia hora por hora: salen la Red Hidrológica e INUMET. Una tormenta puede dejar mucha más agua donde no hay pluviómetro.' },
  { id: 'raf', k: 'raf', nombre: 'Las ráfagas más fuertes', corto: 'Ráfagas', tx: kmh, color: cV, barra: true, que: 'Las informan casi solo los aeropuertos y algunas estaciones uruguayas.' },
  { id: 'viento', k: 'viento', nombre: 'Viento sostenido más fuerte', corto: 'Viento', tx: kmh, color: cV, barra: true, vale: (v) => v > 0, que: 'El promedio de unos minutos, sin contar las ráfagas.' },
  { id: 'amp', k: 'amp', nombre: 'Mayor diferencia en un día', corto: 'Frío y calor el mismo día', tx: grados, color: () => 'var(--accent)', barra: true, que: 'Cuánto hubo entre la mínima y la máxima de un mismo día. Con aire seco y cielo despejado es más grande.' },
  { id: 'sens', k: 'sens', nombre: 'Mayor sensación térmica', corto: 'Sensación', tx: grados, color: cT, que: 'Calor con humedad. La del SMN donde la publica; en las demás se calcula.' },
  { id: 'rocio', k: 'rocio', nombre: 'El aire más pesado', corto: 'Aire pesado', tx: grados, color: cT, que: 'Por punto de rocío. Desde 20 °C está pegajoso y las tormentas tienen mucho combustible.' },
  { id: 'seco', k: 'seco', nombre: 'El aire más seco', corto: 'Aire seco', menor: true, tx: (v) => `${Math.round(v)} %`, color: () => '#d97706', que: 'Humedad más baja. Con viento y calor, un fuego se propaga rápido.' },
  { id: 'sube', k: 'dt24', nombre: 'Donde más subió contra ayer', corto: 'Más subió', tx: (v) => `+${grados(v)}`, color: () => '#ea580c', barra: true, vale: (v) => v > 0, que: 'Contra la misma hora de ayer.' },
  { id: 'baja', k: 'dt24', nombre: 'Donde más bajó contra ayer', corto: 'Más bajó', menor: true, tx: grados, color: () => '#2563eb', barra: true, vale: (v) => v < 0, que: 'Contra la misma hora de ayer. Suele mostrar por dónde pasó el frente.' },
];
const GRANDES = ['max', 'min', 'mm', 'raf'];

interface DatoRio {
  id: string;
  nombre: string;
  corto: string;
  vista: string;
  de(v: number): boolean;
  menor?: boolean;
  que: string;
}
export const DATOS_RIO: DatoRio[] = [
  { id: 'crece', nombre: 'Los que más crecieron', corto: 'Más creció', vista: 'd24', de: (v) => v >= 0.01, que: 'En 24 horas. Sin el Río de la Plata (marea) ni los sensores que saltan.' },
  { id: 'baja', nombre: 'Los que más bajaron', corto: 'Más bajó', vista: 'd24', menor: true, de: (v) => v <= -0.01, que: 'En 24 horas. Sin el Río de la Plata (marea) ni los sensores que saltan.' },
  { id: 'pasado', nombre: 'Los más pasados de la alerta', corto: 'Más pasado de la alerta', vista: 'falta', de: (v) => v >= 0, que: 'Cuánto está cada puerto por arriba de su nivel de alerta oficial.' },
  { id: 'pico', nombre: 'Los que más van a subir', corto: 'Más va a subir', vista: 'pico', de: (v) => v >= 0.01, que: 'Pronóstico del INA para los próximos días. Lo hace para pocos puertos.' },
  { id: 'cerca', nombre: 'Los que están por llegar', corto: 'Por llegar a la alerta', vista: 'falta', de: (v) => v < 0, que: 'Los que están abajo de su nivel de alerta, del más cercano al más lejano.' },
  { id: 'lluvia', nombre: 'Donde más llovió cerca', corto: 'Lluvia cerca', vista: 'lluvia', de: (v) => v > 0, que: 'El pluviómetro que más sumó en 72 h a menos de 50 km. Puede ser de otra cuenca.' },
];

const km = (a: Punto, b: Punto) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;
const provCorta = (p: string) => p.replace(/^Tierra del Fuego.*/, 'Tierra del Fuego').replace(/^Ciudad Autónoma de /, '');
const donde = (f: FilaTop) => (f.prov ? provCorta(f.prov) : f.zona ? ZONA_NOMBRE[f.zona] : '');
const RED: Record<FilaTop['red'], string> = { SMN: 'SMN', METAR: 'aeropuerto', DMH: 'DMH', INUMET: 'INUMET', INA: 'Red Hidrológica' };

const F = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false, ...o });
const F_H = F({ hour: '2-digit', minute: '2-digit' }), F_DH = F({ weekday: 'short', hour: '2-digit', minute: '2-digit' }), F_D = F({ weekday: 'short', day: 'numeric' }), F_L = F({ day: 'numeric', month: 'long' }), F_LA = F({ day: 'numeric', month: 'long', year: 'numeric' });
const dia = (d: string) => new Date(`${d}T12:00:00-03:00`);
const cuando = (t: number | string, p: PeriodoTop) => (typeof t === 'string' ? (p === 'ayer' ? '' : p === '7d' ? F_D.format(dia(t)) : p === 'anio' ? F_LA.format(dia(t)) : F_L.format(dia(t))) : p === '7d' ? F_DH.format(t) : F_H.format(t));

/** Ordena y, si se pide, deja uno por provincia (o por país donde no hay provincia). */
export function ranking(filas: FilaTop[], d: Dato, uno: boolean): { f: FilaTop; x: ValorTop }[] {
  const xs = filas.flatMap((f) => (f.v[d.k] && (d.vale?.(f.v[d.k]![0]) ?? true) ? [{ f, x: f.v[d.k]! }] : []));
  xs.sort((a, b) => (a.x[0] - b.x[0]) * (d.menor ? 1 : -1));
  if (!uno) return xs;
  const ya = new Set<string>();
  return xs.filter(({ f }) => { const k = donde(f); return !ya.has(k) && !!ya.add(k); });
}
export const enZona = (zona: Zona, z: ZonaTop | null, p: Punto, yo: Punto | null) => (zona === 'todas' ? z !== 'AQ' : zona === 'cerca' ? !!yo && km(yo, p) <= CERCA : z === zona);

const chips = (attr: string, xs: [string, string][], act: string, label: string) =>
  `<div class="tp-ch" role="group" aria-label="${label}">${xs.map(([k, t]) => `<button type="button" data-${attr}="${k}" aria-pressed="${k === act}">${t}</button>`).join('')}</div>`;

export class Tops {
  private host: HTMLElement;
  private c: TopsCtx;
  private que: 'est' | 'rio' = 'est';
  private p: PeriodoTop = '24h';
  private zona: Zona = 'todas';
  private dato = 'max';
  private rio = 'crece';
  private uno = false;
  private todos = false;
  private puesto = '';
  private datos = new Map<string, { at: number; r?: TopsResponse | RiosResponse; error?: boolean }>();

  constructor(host: HTMLElement, c: TopsCtx) {
    this.host = host;
    this.c = c;
    host.addEventListener('click', (e) => this.click(e.target as HTMLElement));
  }

  /** Al entrar y cada minuto mientras se mira: pide si lo que hay es viejo. */
  ver() {
    const k = this.que === 'rio' ? 'rio' : this.p, d = this.datos.get(k);
    if (!d || Date.now() - d.at > (d.error ? 15_000 : 5 * 60_000)) void this.pedir(k);
    this.pintar();
  }

  private async pedir(k: string) {
    const antes = this.datos.get(k)?.r;
    this.datos.set(k, { at: Date.now(), r: antes });
    try {
      const r = await fetch(k === 'rio' ? '/api/rios' : `/api/estaciones/tops?p=${k}`);
      if (!r.ok) throw new Error(String(r.status));
      this.datos.set(k, { at: Date.now(), r: await r.json() });
    } catch {
      this.datos.set(k, { at: Date.now(), r: antes, error: true });
      setTimeout(() => { if (this.host.offsetParent) this.ver(); }, 16_000);
    }
    this.pintar();
  }

  private click(t: HTMLElement) {
    const d = t.closest<HTMLElement>('button')?.dataset;
    if (!d) return;
    if (d.tpE) {
      const [id, lon, lat] = d.tpE.split('|');
      return this.c.abrirEstacion({ id, lon: Number(lon), lat: Number(lat) });
    }
    if (d.tpR) return this.c.abrirRio(d.tpR);
    if (d.tpQ) this.que = d.tpQ as 'est' | 'rio';
    else if (d.tpP) this.p = d.tpP as PeriodoTop;
    else if (d.tpZ) this.zona = d.tpZ as Zona;
    else if (d.tpD) this.que === 'rio' ? (this.rio = d.tpD) : (this.dato = d.tpD);
    else if (d.tpU !== undefined) this.uno = !this.uno;
    else if (d.tpT !== undefined) this.todos = !this.todos;
    else return;
    if (d.tpT === undefined) this.todos = false;
    const foco = (['tpQ', 'tpP', 'tpZ', 'tpD', 'tpU', 'tpT'] as const).find((k) => d[k] !== undefined)!, v = d[foco];
    // Las filas de botones que se deslizan quedan donde estaban.
    const x = [...this.host.querySelectorAll('.tp-ch')].map((e) => e.scrollLeft);
    this.ver();
    this.host.querySelectorAll('.tp-ch').forEach((e, i) => (e.scrollLeft = x[i] ?? 0));
    [...this.host.querySelectorAll<HTMLElement>('button')].find((b) => b.dataset[foco] === v)?.focus({ preventScroll: true });
  }

  private pintar() {
    const html = `<h2>Tops</h2>${chips('tp-q', [['est', 'Estaciones'], ['rio', 'Ríos']], this.que, 'Qué ver').replace('tp-ch', 'tp-ch tp-seg')}${this.que === 'est' ? this.estaciones() : this.rios()}`;
    if (html === this.puesto) return;
    this.puesto = html;
    this.host.innerHTML = html;
  }

  private zonas(hay: Set<string | null>) {
    const xs: [string, string][] = [['todas', 'Todos']];
    if (this.c.lugar()) xs.push(['cerca', 'Cerca tuyo']);
    for (const [z, t] of Object.entries(ZONA_NOMBRE)) if (hay.has(z)) xs.push([z, t]);
    if (!xs.some(([z]) => z === this.zona)) this.zona = 'todas';
    return chips('tp-z', xs, this.zona, 'Dónde');
  }
  private espera(k: string) {
    return `<p class="tp-no">${this.datos.get(k)?.error ? 'Todavía no están estos datos. Probamos de nuevo en unos segundos.' : 'Armando el ranking…'}</p>`;
  }

  private estaciones() {
    const per = chips('tp-p', PERIODOS, this.p, 'Período'), r = this.datos.get(this.p)?.r as TopsResponse | undefined;
    if (!r) return per + this.espera(this.p);
    const zonas = this.zonas(new Set(r.filas.map((f) => f.zona))), yo = this.c.lugar();
    const filas = r.filas.filter((f) => enZona(this.zona, f.zona, f, yo));
    const hay = DATOS.map((d) => ({ d, xs: ranking(filas, d, false) })).filter((q) => q.xs.length);
    if (!hay.length) return `${per}${zonas}<p class="tp-no">Ninguna estación de esta zona tiene datos suficientes para este período.${this.p === '30d' || this.p === 'anio' ? ' Tantos días solo los publica el SMN, para la Argentina.' : ''}</p>`;
    const act = hay.find((q) => q.d.id === this.dato) ?? hay[0], d = act.d;
    const grandes = hay.filter((q) => GRANDES.includes(q.d.id)), otros = hay.filter((q) => !GRANDES.includes(q.d.id));
    const val = (q: Dato, x: ValorTop) => `${q.tx(x[0])}`;
    const cartas = `<div class="tp-g">${grandes.map(({ d: q, xs: [g] }) => `<button type="button" data-tp-d="${q.id}" aria-pressed="${q === d}"><span>${q.corto}</span><b>${val(q, g.x)}</b><small>${esc(g.f.nombre)}${donde(g.f) && donde(g.f) !== g.f.nombre ? `, ${donde(g.f)}` : ''}</small></button>`).join('')}</div>`;
    const lista = ranking(filas, d, this.uno), ver = lista.slice(0, this.todos ? 30 : CORTOS), tope = Math.max(...ver.map((q) => Math.abs(q.x[0])));
    const li = ver.map(({ f, x }, i) => {
      const c = cuando(x[1], this.p);
      return `<li><button type="button" data-tp-e="${esc(f.id)}|${f.lon}|${f.lat}"><i class="tp-n">${i + 1}</i><span><b>${esc(f.nombre)}</b><small>${[donde(f) === f.nombre ? '' : donde(f), c, RED[f.red]].filter(Boolean).join(' · ')}</small>${d.barra ? `<u style="width:${((Math.abs(x[0]) / tope) * 100).toFixed(0)}%;background:${d.color(x[0])}"></u>` : ''}</span><em>${d.barra ? '' : `<s style="background:${d.color(x[0])}"></s>`}${val(d, x)}${x[2] ? '<small>o más</small>' : ''}</em></button></li>`;
    }).join('');
    const mx = hay.find((q) => q.d.id === 'max')?.xs[0], mn = hay.find((q) => q.d.id === 'min')?.xs[0];
    const dif = mx && mn && mx.x[0] - mn.x[0] >= 5 && (d.id === 'max' || d.id === 'min') ? `<p class="tp-s"><b>${n1(Math.round(mx.x[0] - mn.x[0]))} °C</b> separan a ${esc(mx.f.nombre)} de ${esc(mn.f.nombre)}.</p>` : '';
    const que = [this.p === 'ahora' ? 'Solo lo medido en las últimas 2 horas.' : '', act.d.id === 'max' || act.d.id === 'min' ? (this.p === '30d' || this.p === 'anio' ? 'Extremas oficiales del SMN, solo de la Argentina.' : '') : d.que, lista.some((q) => q.x[2]) ? '«O más»: a esa estación le faltan lecturas.' : ''].filter(Boolean).join(' ');
    return `${per}${zonas}${cartas}${otros.length ? chips('tp-d', otros.map((q) => [q.d.id, q.d.corto]), d.id, 'Más rankings') : ''}
      <div class="tp-t"><h3>${d.nombre}</h3>${new Set(filas.map(donde)).size > 1 ? `<button type="button" data-tp-u aria-pressed="${this.uno}">Uno por provincia</button>` : ''}</div>
      ${dif}<ol class="tp-l">${li}</ol>
      ${lista.length > CORTOS ? `<button type="button" class="ini-sg tp-m" data-tp-t>${this.todos ? 'Ver menos' : `Ver ${Math.min(30, lista.length)}`}</button>` : ''}
      ${que ? `<p class="ini-fte">${que}</p>` : ''}${this.marcas(r)}${this.porDia(r)}
      <details class="tp-c"><summary>Cómo se arma</summary><p>Sale de estaciones oficiales: SMN, Red Hidrológica (INA), aeropuertos, INUMET y DMH. No están todas las que existen, así que es el top de lo que se publica, no un récord oficial.</p><p>Para dar la máxima o la mínima de un día se piden al menos 12 horas con datos. Se dejan afuera las que marcan muy distinto a sus vecinas. Los sensores de la Red Hidrológica no tienen el mismo control que los del SMN.</p><p>Las bases de la Antártida van aparte: ganarían siempre el frío.</p></details>`;
  }

  private marcas(r: TopsResponse) {
    const xs = (r.marcas ?? []).filter(() => this.zona === 'todas' || this.zona === 'AR').slice(0, 6);
    if (!xs.length) return '';
    return `<h3 class="tp-h">No pasaba hace mucho</h3><ul class="tp-k">${xs.map((m) => `<li><b>${esc(m.nombre)}: ${grados(m.v)}</b><span>${m.que === 'max' ? 'Su día más caluroso' : 'Su día más frío'} ${m.desde ? `desde el ${F_LA.format(dia(m.desde))}` : 'en un año'}</span></li>`).join('')}</ul><p class="ini-fte">${r.marcasDe ? `Extremas oficiales del SMN del ${F_L.format(dia(r.marcasDe))}. ` : ''}Se compara con el último año, no con toda la historia.</p>`;
  }

  private porDia(r: TopsResponse) {
    const z = this.zona;
    if (!r.dias || z === 'cerca') return '';
    const c = (x: { nombre: string; v: number } | undefined, tx: (v: number) => string) => (x ? `<b>${tx(x.v)}</b><small>${esc(x.nombre)}</small>` : '<small>sin datos</small>');
    return `<h3 class="tp-h">Quién ganó cada día</h3><div class="tp-w"><table><thead><tr><th>Día</th><th>Calor</th><th>Frío</th><th>Lluvia</th><th>Ráfaga</th></tr></thead><tbody>${r.dias.map((q, i) => { const o = q.zonas[z] ?? {}; return `<tr><th>${i ? F_D.format(dia(q.d)) : 'Hoy'}</th><td>${c(o.max, grados)}</td><td>${c(o.min, grados)}</td><td>${c(o.mm, (v) => `${n1(v)} mm`)}</td><td>${c(o.raf, kmh)}</td></tr>`; }).join('')}</tbody></table></div>`;
  }

  private rios() {
    const r = this.datos.get('rio')?.r as RiosResponse | undefined;
    if (!r) return this.espera('rio');
    const now = Date.now(), yo = this.c.lugar();
    const es = r.estaciones.filter((e) => alDia(e, now)), zonas = this.zonas(new Set(es.map((e) => e.pais)));
    const de = es.filter((e) => (this.zona === 'cerca' ? e.lat !== null && enZona('cerca', e.pais, e as Punto, yo) : enZona(this.zona, e.pais, { lon: 0, lat: 0 }, yo)));
    const rank = (d: DatoRio) => {
      const x = vistaRio(d.vista);
      return de.flatMap((e) => { const v = x.de(e, now); return v !== null && d.de(v) ? [{ e, v }] : []; }).sort((a, b) => (a.v - b.v) * (d.menor ? 1 : -1));
    };
    const hay = DATOS_RIO.map((d) => ({ d, xs: rank(d) })).filter((q) => q.xs.length);
    if (!hay.length) return `${zonas}<p class="tp-no">Ahora no hay ríos con estos datos en esta zona.</p>`;
    const act = hay.find((q) => q.d.id === this.rio) ?? hay[0], x = vistaRio(act.d.vista);
    const ver = act.xs.slice(0, this.todos ? 30 : CORTOS), tope = Math.max(...ver.map((q) => Math.abs(q.v)));
    const lugar = (e: EstacionRio) => `${esc(e.rio)}${e.pais === 'AR' ? '' : ` · ${ZONA_NOMBRE[e.pais]}`}`;
    const suben = de.filter((e) => (e.d24 ?? 0) >= 0.05).length, bajan = de.filter((e) => (e.d24 ?? 0) <= -0.05).length, altos = de.filter((e) => (e.estado ?? 0) >= 2).length;
    return `${zonas}<p class="tp-s"><b>${altos}</b> ${altos === 1 ? 'estación está' : 'estaciones están'} en alerta o más. En 24 h subieron ${suben} y bajaron ${bajan}.</p>
      <div class="tp-g">${hay.slice(0, 4).map(({ d, xs: [g] }) => `<button type="button" data-tp-d="${d.id}" aria-pressed="${d === act.d}"><span>${d.corto}</span><b>${vistaRio(d.vista).tx(g.v)}</b><small>${esc(g.e.nombre)}, ${lugar(g.e)}</small></button>`).join('')}</div>
      ${hay.length > 4 ? chips('tp-d', hay.slice(4).map((q) => [q.d.id, q.d.corto]), act.d.id, 'Más rankings') : ''}
      <div class="tp-t"><h3>${act.d.nombre}</h3></div>
      <ol class="tp-l">${ver.map(({ e, v }, i) => `<li><button type="button" data-tp-r="${esc(e.id)}"><i class="tp-n">${i + 1}</i><span><b>${esc(e.nombre)}</b><small>${[lugar(e), e.t ? (e.dia ? `lectura del ${F_D.format(dia(e.t.slice(0, 10)))}` : F_DH.format(Date.parse(e.t))) : ''].filter(Boolean).join(' · ')}</small><u style="width:${((Math.abs(v) / tope) * 100).toFixed(0)}%;background:${colorVista(e, v, x)}"></u></span><em>${x.tx(v)}</em></button></li>`).join('')}</ol>
      ${act.xs.length > CORTOS ? `<button type="button" class="ini-sg tp-m" data-tp-t>${this.todos ? 'Ver menos' : `Ver ${Math.min(30, act.xs.length)}`}</button>` : ''}
      <p class="ini-fte">${act.d.que} Datos del INA, la DMH de Paraguay y el SGB de Brasil.</p>`;
  }
}
