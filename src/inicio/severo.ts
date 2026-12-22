/**
 * Tiempo severo en la pantalla de inicio: la tira «hoy» y la pestaña «Severo» (qué puede pasar, a qué hora, por qué, dónde
 * está lo peor ahora y qué hacer). La probabilidad va en palabras y dice cuántos modelos lo muestran: no es un porcentaje
 * ni un pronóstico oficial. Criterios y fuentes: docs/severo-inicio.md.
 */
import type { InicioResponse, SondeoCerca, TormentaSevera } from '../../shared/inicio.ts';
import {
  CHANCE_TEXT, KT_MS, LEVEL_TEXT, LR_STABLE, RAIN_MM, SHIP_FAVORABLE, SUPERCELL_SHEAR_MS, SUP_SHEAR_MS, TORNADO_SHEAR01_MS, WET_CAPE, WET_MM,
  chanceOf, consensus, dayLevel, dayProbs, type Chance, type ModelDay, type ModelsPointResponse,
} from '../../shared/modelos.ts';
import { ALT_STOPS, SHIP_ALGO, TAMANO, type PeligroId, type Tamano } from '../../shared/peligros.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { cuandoSondeo } from '../sondeos/cuando.ts';
import { esc } from '../ui/panel.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import { PAISES, PROVINCIAS } from './contorno.ts';
import { hora, n0, n1, nombreDia } from './texto.ts';

export type MapaId = Exclude<PeligroId, 'altura'>;
/** Lluvia de un día que ya puede anegar calles (criterio de Nubento, no un umbral oficial). */
export const LLUVIA_FUERTE_MM = 30;

export const fechasDe = (r: ModelsPointResponse | null) => [...new Set((r?.models ?? []).flatMap((m) => m.days.map((d) => d.date)))].sort().slice(0, 3);
const diasDe = (r: ModelsPointResponse, f: string) => r.models.flatMap((m) => m.days.filter((d) => d.date === f));

export interface Riesgo {
  id: 'granizo' | 'rafagas' | 'supercelda' | 'lluvia';
  nombre: string;
  corto: string;
  ico: Icono;
  c: Chance;
  n: number;
  of: number;
  texto: string;
}
/** Los cuatro peligros de un día en el lugar. */
export function riesgosDe(ds: ModelDay[]): Riesgo[] {
  const p = dayProbs(ds), cd = p.cd, hay = p.storm.n > 0;
  const ship = cd.ship ?? 0;
  const tam: Tamano = ship > SHIP_FAVORABLE ? 3 : ship >= SHIP_ALGO || (cd.shearStorm ?? 0) >= SUP_SHEAR_MS ? 2 : 1;
  const kmh = cd.windex ? Math.round((cd.windex * KT_MS * 3.6) / 5) * 5 : 0;
  // La ráfaga puede ser de tormenta (WINDEX) o de viento que da el modelo: vale la más probable.
  const r = p.gust.c > p.sgust.c ? p.gust : p.sgust;
  const mms = ds.flatMap((d) => (d.precip === null ? [] : [d.precip])), nl = mms.filter((x) => x >= LLUVIA_FUERTE_MM).length;
  const lo = Math.min(...mms), hi = Math.max(...mms);
  return [
    { id: 'granizo', nombre: 'Granizo grande', corto: 'Granizo', ico: 'granizo', ...p.hail, texto: hay ? `Si cae, podría ser de ${TAMANO[tam].cm} (${TAMANO[tam].como})` : 'Sin tormentas en los modelos' },
    { id: 'rafagas', nombre: 'Ráfagas muy fuertes', corto: 'Ráfagas', ico: 'viento', ...r, texto: hay && kmh ? `Una tormenta podría dar hasta ~${kmh} km/h` : cd.gust !== null ? `Viento de hasta ${n0(cd.gust * 3.6)} km/h` : 'Sin tormentas en los modelos' },
    { id: 'supercelda', nombre: 'Superceldas', corto: 'Supercelda', ico: 'tormenta', ...p.sup, texto: p.sup.n ? 'Tormentas que rotan: las que dan el peor granizo y viento' : hay ? 'Falta viento en altura para que roten' : 'Sin tormentas en los modelos' },
    { id: 'lluvia', nombre: `Lluvia de ${LLUVIA_FUERTE_MM} mm o más`, corto: 'Lluvia fuerte', ico: 'lluvia', n: nl, of: mms.length, c: chanceOf(nl, mms.length), texto: !mms.length ? 'Sin datos' : hi < RAIN_MM ? 'Casi sin lluvia' : Math.round(lo) === Math.round(hi) ? `Unos ${n0(hi)} mm en el día` : `Entre ${n0(lo)} y ${n0(hi)} mm en el día, según el modelo` },
  ];
}

const medidor = (c: Chance) => `<span class="sv-m" aria-hidden="true">${[1, 2, 3].map((i) => `<i${c >= i ? ' class="on"' : ''}></i>`).join('')}</span>`;

/** La tira que se ve siempre, debajo del estado de ahora. */
export function tiraHtml(r: ModelsPointResponse, f: string): string {
  const ds = diasDe(r, f);
  if (!ds.length) return '';
  return `<button type="button" class="sv-tira" data-v="severo"><b>Tiempo severo hoy <i>Ver todo</i></b><span>${riesgosDe(ds)
    .map((x) => `<span class="sv-c p${x.c}">${iconoSvg(x.ico)}${x.corto}<strong>${CHANCE_TEXT[x.c]}</strong>${medidor(x.c)}</span>`)
    .join('')}</span></button>`;
}

const PARTES = ['Madrugada', 'Mañana', 'Tarde', 'Noche'], HORAS = ['0 a 6', '6 a 12', '12 a 18', '18 a 24'];
/** Tormenta en cada parte del día: cuántos modelos dan ahí lluvia con aire inestable. null: esa parte no la da ninguno. */
export function partesDe(ds: ModelDay[]): ({ c: Chance; mm: number } | null)[] {
  // Una parte no puede ser más probable que el día entero (pasa si a un modelo le falta esa parte).
  const dia = dayProbs(ds).storm.c;
  return PARTES.map((_, k) => {
    const xs = ds.flatMap((d) => { const q = d.partes?.[k]; return q && q.mm !== null && typeof q.cape === 'number' ? [{ mm: q.mm, cape: q.cape }] : []; });
    return xs.length ? { c: Math.min(dia, chanceOf(xs.filter((q) => q.mm >= WET_MM && q.cape >= WET_CAPE).length, xs.length)) as Chance, mm: consensus(xs.map((q) => q.mm))! } : null;
  });
}

export function diaSevero(r: ModelsPointResponse | null, fechas: string[], i: number, now: number): string {
  if (!r || !fechas.length) return `<h2>¿Puede haber tiempo severo?</h2><p class="ini-sub">${r ? 'Los modelos se están calculando: tarda unos minutos.' : 'Cargando el pronóstico…'}</p>`;
  const ds = diasDe(r, fechas[i]), L = dayLevel(ds), rs = riesgosDe(ds), ps = partesDe(ds);
  const h = i === 0 ? new Date(now - 3 * 3600_000).getUTCHours() : -1;
  const pico = dayProbs(ds).cd.peakHour;
  const que = L.level ? `${L.wet} de ${L.of} modelos dan tormentas${pico !== null ? `. El aire está más cargado cerca de las ${pico} h` : ''}.` : 'Ningún modelo da tormentas en tu zona.';
  return `<h2>¿Puede haber tiempo severo?</h2>
    <div class="sv-seg" role="group" aria-label="Día">${fechas.map((f, k) => `<button type="button" data-sd="${k}" aria-pressed="${k === i}">${nombreDia(f, k)}</button>`).join('')}</div>
    <div class="sv-n p${L.level}"><b>${LEVEL_TEXT[L.level]}</b><p>${que}</p></div>
    <ul class="sv-l">${rs.map((x) => `<li class="sv-p p${x.c}">${iconoSvg(x.ico)}<div><b>${x.nombre}</b><span>${x.texto}</span></div><em>${CHANCE_TEXT[x.c]}${medidor(x.c)}</em></li>`).join('')}</ul>
    ${ps.some(Boolean) ? `<h3>¿A qué hora habría tormentas?</h3><ol class="sv-h">${ps.map((q, k) => { const ya = h >= (k + 1) * 6; return `<li class="p${q && !ya ? q.c : 0}${ya ? ' ya' : ''}"><b>${PARTES[k]}</b>${HORAS[k]} h<strong>${ya ? 'Ya pasó' : q ? CHANCE_TEXT[q.c] : 'Sin dato'}</strong>${q && !ya && q.mm >= RAIN_MM ? `${n0(q.mm)} mm` : ''}</li>`; }).join('')}</ol>` : ''}
    <p class="ini-fte">Muy baja, baja, media o alta es cuántos de los modelos (ECMWF, GFS e ICON) lo muestran, no un porcentaje. Es un criterio de Nubento: manda siempre el aviso del SMN.</p>`;
}

/** Lo que necesita una tormenta para ser severa: [valor, tope de la barra, nivel 0–3, palabra, unidad]. */
export function ingredientesDe(cd: ModelDay): { nombre: string; val: string; pct: number; c: Chance; pal: string; que: string }[] {
  const nv = (v: number, a: number, b: number, c: number): Chance => (v >= c ? 3 : v >= b ? 2 : v >= a ? 1 : 0);
  const out: ReturnType<typeof ingredientesDe> = [];
  const mete = (v: number | null, tope: number, c: (v: number) => Chance, pals: [string, string, string, string], nombre: string, val: (v: number) => string, que: string) => {
    if (v !== null) out.push({ nombre, val: val(v), pct: Math.max(2, Math.min(100, (v / tope) * 100)), c: c(v), pal: pals[c(v)], que });
  };
  mete(cd.cape, 4000, (v) => nv(v, WET_CAPE, 1000, 2500), ['Casi nada', 'Poca', 'Bastante', 'Mucha'], 'Energía', (v) => `CAPE ${n0(v)} J/kg`, 'El combustible: cuánto puede empujar el aire hacia arriba.');
  mete(cd.shear, 30, (v) => nv(v, 10, SUPERCELL_SHEAR_MS, 25), ['Poco', 'Algo', 'Fuerte', 'Muy fuerte'], 'Viento en altura', (v) => `cortante 0–6 km de ${n0(v / KT_MS)} nudos`, 'Ordena la tormenta y la hace durar más.');
  mete(cd.shear01, 15, (v) => nv(v, 5, TORNADO_SHEAR01_MS, 12), ['Poco', 'Algo', 'Fuerte', 'Muy fuerte'], 'Giro cerca del suelo', (v) => `cortante 0–1 km de ${n0(v / KT_MS)} nudos`, 'Si hay superceldas, es uno de los ingredientes de los tornados. Solo no alcanza.');
  mete(cd.pwat, 60, (v) => nv(v, 20, 35, 50), ['Poca', 'Algo', 'Bastante', 'Mucha'], 'Humedad', (v) => `${n0(v)} mm de agua en la columna`, 'Cuánta agua hay para llover.');
  mete(cd.lr75, 9, (v) => nv(v, LR_STABLE, 6.5, 7.5), ['Poco', 'Algo', 'Bastante', 'Mucho'], 'Aire frío arriba', (v) => `${n1(v)} °C por km`, 'Cuanto más rápido se enfría con la altura, más grande crece el granizo.');
  return out;
}

export function ingredientesHtml(r: ModelsPointResponse, f: string, s: SondeoCerca | null, now: number): string {
  const cd = dayProbs(diasDe(r, f)).cd, xs = ingredientesDe(cd);
  if (!xs.length) return '';
  const cero = cd.fzl === null ? '' : `<li class="p0"><div><b>Altura de los 0 °C</b><b>${n0(cd.fzl)} m</b></div><span>${cd.fzl > 4500 ? 'Muy alta: el granizo chico se derrite antes de llegar al suelo, el grande no.' : cd.fzl < 2500 ? 'Baja: el granizo llega al suelo casi sin derretirse.' : 'El granizo se derrite en parte mientras cae.'}</span></li>`;
  return `<h2>Por qué: los ingredientes</h2><ul class="sv-i">${xs.map((x) => `<li class="p${x.c}"><div><b>${x.nombre}</b><b>${x.pal}</b></div><s><u style="width:${x.pct.toFixed(0)}%"></u></s><span>${x.que} <i>(${x.val})</i></span></li>`).join('')}${cero}</ul>
    ${s && s.cape !== null ? `<p class="ini-sub"><b>Medido de verdad:</b> el globo de ${esc(s.nombre)} (${cuandoSondeo(s.t, now)}, a ${n0(s.km)} km) encontró ${n0(s.cape)} J/kg de energía. <button type="button" class="ini-link" data-ir="sondeos">Ver el sondeo</button></p>` : ''}
    <p class="ini-fte">Lo más alto del día, de acuerdo entre los modelos. Tener los ingredientes no asegura que haya tormenta.</p>`;
}

const CONSEJOS: Record<Riesgo['id'], string> = {
  granizo: 'Guardá el auto bajo techo antes de que llegue y alejate de ventanas y claraboyas.',
  rafagas: 'Entrá o atá lo que pueda volarse. No te refugies debajo de árboles ni carteles.',
  supercelda: 'Mirá el mapa seguido: estas tormentas cambian de rumbo y de fuerza rápido.',
  lluvia: 'No cruces calles ni arroyos con agua corriendo, ni a pie ni en auto.',
};
export function consejosHtml(r: ModelsPointResponse, f: string): string {
  const ds = diasDe(r, f);
  if (!dayLevel(ds).level) return '';
  const xs = riesgosDe(ds).filter((x) => x.c >= 2).map((x) => CONSEJOS[x.id]);
  return `<h2 class="sv-otro">Qué conviene hacer</h2><ul class="sv-q">${[...xs, 'Si escuchás un trueno, entrá a una casa o a un auto cerrado y esperá 30 minutos desde el último.', 'Tené el celular cargado y los avisos de Nubento prendidos.'].map((x) => `<li>${x}</li>`).join('')}</ul>
    <p class="ini-fte">Emergencias en Argentina: 911, bomberos 100, Defensa Civil 103.</p>`;
}

const MAPAS: [MapaId, string, string][] = [['granizo', 'Granizo', 'granizo grande'], ['rafagas', 'Ráfagas', 'ráfagas muy fuertes'], ['supercelda', 'Supercelda', 'superceldas']];
const W = 420, LON0 = -80, KX = W / ((35 * Math.PI) / 180);
const my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
/** Punto en el dibujo (la misma proyección que /api/modelos/ambiente). */
export const enMapa = (lon: number, lat: number): [number, number] => [((lon - LON0) * Math.PI) / 180 * KX, (my(-15) - my(lat)) * KX];

export function mapaHtml(que: MapaId, p: { lon: number; lat: number }, ts: TormentaSevera[]): string {
  const alto = Math.round(enMapa(0, -60)[1]);
  // Las tormentas fuertes son del centro y el norte: el sur se muestra solo si la persona está ahí.
  const [x0, y0] = enMapa(-76, -20.5), [x1, y1] = enMapa(-46.5, p.lat < -42 ? -56 : -43.5), f = (v: number) => v.toFixed(1);
  const [ux, uy] = enMapa(p.lon, p.lat);
  const t = MAPAS.find((m) => m[0] === que)!;
  return `<h2>Dónde está el riesgo hoy</h2>
    <div class="sv-seg" role="group" aria-label="Qué mirar">${MAPAS.map(([id, n]) => `<button type="button" data-sm="${id}" aria-pressed="${id === que}">${n}</button>`).join('')}</div>
    <button type="button" class="sv-map" data-pel="${que}" aria-label="Ambiente para ${t[2]} hoy. Abrir en el mapa"><svg viewBox="${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)}"><image href="/api/modelos/ambiente/${que}.png" width="${W}" height="${alto}" preserveAspectRatio="none"/><path d="${PROVINCIAS}" class="pr"/><path d="${PAISES}" class="pa"/>${ts.map((s) => { const [x, y] = enMapa(s.lon, s.lat); return `<circle cx="${f(x)}" cy="${f(y)}" r="3.6" class="to"/>`; }).join('')}<circle cx="${f(ux)}" cy="${f(uy)}" r="4.2" class="vo"/></svg></button>
    <p class="sv-ley"><span class="p1"><i></i>Algo</span><span class="p2"><i></i>Bastante</span><span class="p3"><i></i>Mucho</span>${ts.length ? '<span><i class="to"></i>Tormenta severa ahora</span>' : ''}<span><i class="vo"></i>Vos</span></p>
    <p class="ini-fte">Ambiente para ${t[2]} según los modelos, donde alguno da tormentas. Tocá el mapa para verlo en grande.</p>`;
}

const colorAlt = (km: number) => [...ALT_STOPS].reverse().find(([k]) => km >= k)?.[1] ?? ALT_STOPS[0][1];
export function severasHtml(d: InicioResponse, now: number, acps: number | null): string {
  const s = d.severas, acp = acps ? `<button type="button" class="sv-t p3" data-ir="acp"><b>${acps === 1 ? 'Hay 1 aviso urgente' : `Hay ${acps} avisos urgentes`} del SMN en el país</b><span>Son por tormentas que ya están o llegan en minutos. Tocá para verlos.</span></button>` : '';
  const filas = (s?.lista ?? []).map((t) => {
    const c = Math.max(t.granizo.c, t.rafagas.c, t.supercelda.c), q: PeligroId = t.granizo.c >= 2 ? 'granizo' : t.rafagas.c >= 2 ? 'rafagas' : 'supercelda';
    const xs = [
      t.granizo.c >= 2 && `granizo ${CHANCE_TEXT[t.granizo.c].toLowerCase()} (${TAMANO[t.granizo.tam].cm})`,
      t.rafagas.c >= 2 && `ráfagas ${CHANCE_TEXT[t.rafagas.c].toLowerCase()}${t.rafagas.kmh ? ` (~${n0(t.rafagas.kmh)} km/h)` : ''}`,
      t.supercelda.c >= 2 && `supercelda ${CHANCE_TEXT[t.supercelda.c].toLowerCase()}`,
    ].filter(Boolean).join(', ');
    return `<button type="button" class="sv-t p${c}" data-pel="${q}" data-en="${t.lon},${t.lat}"><b>${esc(t.lugar)}</b><span>Probabilidad de ${xs}. A ${n0(t.km)} km tuyo, al ${rumbo(t.hacia)}. ${n0(t.rayosMin)} rayos por minuto${t.altura !== null ? `, tope a <b style="display:inline;color:inherit;border-bottom:2px solid ${colorAlt(t.altura)}">${n1(t.altura)} km</b>` : ''}.</span></button>`;
  });
  return `<h2>Lo más fuerte ahora</h2><p class="ini-sub">${s ? `${s.n ? `${s.n} ${s.n === 1 ? 'tormenta podría ser severa' : 'tormentas podrían ser severas'} en la región` : 'Ninguna tormenta con señales claras de severa'}. Satélite de las ${hora(Date.parse(s.hora))}.` : 'Sin una imagen reciente del satélite.'}</p>${acp}${filas.join('')}
    ${filas.length ? '<p class="ini-fte">Estimado con el satélite, los rayos y los modelos: el satélite no ve el granizo ni el viento en el suelo.</p>' : ''}`;
}
