/** Historial de una estación: extremas del período y gráfico (SVG, sin librerías). */
import type { DiaHist, Extremo, HistorialEstacion, Periodo, PuntoHist } from '../../shared/estaciones.ts';
import { esc } from '../ui/panel.ts';

export type Medida = 'temp' | 'viento' | 'lluvia' | 'hum' | 'presion';
export const MEDIDAS: Record<Medida, string> = { temp: 'Temperatura', viento: 'Viento', lluvia: 'Lluvia', hum: 'Humedad', presion: 'Presión' };
const PERIODO: Record<Periodo, string> = { 1: '24 h', 7: '7 días', 30: '30 días', 365: '1 año' };

const W = 340, H = 168, L = 32, R = 6, T = 8, B = 22;
const HORA = 3600_000;
const DIA = 24 * HORA;
const AR = 3 * HORA;
const SEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const n1 = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',').replace('-', '−');
const z2 = (n: number) => String(n).padStart(2, '0');
const ms = (d: string) => Date.parse(`${d}T00:00:00-03:00`);

function cuando(t: number | string, anio = false): string {
  const x = new Date((typeof t === 'string' ? ms(t) : t) - AR);
  const dia = `${SEM[x.getUTCDay()]} ${x.getUTCDate()}/${x.getUTCMonth() + 1}`;
  return typeof t === 'string' ? dia + (anio ? `/${String(x.getUTCFullYear()).slice(2)}` : '') : `${dia} ${z2(x.getUTCHours())}:${z2(x.getUTCMinutes())}`;
}

/** Una marca del gráfico: dónde va y qué dice al tocarla. */
interface Marca {
  t: number;
  /** Valor principal, y el mínimo si es un rango (temperatura por día). */
  v: number | null;
  v0?: number | null;
  raf?: number | null;
  dice: string;
}

export function marcas(h: HistorialEstacion, m: Medida): Marca[] {
  if (h.dias > 7)
    return h.porDia.flatMap((d: DiaHist): Marca[] => {
      const t = ms(d.d) + DIA / 2;
      const q = cuando(d.d, h.dias === 365);
      if (m === 'temp') return d.max === null || d.min === null ? [] : [{ t, v: d.max, v0: d.min, dice: `${q} · máx. ${n1(d.max)} °C, mín. ${n1(d.min)} °C` }];
      if (m === 'viento') return d.viento === null && d.rafaga === null ? [] : [{ t, v: d.viento, raf: d.rafaga, dice: `${q} · ${dichoViento(d.viento, d.rafaga)}` }];
      if (m === 'lluvia') return d.mm === null ? [] : [{ t, v: d.mm, dice: `${q} · ${n1(d.mm)} mm` }];
      return [];
    });
  return h.puntos.flatMap(([t, te, hu, vi, ra, mm, pr]: PuntoHist): Marca[] => {
    const q = cuando(t);
    if (m === 'viento') return vi === null && ra === null ? [] : [{ t, v: vi, raf: ra, dice: `${q} · ${dichoViento(vi, ra)}` }];
    const v = m === 'temp' ? te : m === 'hum' ? hu : m === 'lluvia' ? mm : pr;
    return v === null ? [] : [{ t, v, dice: `${q} · ${n1(v)} ${UNI[m]}` }];
  });
}
const UNI: Record<Medida, string> = { temp: '°C', viento: 'km/h', lluvia: 'mm', hum: '%', presion: 'hPa' };
const dichoViento = (v: number | null, r: number | null) => [v === null ? '' : `viento ${v} km/h`, r === null ? '' : `ráfaga ${r} km/h`].filter(Boolean).join(', ');

export const hayMedida = (h: HistorialEstacion, m: Medida) => marcas(h, m).length > 1;

function escala(h: HistorialEstacion, m: Medida, xs: Marca[]) {
  const largo = h.dias > 7;
  const t1 = Math.max(...xs.map((x) => x.t)) + (largo ? DIA / 2 : m === 'lluvia' ? HORA / 2 : 0);
  // El eje arranca donde hay datos: con poco guardado, no queda medio gráfico vacío.
  const t0 = Math.min(...xs.map((x) => x.t)) - (largo ? DIA / 2 : m === 'lluvia' ? HORA / 2 : 0);
  const vs = xs.flatMap((x) => [x.v, x.v0, x.raf]).filter((v): v is number => v !== null && v !== undefined);
  let y0 = Math.min(...vs), y1 = Math.max(...vs);
  if (m === 'lluvia' || m === 'viento') {
    y0 = 0;
    y1 = Math.max(y1 * 1.08, m === 'lluvia' ? 2 : 20);
  } else if (m === 'hum') [y0, y1] = [0, 100];
  else {
    const p = Math.max((y1 - y0) * 0.08, 1);
    y0 -= p;
    y1 += p;
  }
  return { t0, t1: Math.max(t1, t0 + HORA), y0, y1, x: (t: number) => L + ((t - t0) / (Math.max(t1, t0 + HORA) - t0)) * (W - L - R), y: (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B) };
}

const f = (n: number) => n.toFixed(1);

export function grafico(h: HistorialEstacion, m: Medida): string {
  const xs = marcas(h, m);
  if (xs.length < 2) return '<p class="muted small">No hay datos suficientes para dibujar.</p>';
  const s = escala(h, m, xs);
  const st = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200].find((p) => (s.y1 - s.y0) / p <= 5) ?? 500;
  let g = '';
  for (let v = Math.ceil(s.y0 / st) * st; v <= s.y1; v += st)
    g += `<line x1="${L}" x2="${W - R}" y1="${f(s.y(v))}" y2="${f(s.y(v))}" class="rg"/><text x="${L - 5}" y="${f(s.y(v) + 3.5)}" text-anchor="end">${n1(v)}</text>`;
  // Eje del tiempo: horas, días o meses según el largo.
  const dur = s.t1 - s.t0;
  const marca = (t: number, tx: string) => {
    const x = s.x(t);
    return x > L + 10 && x < W - 16 ? `<text x="${f(x)}" y="${H - 7}" text-anchor="middle">${tx}</text>` : '';
  };
  if (dur <= 1.5 * DIA) {
    const p = (dur > DIA / 2 ? 6 : 2) * HORA;
    for (let t = Math.ceil((s.t0 - AR) / p) * p + AR; t <= s.t1; t += p) g += marca(t, `${z2(new Date(t - AR).getUTCHours())} h`);
  } else if (dur <= 40 * DIA) {
    const cada = Math.ceil(dur / DIA / 6);
    let k = 0;
    for (let t = Math.ceil((s.t0 - AR) / DIA) * DIA + AR; t <= s.t1; t += DIA) {
      const x = new Date(t - AR);
      if (k++ % cada === 0) g += marca(t + (h.dias > 7 ? DIA / 2 : 0), dur <= 9 * DIA ? `${SEM[x.getUTCDay()]} ${x.getUTCDate()}` : `${x.getUTCDate()}/${x.getUTCMonth() + 1}`);
    }
  } else {
    const a = new Date(s.t0 - AR);
    const cada = Math.ceil(dur / (30 * DIA) / 6);
    for (let k = 1, t = 0; (t = Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + k, 1) + AR) <= s.t1; k += cada) g += marca(t, MES[new Date(t - AR).getUTCMonth()]);
  }
  let d = '';
  const paso = h.dias > 7 ? DIA : HORA;
  const ancho = Math.max(0.8, Math.min(18, (paso / (s.t1 - s.t0)) * (W - L - R) * 0.78));
  if (m === 'lluvia') {
    for (const x of xs) if (x.v) d += `<rect x="${f(s.x(x.t) - ancho / 2)}" width="${f(ancho)}" y="${f(s.y(x.v))}" height="${f(s.y(0) - s.y(x.v))}" rx="${f(Math.min(2, ancho / 3))}" class="eb"/>`;
  } else if (m === 'temp' && h.dias > 7) {
    for (const x of xs) d += `<rect x="${f(s.x(x.t) - ancho / 2)}" width="${f(ancho)}" y="${f(s.y(x.v!))}" height="${f(Math.max(1, s.y(x.v0!) - s.y(x.v!)))}" rx="${f(Math.min(3, ancho / 2))}" class="eb"/>`;
  } else {
    // La línea se corta donde faltan datos: no se inventa el tramo.
    let p = '';
    let prev = 0;
    for (const x of xs) {
      if (x.v === null) continue;
      p += `${p && x.t - prev <= 3.1 * paso ? 'L' : 'M'}${f(s.x(x.t))} ${f(s.y(x.v))}`;
      prev = x.t;
    }
    d += `<path d="${p}" class="rm"/>`;
    for (const x of xs) if (x.raf) d += `<circle cx="${f(s.x(x.t))}" cy="${f(s.y(x.raf))}" r="${xs.length > 100 ? 2 : 3}" class="ef"/>`;
  }
  const rafagas = m === 'viento' && xs.some((x) => x.raf);
  const que = m === 'temp' && h.dias > 7 ? 'De la mínima a la máxima de cada día' : m === 'lluvia' ? (h.dias > 7 ? 'mm por día' : 'mm por hora') : UNI[m];
  return `<div class="est-graf">
    <p class="est-leg">${rafagas ? '<span><i></i>Viento</span><span><i class="r"></i>Ráfaga</span>' : `<span>${que}</span>`}<b data-est-lee></b></p>
    <svg viewBox="0 0 ${W} ${H}" class="rio-svg est-svg" data-est-graf role="img" aria-label="${MEDIDAS[m]}: ${esc(PERIODO[h.dias])}">${g}${d}<line data-est-cur class="ra" y1="${T}" y2="${H - B}" hidden/></svg>
  </div>`;
}

/** Con el dedo o el mouse: qué midió en ese momento. */
export function leer(svg: SVGSVGElement, clientX: number, h: HistorialEstacion, m: Medida) {
  const xs = marcas(h, m);
  const s = escala(h, m, xs);
  const r = svg.getBoundingClientRect();
  const x = ((clientX - r.left) / r.width) * W;
  const b = xs.reduce((a, p) => (Math.abs(s.x(p.t) - x) < Math.abs(s.x(a.t) - x) ? p : a));
  const c = svg.querySelector('[data-est-cur]')!;
  c.removeAttribute('hidden');
  c.setAttribute('x1', f(s.x(b.t)));
  c.setAttribute('x2', f(s.x(b.t)));
  svg.parentElement!.querySelector('[data-est-lee]')!.textContent = b.dice;
}

/** El bloque entero, debajo de los datos de ahora. */
export function historialHtml(p: { dias: Periodo; medida: Medida; h: HistorialEstacion | null; error: string | null; periodos: Periodo[] }): string {
  const botones = `<div class="est-per" role="group" aria-label="Período">${p.periodos.map((d) => `<button type="button" data-est-dias="${d}" aria-pressed="${d === p.dias}">${PERIODO[d]}</button>`).join('')}</div>`;
  if (p.error) return `<h3>Historial</h3>${botones}<p class="muted small">No se pudo cargar: ${esc(p.error)}</p>`;
  const h = p.h;
  if (!h) return `<h3>Historial</h3>${botones}<p class="muted small est-espera">Buscando los datos…${p.dias === 365 ? ' Un año puede tardar hasta un minuto.' : ''}</p>`;
  const x = h.extremos;
  const t = (k: string, e: Extremo, u: string) => (e ? `<div><span>${k}</span><b>${n1(e[0])}<small> ${u}</small></b><span>${cuando(e[1], h.dias === 365)}</span></div>` : '');
  const tiles = [
    t('Máxima', x.max, '°C'),
    t('Mínima', x.min, '°C'),
    t('Ráfaga máxima', x.rafaga, 'km/h'),
    t('Viento máximo', x.viento, 'km/h'),
    x.mm === null ? '' : `<div><span>Lluvia total</span><b>${n1(x.mm)}<small> mm</small></b><span>en el período</span></div>`,
  ].join('');
  if (!tiles) return `<h3>Historial</h3>${botones}<p class="muted small">Todavía no hay datos guardados de este período.</p>`;
  const ms = (Object.keys(MEDIDAS) as Medida[]).filter((m) => hayMedida(h, m));
  const m = ms.includes(p.medida) ? p.medida : ms[0];
  const falta = x.rafaga ? '' : ' En este período no informó ráfagas.';
  const filas = m ? marcas(h, m).map((y) => y.dice.split(' · ')).reverse() : [];
  // Si la fuente recién empieza a guardarse, se dice desde cuándo hay.
  const corto = h.desde !== null && Date.now() - h.desde < h.dias * DIA * 0.85;
  const viento = h.vientoDesde ? ` El viento y las ráfagas, solo desde el ${cuando(h.vientoDesde)}.` : '';
  return `<h3>Historial</h3>${botones}<div class="est-ext">${tiles}</div>
  ${m ? `<div class="est-med" role="group" aria-label="Qué ver">${ms.map((k) => `<button type="button" data-est-med="${k}" aria-pressed="${k === m}">${MEDIDAS[k]}</button>`).join('')}</div>${grafico(h, m)}
  <details class="est-tabla"><summary>Ver en tabla</summary><table><tbody>${filas.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody></table></details>` : ''}
  <p class="muted small">${corto ? `Hay datos desde el ${cuando(h.desde!)}. ` : ''}Extremas de los datos publicados (${esc(h.fuente)}).${viento}${falta}</p>`;
}
