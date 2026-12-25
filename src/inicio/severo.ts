/**
 * Tiempo severo en la pantalla de inicio: la tira «hoy» y la pestaña «Severo» (qué puede pasar, a qué hora, por qué, dónde
 * está lo peor ahora y qué hacer). La probabilidad va en palabras y dice cuántos modelos lo muestran: no es un porcentaje
 * ni un pronóstico oficial. Criterios y fuentes: docs/severo-inicio.md.
 */
import { diaFrio, granizoTxt } from '../../shared/tipo-precip.ts';
import { llegadaTxt } from '../../shared/inicio.ts';
import type { InicioResponse, SondeoCerca, Vivo } from '../../shared/inicio.ts';
import {
  CHANCE_TEXT, GRADO_TEXT, gradoDe, nivelTexto, LR_STABLE, RAIN_MM, SUPERCELL_SHEAR_MS, TORNADO_SHEAR01_MS, WET_CAPE,
  dayLevel, dayProbs, type Chance, type Grado, type ModelDay, type ModelsPointResponse,
} from '../../shared/modelos.ts';
import { HORAS, PARTES, partesDe, peligrosDia, peligrosEn, quedan, type RiesgoId } from '../../shared/riesgo.ts';
import { CLASE_TEXT, TAMANO, type PeligroId, type Tamano } from '../../shared/peligros.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { GRADO_TORMENTA } from './riesgo-cuentas.ts';
import { cuandoSondeo } from '../sondeos/cuando.ts';
import { esc } from '../ui/panel.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import { hora, n0, nombreDia } from './texto.ts';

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
  /** El nivel del mapa: qué tan probable y qué tan fuerte. */
  r: Grado;
  /** El nivel en palabras. */
  pal: string;
  texto: string;
}
/** Qué puede hacer el viento, según qué tan probable es la ráfaga severa. */
const DANO: Record<Chance, string> = { 0: 'Nada fuera de lo común en una tormenta', 1: 'Podría volar lo que esté suelto', 2: 'Pueden volar chapas y quebrarse ramas', 3: 'Pueden volar chapas y caer árboles y cables' };
export type RiesgoAhora = { granizo: Vivo['granizo']; rafagas: { c: Chance }; supercelda: { c: Chance }; lluvia?: Chance; r?: Vivo['r'] };
/** Que haya tormenta, sea fuerte o no: lo que dan los modelos, y lo que ya está o viene. */
export const PROB_TORMENTA: Record<Chance, string> = { 0: 'Casi nula', 1: 'Baja', 2: 'Media', 3: 'Alta' };
/** Queda alguna chance ese día: algún modelo da tormenta, aunque sea a otra hora (en la hora fallan más), o hay una cerca. Si no, el riesgo es «nulo» y no «casi nulo». */
const hayAlgo = (ds: ModelDay[], v: unknown) => !!v || peligrosDia(ds).tormenta.n > 0;
/** Desde esta ráfaga del modelo (km/h) el viento no es «nulo», aunque no haya tormenta. */
const VIENTO_KMH = 40;
export function tormentaDe(ds: ModelDay[], v: Pick<Vivo, 'eta' | 'firme' | 'baja'> | null = null, en: ReturnType<typeof peligrosEn> = null): { c: Chance; r: Grado; pal: string; texto: string } {
  const m = en ? en.tormenta : peligrosDia(ds).tormenta.c, c = Math.max(m, !v ? 0 : v.firme === false || v.baja ? 2 : 3) as Chance;
  return { c, r: GRADO_TORMENTA[c], pal: c || hayAlgo(ds, v) ? PROB_TORMENTA[c] : 'Nula', texto: v ? (v.eta ? (v.firme === false || v.baja ? 'Hay una cerca que podría llegar' : 'Hay una en camino') : 'Hay una ahora') : c ? 'Con rayos y lluvia, sea fuerte o no' : 'Los modelos no la muestran' };
}
/** Los peligros de un día en el lugar, en palabras: los valores y las cuentas se explican en como.ts. `v`: las tormentas de ahora que ya están o llegan; vale lo más probable de las dos cosas. `en`: solo unas horas (peligrosEn). */
export function riesgosDe(ds: ModelDay[], v: RiesgoAhora | null = null, en: ReturnType<typeof peligrosEn> = null): Riesgo[] {
  const dia = peligrosDia(ds), solo = <P extends { n: number; c: Chance }>(p: P, id: RiesgoId): P => (en ? { ...p, c: en[id], n: en[id] ? Math.max(1, p.n) : 0 } : p);
  const ll = solo(dia.lluvia, 'lluvia'), m = { granizo: solo(dia.granizo, 'granizo'), rafagas: solo(dia.rafagas, 'rafagas'), supercelda: solo(dia.supercelda, 'supercelda') };
  const hay = (en ? en.tormenta > 0 : dia.tormenta.n > 0) || !!v, { lo, hi } = ll, sin = en && dia.tormenta.n ? 'Sin tormentas en esas horas' : 'Sin tormentas en los modelos';
  const sube = <P extends { n: number; c: Chance }>(p: P, c: Chance = 0): P => (c > p.c ? { ...p, c, n: Math.max(1, p.n) } : p);
  const granizo = sube(m.granizo, v?.granizo.c), rafagas = sube(m.rafagas, v?.rafagas.c), supercelda = sube(m.supercelda, v?.supercelda.c), lluvia = sube(ll, v?.lluvia);
  if (v && v.granizo.c >= 2) granizo.tam = Math.max(granizo.tam, v.granizo.tam) as Tamano;
  const frio = v?.granizo.frio ?? diaFrio(ds), hielo = frio ? 'Graupel/granizo' : 'Granizo';
  const xs: Omit<Riesgo, 'pal' | 'r'>[] = [
    { id: 'granizo', nombre: hielo, corto: hielo, ico: 'granizo', ...granizo, texto: hay ? frio && granizo.tam < 2 ? 'Con este frío pueden caer bolitas blandas o granizo chico' : `Si cae, podría ser ${TAMANO[granizo.tam].como}` : sin },
    { id: 'rafagas', nombre: 'Ráfagas', corto: 'Ráfagas', ico: 'viento', ...rafagas, texto: !hay && !rafagas.c ? sin : DANO[rafagas.c] },
    { id: 'supercelda', nombre: 'Supercelda', corto: 'Supercelda', ico: 'tormenta', ...supercelda, texto: supercelda.n ? 'Tormentas que rotan: las que dan el peor granizo y viento' : hay ? 'Falta energía o viento que gire con la altura' : sin },
    { id: 'lluvia', nombre: 'Lluvia fuerte', corto: 'Lluvia fuerte', ico: 'lluvia', ...lluvia, texto: (v?.lluvia ?? 0) >= 2 ? 'La tormenta puede juntar agua rápido en calles y zonas bajas' : lo === null || hi === null ? 'Sin datos' : en && !hay ? sin : hi < RAIN_MM ? 'Casi sin lluvia' : lluvia.c >= 2 ? 'Puede juntarse agua en calles y zonas bajas' : lluvia.n ? 'Los modelos no se ponen de acuerdo en cuánta' : 'Puede llover, pero no tanto' },
  ];
  const algo = hayAlgo(ds, v), viento = Math.max(0, ...ds.map((d) => d.gust ?? 0)) * 3.6 >= VIENTO_KMH;
  const nulo = (id: RiesgoId) => !algo && !(id === 'rafagas' && viento) && !(id === 'lluvia' && (hi === null || hi >= RAIN_MM));
  return xs.map((x) => {
    // Sin el nivel de la tormenta de ahora (lo guardado antes), vale su probabilidad con fuerza «clara».
    const de = (en ? en.r[x.id] : gradoDe(dia[x.id].c, dia[x.id].f)) as Grado;
    const va = !v ? 0 : v.r?.[x.id] ?? gradoDe(x.id === 'lluvia' ? v.lluvia ?? 0 : v[x.id].c, 1), r = Math.max(de, va) as Grado;
    return { ...x, r, pal: !r && nulo(x.id) ? 'Nulo' : GRADO_TEXT[r] };
  });
}

const medidor = (r: Grado) => `<span class="sv-m" aria-hidden="true">${[1, 2, 3, 4, 5, 6].map((i) => `<i${r >= i ? ' class="on"' : ''}></i>`).join('')}</span>`;

/** La tira que se ve siempre, debajo del estado de ahora. */
const restoDe = (r: ModelsPointResponse, f: string, ds: ModelDay[], now?: number) => (now === undefined ? null : peligrosEn(ds, r.pot?.[f], quedan(true, now)));
export function tiraHtml(r: ModelsPointResponse, f: string, v: Vivo | null = null, now?: number): string {
  const ds = diasDe(r, f), en = restoDe(r, f, ds, now);
  if (!ds.length) return '';
  const t = tormentaDe(ds, v, en);
  return `<button type="button" class="sv-tira" data-v="severo"><b>${en ? 'Severo, lo que queda de hoy' : 'Tiempo severo hoy'} <i>Ver el mapa</i></b><p class="g${t.r} tor">${iconoSvg('tormenta')}<span>Probabilidad de tormenta<strong>${t.pal}</strong></span>${medidor(t.r)}</p><span>${riesgosDe(ds, v, en)
    .map((x) => `<span class="sv-c g${x.r}">${iconoSvg(x.ico)}${x.corto}<strong>${x.pal}</strong>${medidor(x.r)}</span>`)
    .join('')}</span></button>`;
}

export function diaSevero(r: ModelsPointResponse | null, fechas: string[], i: number, now: number, vivo: Vivo | null = null): string {
  if (!r || !fechas.length) return `<h2>¿Puede haber tiempo severo?</h2><p class="ini-sub">${r ? 'Los modelos se están calculando: tarda unos minutos.' : 'Cargando el pronóstico…'}</p>`;
  const ds = diasDe(r, fechas[i]), L = dayLevel(ds), v = i === 0 ? vivo : null, en = i === 0 ? restoDe(r, fechas[i], ds, now) : null, rs = riesgosDe(ds, v, en), ps = partesDe(ds);
  // Lo que daban los modelos ya pasó: no se sigue diciendo que hay riesgo.
  const fin = !!en && !en.tormenta && !v && L.level > 0;
  const h = i === 0 ? new Date(now - 3 * 3600_000).getUTCHours() : -1;
  // Las partes del día en que está o llega la tormenta de ahora.
  if (v) for (const t of [now, now + v.eta * 60_000]) {
    const k = Math.floor(new Date(t - 3 * 3600_000).getUTCHours() / 6);
    if (t === now ? !v.eta : k * 6 >= h - 5) ps[k] = { mm: ps[k]?.mm ?? 0, c: 3 };
  }
  const pico = dayProbs(ds).cd.peakHour, t = tormentaDe(ds, v, en), tor = `<li class="sv-p g${t.r} tor">${iconoSvg('tormenta')}<div><b>Tormenta</b><span>${t.texto}</span></div><em>${t.pal}</em></li>`;
  const que = L.level ? `${L.wet} de ${L.of} modelos dan tormentas${pico !== null ? `. El aire está más cargado cerca de las ${pico} h` : ''}.` : 'Ningún modelo da tormentas en tu zona.';
  return `<h2>¿Puede haber tiempo severo?</h2>
    <div class="sv-seg" role="group" aria-label="Día">${fechas.map((f, k) => `<button type="button" data-sd="${k}" aria-pressed="${k === i}">${nombreDia(f, k)}</button>`).join('')}</div>
    ${v?.clase ? `<div class="sv-n p${v.clase}"><b>${v.eta ? (v.firme === false ? `${CLASE_TEXT[v.clase]} a ${v.km} km: ${v.baja ? 'se está debilitando' : 'podría llegar'}` : `Viene una ${CLASE_TEXT[v.clase].toLowerCase()}`) : `${CLASE_TEXT[v.clase]} en tu zona ahora`}</b><p>${v.eta ? `${v.firme === false ? 'Si llega, sería' : 'Llegaría'} ${llegadaTxt(now, v.eta, hora)}, desde el ${rumbo(v.hacia)}. ` : ''}Lo muestran el satélite y los rayos.${v.abajo ? ` Las estaciones midieron ${esc(v.abajo.join('; '))}.` : ''}</p></div>` : ''}<div class="sv-n p${fin ? 0 : L.level}"><b>${fin ? 'Por hoy no se esperan más tormentas' : nivelTexto(L)}</b><p>${fin ? 'Los modelos las daban para las horas que ya pasaron.' : que}</p></div>
    <ul class="sv-l">${tor}${rs.map((x) => `<li class="sv-p g${x.r}">${iconoSvg(x.ico)}<div><b>${x.nombre}</b><span>${x.texto}</span></div><em>${x.pal}${medidor(x.r)}</em></li>`).join('')}</ul>
    ${ps.some(Boolean) ? `<h3>¿A qué hora habría tormentas?</h3><ol class="sv-h">${ps.map((q, k) => { const ya = h >= (k + 1) * 6; return `<li class="p${q && !ya ? q.c : 0}${ya ? ' ya' : ''}"><b>${PARTES[k]}</b>${HORAS[k]} h<strong>${ya ? 'Ya pasó' : q ? q.c ? CHANCE_TEXT[q.c] : t.pal === 'Nula' ? 'Nula' : 'Casi nula' : 'Sin dato'}</strong></li>`; }).join('')}</ol>` : ''}
    <p class="ini-fte">Es información no oficial: manda siempre el aviso del SMN. <button type="button" class="ini-link" data-como>Cómo se calcula</button></p>`;
}

/** Lo que necesita una tormenta para ser severa: qué tan llena va la barra, nivel 0–3 y en palabras. */
export function ingredientesDe(cd: ModelDay): { nombre: string; pct: number; c: Chance; pal: string; que: string }[] {
  const nv = (v: number, a: number, b: number, c: number): Chance => (v >= c ? 3 : v >= b ? 2 : v >= a ? 1 : 0);
  const out: ReturnType<typeof ingredientesDe> = [];
  const mete = (v: number | null, tope: number, c: (v: number) => Chance, pals: [string, string, string, string], nombre: string, que: string) => {
    if (v !== null) out.push({ nombre, pct: Math.max(2, Math.min(100, (v / tope) * 100)), c: c(v), pal: pals[c(v)], que });
  };
  mete(cd.cape, 4000, (v) => nv(v, WET_CAPE, 1000, 2500), ['Casi nada', 'Poca', 'Bastante', 'Mucha'], 'Energía', 'El combustible: cuánto puede empujar el aire hacia arriba.');
  mete(cd.shear, 30, (v) => nv(v, 10, SUPERCELL_SHEAR_MS, 25), ['Poco', 'Algo', 'Fuerte', 'Muy fuerte'], 'Viento en altura', 'Ordena la tormenta y la hace durar más.');
  mete(cd.shear01, 15, (v) => nv(v, 5, TORNADO_SHEAR01_MS, 12), ['Poco', 'Algo', 'Fuerte', 'Muy fuerte'], 'Giro cerca del suelo', 'Ayuda a que una tormenta rote. Solo no alcanza.');
  mete(cd.pwat, 60, (v) => nv(v, 20, 35, 50), ['Poca', 'Algo', 'Bastante', 'Mucha'], 'Humedad', 'Cuánta agua hay para llover.');
  mete(cd.lr75, 9, (v) => nv(v, LR_STABLE, 6.5, 7.5), ['Poco', 'Algo', 'Bastante', 'Mucho'], 'Aire frío arriba', 'Cuanto más rápido se enfría con la altura, más grande crece el granizo.');
  return out;
}

export function ingredientesHtml(r: ModelsPointResponse, f: string, s: SondeoCerca | null, now: number): string {
  const cd = dayProbs(diasDe(r, f)).cd, xs = ingredientesDe(cd);
  if (!xs.length) return '';
  const cero = cd.fzl === null ? '' : `<li class="p0"><div><b>Altura de los 0 °C</b><b>${cd.fzl > 4500 ? 'Muy alta' : cd.fzl < 2500 ? 'Baja' : 'Media'}</b></div><span>${cd.fzl > 4500 ? 'El granizo chico se derrite antes de llegar al suelo, el grande no.' : cd.fzl < 2500 ? 'El granizo llega al suelo casi sin derretirse.' : 'El granizo se derrite en parte mientras cae.'}</span></li>`;
  return `<h2>Por qué: los ingredientes</h2><ul class="sv-i">${xs.map((x) => `<li class="p${x.c}"><div><b>${x.nombre}</b><b>${x.pal}</b></div><s><u style="width:${x.pct.toFixed(0)}%"></u></s><span>${x.que}</span></li>`).join('')}${cero}</ul>
    ${s && s.cape !== null ? `<p class="ini-sub"><b>Medido de verdad:</b> el globo de ${esc(s.nombre)} (${cuandoSondeo(s.t, now)}, a ${n0(s.km)} km) encontró ${s.cape >= 2500 ? 'mucha' : s.cape >= 1000 ? 'bastante' : s.cape >= WET_CAPE ? 'poca' : 'casi nada de'} energía. <button type="button" class="ini-link" data-ir="sondeos">Ver el sondeo</button></p>` : ''}
    <p class="ini-fte">Lo más alto del día, de acuerdo entre los modelos. Tener los ingredientes no asegura que haya tormenta.</p>`;
}

const CONSEJOS: Partial<Record<Riesgo['id'], string>> = {
  granizo: 'Guardá el auto bajo techo antes de que llegue y alejate de ventanas y claraboyas.',
  rafagas: 'Entrá o atá lo que pueda volarse. No te refugies debajo de árboles ni carteles.',
  supercelda: 'Mirá el mapa seguido: estas tormentas cambian de rumbo y de fuerza rápido.',
  lluvia: 'No cruces calles ni arroyos con agua corriendo, ni a pie ni en auto.',
};
export function consejosHtml(r: ModelsPointResponse, f: string, v: Vivo | null = null, now?: number): string {
  const ds = diasDe(r, f), en = restoDe(r, f, ds, now);
  if ((!dayLevel(ds).level || (en && !en.tormenta)) && !v) return '';
  const xs = riesgosDe(ds, v, en).filter((x) => x.c >= 2).flatMap((x) => CONSEJOS[x.id] ?? []);
  return `<h2 class="sv-otro">Qué conviene hacer</h2><ul class="sv-q">${[...xs, 'Si escuchás un trueno, entrá a una casa o a un auto cerrado y esperá 30 minutos desde el último.', 'Tené el celular cargado y los avisos de Nubento prendidos.'].map((x) => `<li>${x}</li>`).join('')}</ul>
    <p class="ini-fte">Emergencias en Argentina: 911, bomberos 100, Defensa Civil 103.</p>`;
}

export function severasHtml(d: InicioResponse, now: number, acps: number | null): string {
  const s = d.severas, acp = acps ? `<button type="button" class="sv-t p3" data-ir="acp"><b>${acps === 1 ? 'Hay 1 aviso urgente' : `Hay ${acps} avisos urgentes`} del SMN en el país</b><span>Son por tormentas que ya están o llegan en minutos. Tocá para verlos.</span></button>` : '';
  const filas = (s?.lista ?? []).map((t) => {
    const c = Math.max(t.granizo.c, t.rafagas.c, t.supercelda.c), q: PeligroId = t.granizo.c >= 2 ? 'granizo' : t.rafagas.c >= 2 ? 'rafagas' : 'supercelda';
    const xs = [
      t.granizo.c >= 2 && `${granizoTxt(t.granizo.frio)} ${CHANCE_TEXT[t.granizo.c].toLowerCase()}`,
      t.rafagas.c >= 2 && `ráfagas ${CHANCE_TEXT[t.rafagas.c].toLowerCase()}`,
      t.supercelda.c >= 2 && `supercelda ${CHANCE_TEXT[t.supercelda.c].toLowerCase()}`,
    ].filter(Boolean).join(', ');
    return `<button type="button" class="sv-t p${c}" data-pel="${q}" data-en="${t.lon},${t.lat}"><b>${esc(t.lugar)}</b><span>Probabilidad de ${xs}. A ${n0(t.km)} km tuyo, al ${rumbo(t.hacia)}.</span></button>`;
  });
  return `<h2>Lo más fuerte ahora</h2><p class="ini-sub">${s ? `${s.n ? `${s.n} ${s.n === 1 ? 'tormenta podría ser severa' : 'tormentas podrían ser severas'} en la región` : 'Ninguna tormenta con señales claras de severa'}. Satélite de las ${hora(Date.parse(s.hora))}.` : 'Sin una imagen reciente del satélite.'}</p>${acp}${filas.join('')}
    ${filas.length ? '<p class="ini-fte">Estimado con el satélite, los rayos, los modelos y lo que miden las estaciones: el satélite no ve el granizo ni el viento en el suelo.</p>' : ''}`;
}
