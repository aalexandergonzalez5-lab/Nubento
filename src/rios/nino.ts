/** Pestaña Ríos, «El Niño»: cómo está el Pacífico, contra los Niños más fuertes, y la crecida de cada puerto contra las que dejaron. */
import { inicioTemporada, PASO, temporada, type Crecida, type Enso, type NinoResponse, type PuertoNino } from '../../shared/nino.ts';
import { esActual, metros, type EstacionRio } from '../../shared/rios.ts';
import { esc } from '../ui/panel.ts';

const W = 340, H = 206, L = 32, R = 10, T = 14, B = 22;
const MESES = ['jul', 'ago', 'sep', 'oct', 'nov', 'dic', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep'];
const LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAY = 86400_000;
const n1 = (v: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(1).replace('.', ',');
const n2 = (v: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(2).replace('.', ',');
const mesDe = (dia: string) => `${LARGO[Number(dia.slice(5, 7)) - 1]} de ${dia.slice(0, 4)}`;

/** Una línea de un gráfico: la de ahora va gruesa; las de antes, finas y con su color. */
interface Linea { n: string; ahora: boolean; x: (number | null)[] }
interface Graf { id: string; lineas: Linea[]; y0: number; y1: number; paso: number; niveles: { t: string; v: number; c: string }[]; tx(v: number): string; cuando(k: number): string; marcas: [number, string][]; n: number }

const clase = (g: Graf, l: Linea) => (l.ahora ? 'a' : `p${g.lineas.filter((q) => !q.ahora).indexOf(l)}`);
const X = (g: Graf, k: number) => L + (k / (g.n - 1)) * (W - L - R), Y = (g: Graf, v: number) => T + (1 - (v - g.y0) / (g.y1 - g.y0)) * (H - T - B);

function grafico(g: Graf, alt: string): string {
  const f = (v: number) => v.toFixed(1);
  let eje = '';
  for (let v = Math.ceil(g.y0 / g.paso) * g.paso; v <= g.y1 + 1e-6; v += g.paso) eje += `<line x1="${L}" x2="${W - R}" y1="${f(Y(g, v))}" y2="${f(Y(g, v))}" class="rg"/><text x="${L - 5}" y="${f(Y(g, v) + 3.5)}" text-anchor="end">${String(Math.round(v * 10) / 10).replace('.', ',').replace('-', '−')}</text>`;
  eje += g.marcas.map(([k, t]) => `<text x="${f(X(g, k))}" y="${H - 6}" text-anchor="middle">${t}</text>`).join('');
  const nv = g.niveles.map((n) => `<line x1="${L}" x2="${W - R}" y1="${f(Y(g, n.v))}" y2="${f(Y(g, n.v))}" stroke="${n.c}" class="rn"/>`).join('');
  const linea = (l: Linea) => {
    let d = '', sigue = false;
    l.x.forEach((v, k) => { if (v === null) { sigue = false; return; } d += `${sigue ? 'L' : 'M'}${f(X(g, k))} ${f(Y(g, v))}`; sigue = true; });
    const u = l.x.findLastIndex((v) => v !== null);
    return `<path d="${d}" class="nl ${clase(g, l)}"/>${l.ahora && u >= 0 ? `<circle cx="${f(X(g, u))}" cy="${f(Y(g, l.x[u]!))}" r="4.5" class="nl-u"/>` : ''}`;
  };
  // El nivel se nombra al final, arriba de todo, para que ninguna línea lo tape.
  const rot = g.niveles.map((n, i) => `<text x="${W - R - 2}" y="${f(Y(g, n.v) + (g.niveles.some((o, j) => j !== i && o.v > n.v && Y(g, n.v) - Y(g, o.v) < 13) ? 11 : -4))}" text-anchor="end" class="rnt">${n.t}</text>`).join('');
  const orden = [...g.lineas].sort((a, b) => Number(a.ahora) - Number(b.ahora));
  return `<div class="rio-graf"><p class="nl-k"><b data-nino-lee></b>${[...orden].reverse().map((l) => `<span><i class="${clase(g, l)}"></i>${l.ahora ? `Ahora (${l.n})` : l.n}<em data-nino-v="${l.n}"></em></span>`).join('')}</p>
    <svg viewBox="0 0 ${W} ${H}" class="rio-svg" data-nino-graf="${esc(g.id)}" role="img" aria-label="${esc(alt)}">${eje}${nv}${orden.map(linea).join('')}${rot}<line data-nino-cur hidden y1="${T}" y2="${H - B}" class="ra"/></svg></div>`;
}

function grafEnso(e: Enso): Graf {
  const vs = e.anios.flatMap((a) => a.x.filter((v): v is number => v !== null)), hoy = e.anios.reduce((a, b) => (b.n > a.n ? b : a));
  return { id: 'enso', n: 12, y0: Math.min(-0.5, Math.floor(Math.min(...vs) * 2) / 2), y1: Math.ceil((Math.max(...vs) + 0.1) * 2) / 2, paso: 0.5, niveles: [], tx: (v) => `${v > 0 ? '+' : ''}${n2(v)} °C`, cuando: (k) => `Trimestre de ${LARGO[(k + 6) % 12]}`, marcas: MESES.slice(0, 12).map((m, k) => [k, m]), lineas: e.anios.map((a) => ({ n: a.n, x: a.x, ahora: a === hoy })) };
}

function grafPuerto(p: PuertoNino, e: EstacionRio | null, now: number): Graf {
  const ini = inicioTemporada(now), hoy = conHoy(p, e, now), n = p.hist[0].x.length;
  const lineas: Linea[] = [...p.hist.map((h) => ({ n: h.n, x: h.x, ahora: false })), ...(hoy ? [{ n: hoy.n, x: hoy.x, ahora: true }] : [])];
  const vs = lineas.flatMap((l) => l.x.filter((v): v is number => v !== null)), hi = Math.max(...vs, e?.evac ?? 0), lo = Math.min(...vs), t0 = Date.parse(`${ini}T12:00:00Z`);
  const paso = hi - lo > 8 ? 2 : 1;
  return {
    id: p.id, n, y0: Math.floor(lo / paso) * paso, y1: hi + (hi - lo) * 0.06, paso, tx: metros, lineas,
    niveles: [...(e?.alerta ? [{ t: 'Alerta', v: e.alerta, c: '#f97316' }] : []), ...(e?.evac ? [{ t: 'Evacuación', v: e.evac, c: '#dc2626' }] : [])],
    cuando: (k) => { const d = new Date(t0 + (k * PASO + 1) * DAY); return `${d.getUTCDate()} de ${LARGO[d.getUTCMonth()]}`; },
    marcas: MESES.flatMap((m, i) => (i % 2 ? [] : [[Math.round((Date.UTC(2026, 6 + i, 15) - Date.UTC(2026, 6, 1)) / DAY / PASO), m] as [number, string]])).filter(([k]) => k < n - 2),
  };
}

/** La crecida de esta temporada con la lectura de ahora. */
export function conHoy(p: PuertoNino, e: EstacionRio | null, now: number): Crecida | null {
  const ini = inicioTemporada(now), a = p.ahora?.n === temporada(ini) ? p.ahora : null;
  if (!e || e.h === null || !e.t || !esActual(e, now)) return a;
  const k = Math.floor((Date.parse(e.t) - Date.parse(`${ini}T00:00:00-03:00`)) / (PASO * DAY)), x = [...(a?.x ?? [])];
  while (x.length <= k) x.push(null);
  x[k] = Math.max(x[k] ?? -99, e.h);
  return e.h > (a?.max ?? -99) ? { n: temporada(ini), max: e.h, dia: e.t.slice(0, 10), x } : { ...a!, x };
}

const cmx = (d: number) => (d >= 1 ? metros(d) : `${Math.round(d * 100)} cm`);
/** Lo de hoy contra los picos de antes, en una frase. */
export function contra(h: number, hist: Crecida[]): string {
  const xs = [...hist].sort((a, b) => b.max - a.max), pasados = xs.filter((c) => h > c.max), falta = xs.filter((c) => h <= c.max).at(-1);
  const p = pasados.length ? `Ya está más alto que el pico de ${pasados.map((c) => c.n).join(' y ')}. ` : '';
  return falta ? `${p}Le ${falta.max - h >= 0.995 && falta.max - h < 1.005 ? 'falta' : 'faltan'} ${cmx(falta.max - h)} para el pico de ${falta.n}.` : `${p}Es más que en todas las crecidas que se comparan.`;
}

function puertoHtml(m: NinoModel, p: PuertoNino): string {
  const e = m.estaciones.find((q) => q.id === p.id) ?? null, h = e && e.h !== null && esActual(e, m.now) ? e.h : null;
  const filas = [...p.hist.map((c) => ({ t: c.n, s: mesDe(c.dia), v: c.max, a: false })), ...(h !== null ? [{ t: 'Hoy', s: 'última lectura', v: h, a: true }] : [])].sort((a, b) => b.v - a.v), mx = Math.max(...filas.map((q) => q.v));
  const g = grafPuerto(p, e, m.now), i = p.hist.map((_, k) => `p${k}`);
  return `${h !== null ? `<p class="nn-d"><b>${metros(h)}</b> hoy en ${esc(e!.nombre)}. ${contra(h, p.hist)}</p>` : '<p class="muted small">Ahora no hay una lectura reciente de este puerto.</p>'}
  ${grafico(g, `Altura del río en ${nombre(p)} desde julio, contra ${p.hist.map((c) => c.n).join(', ')}`)}
  <h4 class="nn-h">Hasta dónde llegó cada una</h4>
  <ul class="nn-b">${filas.map((q) => `<li${q.a ? ' class="a"' : ''}><span><b>${q.t}</b><small>${q.s}</small></span><i><u class="${q.a ? 'a' : i[p.hist.findIndex((c) => c.n === q.t)]}" style="width:${((Math.max(0, q.v) / mx) * 100).toFixed(1)}%"></u></i><strong>${metros(q.v)}</strong></li>`).join('')}</ul>
  ${e?.evac ? `<p class="muted small">Alerta: ${metros(e.alerta!)}. Evacuación: ${metros(e.evac)}.</p>` : ''}
  ${e ? `<button type="button" class="mh-more" data-rio="${esc(e.id)}">Ver la ficha de ${esc(e.nombre)}, con el pronóstico</button>` : ''}`;
}

const PUERTO: Record<string, string> = { 'ina-19': 'Corrientes', 'ina-29': 'Paraná', 'ina-30': 'Santa Fe', 'ina-34': 'Rosario', 'ina-72': 'Paso de los Libres', 'ina-79': 'Concordia' };
const nombre = (p: PuertoNino) => PUERTO[p.id] ?? p.id;

export interface NinoModel { data: NinoResponse | null; error: boolean; estaciones: EstacionRio[]; puerto: string; now: number }

/** La fuerza, por el índice de los trimestres: los cortes que se usan siempre (0,5, 1, 1,5 y 2 °C). */
export const FUERZA: [number, string][] = [[0.5, 'Débil'], [1, 'Moderado'], [1.5, 'Fuerte'], [2, 'Muy fuerte']];
export function ensoHtml(e: Enso): string {
  const [dia, v] = e.semanas.at(-1)!, d = new Date(`${dia}T12:00:00Z`), i = e.indice, abs = i ? Math.abs(i.v) : 0, k = FUERZA.findLastIndex(([x]) => abs >= x);
  const cual = e.que === 'La Niña' ? 'frío' : 'caliente';
  return `<section class="nn-c"><p class="nn-e">${esc(e.estado)}</p>
    <p class="nn-n"><b>${v > 0 ? '+' : ''}${n1(v)} °C</b><span>${v >= 0 ? 'más caliente' : 'más frío'} que lo normal está el Pacífico ecuatorial central (semana del ${d.getUTCDate()} de ${LARGO[d.getUTCMonth()]})</span></p>
    ${i && e.que ? `<div class="nn-t" role="img" aria-label="Fuerza: ${k < 0 ? 'todavía sin llegar a débil' : FUERZA[k][1].toLowerCase()}"><div>${FUERZA.map(([, t], q) => `<span${q === k ? ' class="on"' : ''}><i></i>${t}</span>`).join('')}</div></div><p class="muted small">Qué tan ${cual} viene, por el índice de tres meses de la NOAA: ${i.v > 0 ? '+' : ''}${n2(i.v)} °C (${esc(i.trimestre)}). Descuenta lo que se calentó todo el trópico, por eso da menos que el número de arriba.</p>` : ''}
    <p>${esc(e.dice)} <span class="muted small">Informe de la NOAA del ${esc(e.fecha)}.</span></p></section>
  <h3 class="rio-h">Este contra los tres más fuertes</h3>
  ${grafico(grafEnso(e), `Índice de El Niño de julio a junio, este año contra ${e.anios.slice(0, 3).map((a) => a.n).join(', ')}`)}
  <p class="muted small">Tocá el gráfico para ver los valores. Cada punto es el promedio de tres meses.</p>`;
}

export function ninoHtml(m: NinoModel): string {
  if (!m.data) return `<p class="empty-msg muted">${m.error ? 'No se pudieron cargar los datos de El Niño. Probamos de nuevo en unos segundos.' : 'Cargando los datos de El Niño… La primera vez tarda un poco.'}</p>`;
  const p = m.data.puertos.find((q) => q.id === m.puerto) ?? m.data.puertos[0];
  return `${m.data.enso ? ensoHtml(m.data.enso) : '<p class="muted small">Ahora no se pudo leer el informe de la NOAA.</p>'}
  <h3 class="rio-h">La crecida, contra las de otros Niños</h3>
  <div class="ev-c" role="group" aria-label="Puerto">${m.data.puertos.map((q) => `<button type="button" data-rnp="${q.id}" aria-pressed="${q === p}">${nombre(q)}</button>`).join('')}</div>
  ${puertoHtml(m, p)}
  <h3 class="rio-h">Qué hace El Niño con nuestros ríos</h3>
  <ul class="est-lee"><li>Suele traer más lluvia al Litoral, el sur de Brasil y Uruguay, y esa agua baja por el Paraná y el Uruguay.</li><li>De las crecidas más grandes del Paraná en Corrientes, dos de cada tres fueron con El Niño y ninguna con La Niña.</li><li>Cinco de las seis mayores fueron en otoño: por eso conviene seguirlo también después del verano.</li><li>No todos los Niños dejan la misma crecida. Esto compara con el pasado, no es un pronóstico.</li></ul>
  <p class="muted small">Si vivís cerca del agua, seguí lo que digan Defensa Civil y Prefectura de tu ciudad.</p>
  <p class="muted small">Fuentes: <a href="https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_advisory/ensodisc_Sp.shtml" target="_blank" rel="noopener">NOAA</a> (El Niño), <a href="https://www.ina.gob.ar/alerta/" target="_blank" rel="noopener">INA</a> (alturas) y <a href="https://ri.conicet.gov.ar/handle/11336/147519" target="_blank" rel="noopener">Camilloni y Barros, 2003</a> (crecidas del Paraná). En Paso de los Libres y Concordia falta 1997-98: en el archivo del INA hay un tramo repetido entre los dos puertos.</p>`;
}

/** Al pasar el dedo o el mouse: el valor de cada año en ese momento. */
export function leerNino(svg: SVGSVGElement, clientX: number, m: NinoModel) {
  const id = svg.dataset.ninoGraf!, p = m.data?.puertos.find((q) => q.id === id), g = id === 'enso' ? m.data?.enso && grafEnso(m.data.enso) : p && grafPuerto(p, m.estaciones.find((q) => q.id === id) ?? null, m.now);
  if (!g) return;
  const r = svg.getBoundingClientRect(), k = Math.max(0, Math.min(g.n - 1, Math.round(((((clientX - r.left) / r.width) * W - L) / (W - L - R)) * (g.n - 1)))), caja = svg.parentElement!;
  const c = svg.querySelector<SVGLineElement>('[data-nino-cur]')!;
  c.removeAttribute('hidden');
  for (const a of ['x1', 'x2']) c.setAttribute(a, X(g, k).toFixed(1));
  caja.querySelector('[data-nino-lee]')!.textContent = g.cuando(k);
  for (const e of caja.querySelectorAll<HTMLElement>('[data-nino-v]')) { const v = g.lineas.find((l) => l.n === e.dataset.ninoV)?.x[k]; e.textContent = v === null || v === undefined ? '' : ` ${g.tx(v)}`; }
}
