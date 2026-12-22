/**
 * Tiempo severo en la pantalla de inicio: la tira «hoy» y la pestaña «Severo» (qué puede pasar, a qué hora, por qué, dónde
 * está lo peor ahora y qué hacer). La probabilidad va en palabras y dice cuántos modelos lo muestran: no es un porcentaje
 * ni un pronóstico oficial. Criterios y fuentes: docs/severo-inicio.md.
 */
import type { InicioResponse, SondeoCerca } from '../../shared/inicio.ts';
import {
  CHANCE_TEXT, KT_MS, LEVEL_TEXT, LR_STABLE, RAIN_MM, SUPERCELL_SHEAR_MS, TORNADO_SHEAR01_MS, WET_CAPE,
  dayLevel, dayProbs, type Chance, type ModelDay, type ModelsPointResponse,
} from '../../shared/modelos.ts';
import { HORAS, LLUVIA_FUERTE_MM, PARTES, partesDe, peligrosDia, type RiesgoId } from '../../shared/riesgo.ts';
import { ALT_STOPS, TAMANO, type PeligroId } from '../../shared/peligros.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { cuandoSondeo } from '../sondeos/cuando.ts';
import { esc } from '../ui/panel.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import { hora, n0, n1, nombreDia } from './texto.ts';

export const fechasDe = (r: ModelsPointResponse | null) => [...new Set((r?.models ?? []).flatMap((m) => m.days.map((d) => d.date)))].sort().slice(0, 3);
const diasDe = (r: ModelsPointResponse, f: string) => r.models.flatMap((m) => m.days.filter((d) => d.date === f));

export interface Riesgo {
  id: RiesgoId;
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
  const { tormenta, granizo, rafagas, supercelda, lluvia } = peligrosDia(ds), hay = tormenta.n > 0, { lo, hi } = lluvia;
  return [
    { id: 'granizo', nombre: 'Granizo grande', corto: 'Granizo', ico: 'granizo', ...granizo, texto: hay ? `Si cae, podría ser de ${TAMANO[granizo.tam].cm} (${TAMANO[granizo.tam].como})` : 'Sin tormentas en los modelos' },
    { id: 'rafagas', nombre: 'Ráfagas muy fuertes', corto: 'Ráfagas', ico: 'viento', ...rafagas, texto: rafagas.kmh ? `Una tormenta podría dar hasta ~${rafagas.kmh} km/h` : rafagas.viento !== null ? `Viento de hasta ${n0(rafagas.viento)} km/h` : 'Sin tormentas en los modelos' },
    { id: 'supercelda', nombre: 'Superceldas', corto: 'Supercelda', ico: 'tormenta', ...supercelda, texto: supercelda.n ? 'Tormentas que rotan: las que dan el peor granizo y viento' : hay ? 'Falta viento en altura para que roten' : 'Sin tormentas en los modelos' },
    { id: 'lluvia', nombre: `Lluvia de ${LLUVIA_FUERTE_MM} mm o más`, corto: 'Lluvia fuerte', ico: 'lluvia', ...lluvia, texto: lo === null || hi === null ? 'Sin datos' : hi < RAIN_MM ? 'Casi sin lluvia' : Math.round(lo) === Math.round(hi) ? `Unos ${n0(hi)} mm en el día` : `Entre ${n0(lo)} y ${n0(hi)} mm en el día, según el modelo` },
  ];
}

const medidor = (c: Chance) => `<span class="sv-m" aria-hidden="true">${[1, 2, 3].map((i) => `<i${c >= i ? ' class="on"' : ''}></i>`).join('')}</span>`;

/** La tira que se ve siempre, debajo del estado de ahora. */
export function tiraHtml(r: ModelsPointResponse, f: string): string {
  const ds = diasDe(r, f);
  if (!ds.length) return '';
  return `<button type="button" class="sv-tira" data-v="severo"><b>Tiempo severo hoy <i>Ver el mapa</i></b><span>${riesgosDe(ds)
    .map((x) => `<span class="sv-c p${x.c}">${iconoSvg(x.ico)}${x.corto}<strong>${CHANCE_TEXT[x.c]}</strong>${medidor(x.c)}</span>`)
    .join('')}</span></button>`;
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
