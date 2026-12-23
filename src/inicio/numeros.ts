/** Los números del inicio: lo medido por la estación, las estaciones de alrededor y lo que da cada modelo. */
import { CHANCE_TEXT, consensus, type ModelsPointResponse } from '../../shared/modelos.ts';
import { HORAS, PARTES, partesDe } from '../../shared/riesgo.ts';
import { rumbo, type HistorialEstacion, type PuntoHist } from '../../shared/estaciones.ts';
import type { EstacionCerca } from '../../shared/inicio.ts';
import { hace } from '../estaciones/ficha.ts';
import { esc } from '../ui/panel.ts';
import { iconoSvg } from '../warnings/iconos.ts';
import { aire, hora, lecturaEn, n0, n1, nombreDia } from './texto.ts';

const HORA = 3600_000;
const LUNA = '<svg class="tt" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 14.6A8.5 8.5 0 0 1 9.4 4a8.5 8.5 0 1 0 10.6 10.6Z"/></svg>';

/** Punto de rocío (°C) a partir de temperatura y humedad (Magnus, los mismos coeficientes que `humedadDe`). */
export function rocioDe(t: number, hum: number): number {
  const g = Math.log(Math.max(1, hum) / 100) + (17.62 * t) / (243.12 + t);
  return (243.12 * g) / (17.62 - g);
}
export const rocio = (e: EstacionCerca): number | null => e.rocio ?? (e.temp !== null && e.hum !== null ? rocioDe(e.temp, e.hum) : null);

/** Presión llevada al nivel del mar (hPa), para comparar lugares de distinta altura; null si no se puede. Muy arriba la cuenta no sirve. */
export function presionMar(e: EstacionCerca): number | null {
  if (e.presion === null || e.presionEn === 'mar') return e.presion;
  if (e.presionEn !== 'est' || e.alt === null || e.alt > 1000 || e.temp === null) return null;
  const d = 0.0065 * e.alt;
  return e.presion * (1 - d / (e.temp + d + 273.15)) ** -5.257;
}

/** Escala de Beaufort: hasta qué velocidad (km/h) llega cada fuerza. */
const BEAUFORT: [number, string][] = [[1, 'Calma'], [5, 'Ventolina'], [11, 'Brisa muy débil'], [19, 'Brisa ligera'], [28, 'Brisa moderada'], [38, 'Brisa fresca'], [49, 'Brisa fuerte'], [61, 'Viento fuerte'], [74, 'Viento muy fuerte'], [88, 'Temporal'], [102, 'Temporal fuerte'], [117, 'Temporal muy fuerte'], [Infinity, 'Huracanado']];
export const beaufort = (kmh: number): { f: number; nombre: string } => {
  const v = Math.round(kmh), f = v < 1 ? 0 : BEAUFORT.findIndex(([x], i) => i > 0 && v <= x);
  return { f, nombre: BEAUFORT[f][1] };
};

/** Cuánto cambió la presión en 3 h (hPa); null sin lectura de entonces. */
export function cambioPresion(e: EstacionCerca, ps: PuntoHist[]): number | null {
  const a = e.presion === null ? null : lecturaEn(ps, Date.parse(e.t) - 3 * HORA, 6, 50 * 60_000);
  return a === null ? null : e.presion! - a;
}

const lluvia = (e: EstacionCerca): [string, string] | null =>
  e.lluviaAhora ? [`${n1(e.lluviaAhora)} mm/h`, 'ahora']
  : e.lluvia24 !== null && e.lluvia24 !== undefined ? [`${n1(e.lluvia24)} mm`, 'en 24 h']
  : e.lluvia ? [`${n1(e.lluvia.mm)} mm`, e.lluvia.que === 'dia' ? 'en el día' : e.lluvia.que === 'hora' ? 'última hora' : 'último dato'] : null;

/** Lo que se mira primero, debajo de la temperatura. */
export function ahoraDatos(e: EstacionCerca, h: HistorialEstacion | null, sol: { sale: number | null; sePone: number | null } | null, now: number): string {
  const td = rocio(e), dp = cambioPresion(e, h?.puntos ?? []), ll = lluvia(e), x = h?.extremos;
  const c: ([string, string, string] | null)[] = [
    e.viento !== null ? ['Viento', e.viento < 1 ? 'Calma' : `${n0(e.viento)} km/h`, e.viento < 1 ? '' : e.rafaga && e.rafaga > e.viento ? `ráfagas de ${n0(e.rafaga)}` : e.dir !== null ? `del ${rumbo(e.dir)}` : 'variable'] : null,
    e.hum !== null ? ['Humedad', `${n0(e.hum)} %`, td !== null ? (td <= 12.8 ? 'aire seco' : td < 18.3 ? 'algo pegajoso' : 'aire pesado') : ''] : null,
    e.presion !== null ? ['Presión', `${n0(e.presion)} hPa`, dp === null ? '' : Math.abs(dp) < 0.5 ? 'estable' : `${dp > 0 ? 'subiendo' : 'bajando'}`] : null,
    td !== null ? ['Punto de rocío', `${n0(td)}°`, e.rocio === null ? 'calculado' : ''] : null,
    x?.max && x.min ? ['Últimas 24 h', `${n0(x.max[0])}° / ${n0(x.min[0])}°`, 'máx. y mín.'] : null,
    ll ? ['Lluvia', ...ll] : null,
    sol?.sale && sol.sePone ? (now < sol.sale || now > sol.sePone ? ['Sale el Sol', hora(sol.sale), ''] : ['Se pone el Sol', hora(sol.sePone), '']) : null,
  ];
  const xs = c.filter((v) => v !== null).slice(0, 6);
  return `<dl class="ini-dat">${xs.map(([k, v, s]) => `<div><dt>${k}</dt><dd><b>${v}</b>${s ? `<span>${s}</span>` : ''}</dd></div>`).join('')}</dl>`;
}

/** El resto de lo que da la estación, con más detalle. */
export function estacionHtml(e: EstacionCerca, h: HistorialEstacion | null, now: number): string {
  const td = rocio(e), dp = cambioPresion(e, h?.puntos ?? []), mar = presionMar(e), x = h?.extremos;
  const fila = (k: string, v: string, s = '') => `<div><dt>${k}</dt><dd><b>${v}</b>${s ? ` <span>${s}</span>` : ''}</dd></div>`;
  const cu = (v: [number, number | string]) => (typeof v[1] === 'number' ? `a las ${hora(v[1])}` : '');
  const b = e.viento !== null ? beaufort(e.viento) : null;
  const fs = [
    b ? fila('Viento', b.nombre, `${b.f ? `fuerza ${b.f} de 12` : ''}${b.f && e.dir !== null ? `, del ${rumbo(e.dir)}` : ''}`) : '',
    x?.rafaga ? fila('Ráfaga más fuerte', `${n0(x.rafaga[0])} km/h`, `en 24 h, ${cu(x.rafaga)}`) : x?.viento ? fila('Viento más fuerte', `${n0(x.viento[0])} km/h`, `en 24 h, ${cu(x.viento)}`) : '',
    e.st !== null ? fila('Sensación térmica', `${n0(e.st)}°`) : '',
    td !== null ? fila('Humedad en el aire', `${n0(td)}° de rocío`, aire(td)) : '',
    mar !== null ? fila('Presión a nivel del mar', `${n0(mar)} hPa`, e.presionEn === 'mar' ? '' : 'calculada') : '',
    dp !== null ? fila('Presión en 3 h', Math.abs(dp) < 0.5 ? 'Sin cambios' : `${dp > 0 ? 'Subió' : 'Bajó'} ${n1(Math.abs(dp))} hPa`) : '',
    e.lluvia24 !== null && e.lluvia24 !== undefined ? fila('Lluvia en 24 h', `${n1(e.lluvia24)} mm`) : '',
    e.r?.mm7d ? fila('Lluvia en 7 días', `${n1(e.r.mm7d[0])} mm`) : '',
    // 125 m por grado entre temperatura y rocío: la altura a la que se condensa el aire que sube desde el suelo.
    td !== null && e.temp! - td >= 1 ? fila('Base de las nubes', `Unos ${n0(Math.round(((e.temp! - td) * 125) / 100) * 100)} m`, 'estimada, si se forman desde el suelo') : '',
    e.alt !== null ? fila('Altura del lugar', `${n0(e.alt)} m`, 'sobre el mar') : '',
  ].filter(Boolean);
  return `<h2>Medido en ${esc(e.nombre)}</h2><p class="ini-sub">Estación oficial a ${n0(e.km)} km, dato de ${hace(e.t, now)}.</p>
    <dl class="ini-med">${fs.join('')}</dl><p class="ini-fte"><button type="button" class="ini-link" data-i="estacion">Ver su historial</button></p>`;
}

/** Las estaciones de verdad más cercanas, para comparar. */
export function cercanasHtml(es: EstacionCerca[]): string {
  if (!es.length) return '';
  return `<h2>Otras estaciones cerca</h2><ul class="ec">${es
    .map((e) => {
      const ll = lluvia(e);
      const s = [e.viento !== null ? (e.viento < 1 ? 'calma' : `${n0(e.viento)} km/h${e.dir !== null ? ` del ${rumbo(e.dir)}` : ''}`) : '', e.hum !== null ? `${n0(e.hum)} % de humedad` : '', ll && !ll[0].startsWith('0 ') ? `${ll[0]} de lluvia` : ''].filter(Boolean).join(' · ');
      return `<li><button type="button" data-est="${esc(e.id)}"><span><b>${esc(e.nombre)}</b><small>a ${n0(e.km)} km al ${rumbo(e.hacia)}</small><small>${s}</small></span><strong>${n0(e.temp!)}°</strong></button></li>`;
    })
    .join('')}</ul>`;
}

/** Lo que falta de hoy y mañana, de a seis horas: temperatura, lluvia y chance de tormenta. */
export function proximasHtml(r: ModelsPointResponse | null, fechas: string[], now: number): string {
  if (!r) return '';
  const l = new Date(now - 3 * HORA), hoy = l.toISOString().slice(0, 10), h = l.getUTCHours();
  const out: string[] = [];
  for (const f of fechas) {
    const ds = r.models.flatMap((m) => m.days.filter((d) => d.date === f)), ch = partesDe(ds);
    PARTES.forEach((p, k) => {
      if (out.length >= 4 || f < hoy || (f === hoy && h >= (k + 1) * 6)) return;
      const t = consensus(ds.map((d) => d.partes?.[k]?.t ?? null)), mm = consensus(ds.map((d) => d.partes?.[k]?.mm ?? null)), c = ch[k]?.c ?? 0;
      if (t === null || mm === null) return;
      const dia = f === hoy ? 'Hoy' : nombreDia(f, fechas.indexOf(f));
      out.push(`<li><b>${p}</b><small>${dia}, ${HORAS[k]} h</small>${c ? iconoSvg('tormenta') : mm >= 0.5 ? iconoSvg('lluvia') : k === 0 || k === 3 ? LUNA : iconoSvg('sol')}<strong>${n0(t)}°</strong><span>${mm >= 0.5 ? `${n0(Math.max(1, mm))} mm` : 'Sin lluvia'}</span><span>${c ? `Tormenta: ${CHANCE_TEXT[c].toLowerCase()}` : 'Sin tormenta'}</span></li>`);
    });
  }
  return out.length ? `<h2>Las próximas horas</h2><ol class="ph">${out.join('')}</ol><p class="ini-fte">Pronóstico: promedio de ECMWF y GFS.</p>` : '';
}

/** Lo que da cada modelo, día por día, sin promediar. */
export function porModeloHtml(r: ModelsPointResponse | null, fechas: string[]): string {
  const ms = r?.models.filter((m) => m.days.length) ?? [];
  if (!ms.length) return '';
  const v = (x: number | null, u = '') => (x === null ? '—' : `${n0(x)}${u}`);
  const dias = fechas.map((f, i) => {
    const fs = ms.flatMap((m) => m.days.filter((d) => d.date === f).map((d) => `<tr><th scope="row">${m.name}</th><td><b>${v(d.tmax, '°')}</b> ${v(d.tmin, '°')}</td><td>${v(d.precip, ' mm')}</td><td>${v(d.gust === null ? null : d.gust * 3.6, ' km/h')}</td></tr>`));
    const ds = ms.flatMap((m) => m.days.filter((d) => d.date === f)), agua = consensus(ds.map((d) => d.pwat)), cero = consensus(ds.map((d) => d.fzl));
    const ex = [agua !== null ? `${n0(agua)} mm de agua en el aire` : '', cero !== null ? `0 °C a ${n0(Math.round(cero / 100) * 100)} m de altura` : ''].filter(Boolean).join(' · ');
    return `<table class="mo-t"><thead><tr><th scope="col">${nombreDia(f, i)}</th><th scope="col">Máx. mín.</th><th scope="col">Lluvia</th><th scope="col">Ráfagas</th></tr></thead><tbody>${fs.join('')}</tbody></table>${ex ? `<p class="mo-x">${ex}</p>` : ''}`;
  });
  const run = ms.map((m) => m.run).filter((x) => x !== null).sort()[0];
  return `<h2>Qué dice cada modelo</h2><p class="ini-sub">Si los tres se parecen, el pronóstico es más confiable.</p>${dias.join('')}
    <p class="ini-fte">${run ? `Calculado con datos de las ${hora(Date.parse(run))} del ${run === undefined ? '' : nombreCorto(run)}. ` : ''}Hoy cuenta solo las horas que quedaban desde ese momento.</p>`;
}
const nombreCorto = (iso: string) => new Date(Date.parse(iso) - 3 * HORA).toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'UTC' });
