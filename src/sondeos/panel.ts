/** Pestaña Sondeos: los globos meteorológicos de la zona, con el diagrama y lo que significa. */
import type { PerfilResponse, SondeosResponse } from '../../shared/sondeos.ts';
import { n0, n1 } from '../inicio/texto.ts';
import { esc } from '../ui/panel.ts';
import { infoBtn, infoText } from '../ui/info.ts';
import { PAISES } from '../warnings/logic.ts';
import { kmEntre } from '../rios/logic.ts';
import { bulbo, enP, es, levantamiento, type Parcela } from '../../shared/sondeo-calc.ts';
import { analizar, GRUPOS_ANALISIS, nubes, resumir, shipDe, type Punto } from '../../shared/sondeo-analisis.ts';
import { SIGLA_PELIGRO, SIGLAS, tipoDe } from '../../shared/sondeo-tipo.ts';
import { HUM_ALTA, HUM_BAJA, lugarEnBarra, nivelDe, VIENTO_FUERTE_KT, type Medida, type Nivel4 } from '../../shared/sondeo-niveles.ts';
import { ICO, trazo } from '../ui/salida.ts';
import { CAPAS, hodografa } from './hodografa.ts';
import { COMO_GRAFICOS, grafico, graficos } from './graficos.ts';
import { completarMapita, mapita, NOTA_MAPA } from './mapita.ts';
import { dibujar, parcelaElegida } from './skewt.ts';
import { cuandoSondeo, TZ } from './cuando.ts';
import { capeColorSondeo, capeTexto } from './texto.ts';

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

let guiaAbierta = false;
export const alAbrirGuia = (si: boolean) => (guiaAbierta = si);
let abierto = false, anaAbierto = true;
export const alAbrirAnalisis = (si: boolean) => (anaAbierto = si);
export const alAbrir = (si: boolean) => (abierto = si);

type C = ReturnType<typeof dibujar>['c'];
/** Las tres parcelas una al lado de la otra, como en un parte de observatorio: nombre, unidad y un valor por parcela. */
export function filasParcelas(c: C, alt: number): { n: string; q: string; v: string[]; nv: (Nivel4 | null)[] }[] {
  const ps: (Parcela | null)[] = [c.sup, c.mez, c.mas];
  if (!c.mez) return [];
  const km1 = (m: number | null) => (m === null ? '—' : n1((m + alt) / 1000));
  const f = (n: string, q: string, v: (p: Parcela) => string, nv: (p: Parcela) => Nivel4 | null = () => null) => ({ n, q, v: ps.map((p) => (p ? v(p) : '—')), nv: ps.map((p) => p && nv(p)) });
  return [
    f('CAPE', 'energía, J/kg', (p) => n0(p.cape), (p) => nivelDe('cape', p.cape)), f('CIN', 'tapa, J/kg', (p) => (p.pLfc === null ? '—' : n0(p.cin)), (p) => (p.pLfc === null ? null : nivelDe('cin', p.cin))),
    f('LI', 'a 500 hPa, °C', (p) => { const l = levantamiento(c.perfil, p); return l === null ? '—' : n1(l); }, (p) => nivelDe('li', levantamiento(c.perfil, p))),
    f('LCL', 'base, km', (p) => km1(p.lcl)), f('LFC', 'arranque, km', (p) => km1(p.lfc)), f('EL', 'techo, km', (p) => km1(p.el)),
  ];
}
/** La palabra del nivel con su color al lado. */
const marcaNivel = (x: Nivel4 | null) => (x ? `<i class="nv n${x.n}">${x.w}</i>` : '');
function parcelas(c: C, alt: number) {
  const fs = filasParcelas(c, alt);
  return fs.length ? `<table class="sk-tab"><thead><tr><td></td><th scope="col">Del suelo</th><th scope="col">Mezclada</th><th scope="col">Más inestable</th></tr></thead><tbody>${fs.map((f) => `<tr><th scope="row">${f.n}<i>${f.q}</i></th>${f.v.map((v, j) => `<td>${f.nv[j] ? `<b>${v}</b>${marcaNivel(f.nv[j])}` : v}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
}

export const COLS_NIVEL = ['hPa', 'Altura m', 'Temp. °C', 'Rocío °C', 'Hum. %', 'Viento ° / nudos'];
/** Los niveles que se miran siempre, y el suelo. */
export function filasNiveles(d: PerfilResponse, c: C): string[][] {
  const s = c.perfil[0];
  if (!s) return [];
  const viento = (p: number) => { const n = d.sondeo.niveles.filter((q) => q.dir !== null && Math.abs(q.p - p) <= Math.max(2, p * 0.015)).sort((a, b) => Math.abs(a.p - p) - Math.abs(b.p - p))[0]; return n ? `${n0(n.dir!)}° / ${n0(n.v! / 0.514444)}` : '—'; };
  const ps = [s.p, ...[1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100].filter((p) => p < s.p - 3 && enP(c.perfil, p, 't') !== null)];
  return ps.map((p) => {
    const t = enP(c.perfil, p, 't')!, td = enP(c.perfil, p, 'td')!;
    return [n0(p), n0(enP(c.perfil, p, 'z')! + d.estacion.alt), n1(t), n1(td), n0(Math.min(100, (100 * es(td)) / es(t))), viento(p)];
  });
}
/** Qué resalta en una fila de niveles: por columna, la clase (▲ alto, ▼ bajo). */
export const resaltes = (f: string[]): ('hum' | 'seco' | 'viento' | null)[] => {
  const h = Number(f[4]), v = Number(f[5]?.split('/')[1]?.trim().replace('.', ''));
  return f.map((_, i) => (i === 4 ? (h >= HUM_ALTA ? 'hum' : h <= HUM_BAJA ? 'seco' : null) : i === 5 && v >= VIENTO_FUERTE_KT ? 'viento' : null));
};
export const FLECHA = { hum: '▲', seco: '▼', viento: '▲' } as const;
export const CLAVE_NIVELES = [['hum', `casi saturado, ${HUM_ALTA} % o más`], ['seco', `seco, ${HUM_BAJA} % o menos`], ['viento', `viento de ${VIENTO_FUERTE_KT} nudos o más`]] as const;
function niveles(d: PerfilResponse, c: C) {
  const fs = filasNiveles(d, c);
  return fs.length ? `<details class="sk-niv"${abierto ? ' open' : ''}><summary>Tabla de niveles</summary><table class="sk-tab"><thead><tr>${COLS_NIVEL.map((n) => `<th scope="col">${n}</th>`).join('')}</tr></thead><tbody>${fs.map((f) => { const r = resaltes(f); return `<tr><th scope="row">${f[0]}</th>${f.slice(1).map((x, i) => { const q = r[i + 1]; return `<td>${q ? `<b class="rs ${q}">${x} ${FLECHA[q]}</b>` : x}</td>`; }).join('')}</tr>`; }).join('')}</tbody></table><p class="sk-cl">${CLAVE_NIVELES.map(([k, n]) => `<span><b class="rs ${k}">${FLECHA[k]}</b>${n}</span>`).join('')}</p></details>` : '';
}

/** Todos los valores sueltos, por tema: [qué es, valor, aclaración]. */
export type Valor = [nombre: string, valor: string, aclaracion?: string, nivel?: Nivel4 | null];
export function grupos(c: C, alt: number): { t: string; xs: Valor[] }[] {
  const ini = c.perfil[0], mt = (z: number | null) => (z === null ? '—' : z > 0 ? km(z, alt) : 'en el suelo');
  const si = (v: number | null, k: string, x: (v: number) => string, h?: (v: number) => string, m?: Medida): Valor[] => (v === null ? [] : [[k, x(v), h?.(v), m && nivelDe(m, v)]]);
  const no = undefined;
  return [
    { t: 'Viento', xs: [...si(c.cort1, 'Cortante 0–1 km', kt, no, 'cort1'), ...si(c.cort3, 'Cortante 0–3 km', kt, no, 'cort3'), ...si(c.cort6, 'Cortante 0–6 km', kt, (v) => (v >= 18 ? 'alcanza para superceldas' : ''), 'cort6'), ...si(c.hel1, 'Helicidad 0–1 km', (v) => `${n0(v)} m²/s²`, no, 'hel1'), ...si(c.hel3, 'Helicidad 0–3 km', (v) => `${n0(v)} m²/s²`, () => 'para la que se desvía a la izquierda: negativa favorece que gire', 'hel3'),
      ...(c.media ? ([['Viento medio 0–6 km', hacia(c.media)], ['Supercelda a la izquierda', hacia(c.izq)], ['Supercelda a la derecha', hacia(c.der)]] as [string, string][]) : [])] },
    { t: 'Temperatura y humedad', xs: [...(ini ? ([['En el suelo', `${n1(ini.t)} °C, rocío ${n1(ini.td)} °C`, `bulbo húmedo ${n1(bulbo(ini.t, ini.td, ini.p))} °C`]] as [string, string, string][]) : []), ...si(c.conv, 'Temperatura convectiva', (v) => `${n1(v)} °C`, () => 'la que haría falta en el suelo para que arranquen solo por calor'), ...si(c.agua, 'Agua en la columna', (v) => `${n0(v)} mm`, no, 'agua'), ...si(c.grad75, 'Gradiente 700–500 hPa', (v) => `${n1(v)} °C/km`, () => 'cuánto se enfría el aire al subir: más es más inestable', 'grad75'),
      ...(ini ? ([['Altura de 0 °C', mt(c.cero)], ['Altura de −10 °C', mt(c.m10)], ['Altura de −20 °C', mt(c.m20)]] as [string, string][]) : [])] },
    { t: 'Índices clásicos', xs: [...si(c.dcape, 'DCAPE', (v) => `${n0(v)} J/kg`, () => 'energía del aire que baja: cuanta más, más fuertes pueden ser las ráfagas', 'dcape'), ...si(shipDe(c), 'SHIP', n1, () => 'granizo: desde 1, el ambiente deja que crezca grande', 'ship'), ...si(c.k, 'Índice K', (v) => `${n0(v)} °C`, no, 'k'), ...si(c.tt, 'Total de Totales', (v) => `${n0(v)} °C`, no, 'tt'), ...si(c.sho, 'Showalter', (v) => `${n1(v)} °C`, no, 'sho')] },
  ].filter((g) => g.xs.length);
}
/** «SMN · estación 87155 · 27,44° S, 59,05° O · 53 m · 22/12/2026 12 UTC». */
export const datosEstacion = (e: PerfilResponse['estacion'], t: string) => `${SERVICIO[e.pais]} · estación ${e.id} · ${grados(e.lat, 'S', 'N')}, ${grados(e.lon, 'O', 'E')} · ${n0(e.alt)} m · ${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)} ${t.slice(11, 13)} UTC`;

/** Un tema del análisis: la palabra, el número en su barra de bajo a muy alto y qué significa. */
function punto(x: Punto): string {
  const m = x.medida;
  return `<li><div class="sk-ah"><b>${x.nombre}</b><i class="nv n${x.id === 'humedad' ? 'h' : x.n}">${x.corto}</i></div>${m ? `<div class="sk-esc" role="img" aria-label="${m.nombre}: ${m.valor}"><div>${[0, 1, 2, 3].map((n) => `<i class="n${n}"></i>`).join('')}<u style="left:${lugarEnBarra(m.k, m.v).toFixed(1)}%"></u></div><p><span>${m.nombre} <b>${m.valor}</b></span>${m.cortes.map((k, i) => `<s style="left:${25 * (i + 1)}%">${k}</s>`).join('')}</p></div>` : ''}<p>${x.texto}</p></li>`;
}
function analisis(c: C): string {
  const xs = analizar(c), r = resumir(c, xs), fichas = (t: string, cl: string, ys: string[]) => (ys.length ? `<p class="${cl}"><b>${t}</b>${ys.map((y) => `<span>${y}</span>`).join('')}</p>` : '');
  return `<details class="sk-ana"${anaAbierto ? ' open' : ''}><summary>Análisis punto por punto</summary>
      <div class="sk-res"><p>${r.texto}</p>${fichas('A favor', 'fa', r.favor)}${fichas('En contra', 'co', r.contra)}</div>
      ${GRUPOS_ANALISIS.map((g) => { const ys = xs.filter((x) => g.ids.includes(x.id)); return ys.length ? `<h4 class="sec">${g.t}</h4><ul>${ys.map(punto).join('')}</ul>` : ''; }).join('')}
      <div class="sk-preg">${PREGUNTAS.map((p) => `<button type="button" data-sk-nubi="${p}">${p}</button>`).join('')}</div></details>`;
}

/** El recuadro de al lado de la hodógrafa: solo siglas. */
function recuadro(c: C): string {
  const t = tipoDe(c);
  return t ? `<div class="sk-pel n${t.n}" role="img" aria-label="Peligro posible: ${[t.titulo, ...t.top.map((x) => SIGLA_PELIGRO[x])].join(', ').toLowerCase()}"><span>Peligro posible</span><p><b>${SIGLAS[t.n]}</b>${t.top[0] ?? ''}</p>${t.top[1] ? `<p class="dos">${t.top[1]}</p>` : ''}</div>` : '';
}
/** Qué significa cada cosa: se abre desde la lista, para que el sondeo quede limpio. */
function guia(): string {
  const dl = (xs: (readonly [string, string])[]) => `<dl>${xs.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  return `<details class="sk-guia"${guiaAbierta ? ' open' : ''}><summary>Qué significa cada cosa</summary>
    <h4 class="sec">Recuadro «Peligro posible»</h4>
    <p>Dice para qué tormentas daba el aire que midió el globo, <strong>si se formaban</strong>. La primera sigla es el nivel; al lado va lo más favorable y abajo, lo segundo. Es una escala de Nubento: no es un pronóstico ni un aviso.</p>
    ${dl([['SVR', 'Severo: el aire daba para superceldas, con granizo o ráfagas fuertes.'], ['FTE', 'Fuerte: alguna tormenta podía ser fuerte.'], ['COM', 'Común: lluvia, rayos y algo de viento. También va acá si la tapa era muy fuerte.'], ['NULO', 'El aire casi no tenía energía para tormentas.'], ['GRZ', 'Granizo grande.'], ['RAF', 'Ráfagas fuertes.'], ['SUP', 'Superceldas: tormentas que giran y duran mucho.'], ['LLV', 'Lluvia fuerte en poco tiempo.']])}
    <h4 class="sec">Skew-T</h4>
    ${dl([['CAPE', 'Energía: cuánto empuja el aire que sube.'], ['CIN', 'La tapa: lo que frena a las tormentas para arrancar.'], ['LCL', 'Altura de la base de la nube.'], ['LFC', 'Desde dónde el aire sube solo.'], ['EL', 'Hasta dónde puede crecer la tormenta.']])}
    <h4 class="sec">Hodógrafa</h4>
    <p>Es el viento visto desde arriba. Cada punto de la línea es una altura: cuanto más lejos del centro, más fuerte sopla, y el lado dice <strong>hacia dónde va</strong>. Los aros son nudos. Línea larga: las tormentas se organizan. Línea curva cerca del suelo: ayuda a que giren.</p>
    <p>Izquierda y Derecha son hacia dónde irían las superceldas (método de Bunkers). En el hemisferio sur suele ser más fuerte la que se desvía a la izquierda. La zona sombreada es la helicidad de 0 a 3 km para esa.</p>
    <h4 class="sec">Mapa y gráficos</h4>
    ${dl([['De dónde es este sondeo', NOTA_MAPA], ...COMO_GRAFICOS])}</details>`;
}

const PREGUNTAS = ['¿Puede haber granizo?', '¿Hay tapa?', '¿Cuánto cambió desde el anterior?'];

/** Qué son las marcas del costado del dibujo, y a qué altura. */
const alturas = (p: Parcela, alt: number) => (p.cape < 100 ? '' : `<ul class="sk-alt">${([['LCL', 'Base de la nube', p.lcl], ['LFC', 'Arranque', p.lfc], ['EL', 'Techo', p.el]] as const).map(([k, n, z]) => (z === null ? '' : `<li><b>${k}</b><span>${n}</span><strong>${km(z, alt)}</strong></li>`)).join('')}</ul>`);

function ficha(m: SondeosModel, e: SondeosResponse['estaciones'][0], t: string) {
  const r = m.perfil!(e.id, t), lista = e.sondeos;
  const horas = `<nav class="times sk-h" aria-label="Sondeos de ${esc(e.nombre)}">${lista.map((s) => `<button type="button" class="tchip" data-sond-t="${s.t}" aria-pressed="${s.t === t}">${cuandoSondeo(s.t, m.now, true)}</button>`).join('')}</nav>`;
  const cab = `<div class="rio-fh"><div><h3>${esc(e.nombre)}</h3><span class="muted">${PAISES[e.pais].bandera} Globo de ${esc(cuandoSondeo(t, m.now))}</span><span class="muted small sk-id">${datosEstacion(e, t)}</span></div><button type="button" class="link" data-sond="">Ver todos</button></div>`;
  if (!r.d) return `<section class="rio-ficha sk-ficha">${cab}${horas}<p class="muted small sk-carga">${r.error ? `No se pudo cargar: ${esc(r.error)}` : 'Cargando el sondeo…'}</p></section>`;
  const { c, svg } = dibujar(r.d), s = r.d.sondeo;
  const viejo = m.now - Date.parse(t) > 26 * 3600_000;
  const g = c.mez && c.mas, ho = hodografa(r.d, c), q = parcelaElegida(), pa = c[q];
  // Recién cuando la ficha está puesta.
  setTimeout(() => void completarMapita(r.d!.estacion));
  const op = (k: string, n: string) => `<button type="button" data-sk-parc="${k}" aria-pressed="${k === q}">${n}</button>`;
  return `<section class="rio-ficha sk-ficha" style="--c:${capeColorSondeo(c.mez?.cape ?? null)}">${cab}${horas}
    <div class="sk-acc"><button type="button" data-sk-bajar>${trazo(ICO.bajar)}Descargar imagen</button><button type="button" data-sk-nubi="¿Qué dice este sondeo?">${trazo('<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-7L8 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/>')}Preguntarle a Nubi</button></div>
    <figure class="gr-fig"><h4 class="sec">De dónde es este sondeo</h4>${mapita(r.d, c)}</figure>
    <div class="sk-caja"><h4 class="sec">Temperatura y humedad (Skew-T)</h4>
      ${g ? `<div class="seg" role="group" aria-label="Aire que sube">${op('sup', 'Del suelo')}${op('mez', 'Mezclado')}${op('mas', 'Más inestable')}</div>` : ''}
      <p class="sk-lee" data-sk-lee>Pasá el dedo o el mouse por el dibujo para leer cada altura</p>${svg}
      <p class="sk-ley"><span><i class="a"></i>Temperatura</span><span><i class="b"></i>Punto de rocío</span><span><i class="w"></i>Bulbo húmedo</span>${g ? '<span><i class="p"></i>Aire que sube</span>' : ''}${nubes(c).length ? '<span><i class="nb"></i>Casi saturado (nubes)</span>' : ''}${pa && pa.cape >= 1 ? '<span><i class="e"></i>Energía (CAPE)</span><span><i class="n"></i>Tapa (CIN)</span>' : ''}</p>${pa ? alturas(pa, e.alt) : ''}</div>
    <div class="sk-caja"><h4 class="sec">Viento con la altura (hodógrafa)</h4>
      ${ho ? ho : '<p class="muted small">Este globo no mandó viento suficiente para dibujarla.</p>'}<div class="sk-pie">${ho ? `<p class="sk-ley ho-ley">${CAPAS.map((n, i) => `<span><i class="c${i}"></i>${n}</span>`).join('')}</p>` : '<span></span>'}${recuadro(c)}</div></div>
    ${graficos(r.d, c, pa).map(grafico).join('')}
    ${analisis(c)}
    ${g ? `<h4 class="sec">Energía según de dónde sube el aire</h4>${parcelas(c, e.alt)}` : ''}
    ${grupos(c, e.alt).map((x) => `<h4 class="sec">${x.t}</h4><ul class="sk-v2">${x.xs.map(([k, v, h, nv]) => `<li><span>${k}</span><span class="va">${marcaNivel(nv ?? null)}<b>${v}</b></span>${h ? `<i>${h}</i>` : ''}</li>`).join('')}</ul>`).join('')}
    ${niveles(r.d, c)}
    <p class="muted small">${viejo ? '<b>No es de hoy.</b> ' : ''}Es lo que midió el globo${s.largada ? `, soltado a las ${new Date(s.largada).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ })}` : ''}: el aire cambia durante el día. Los índices los calcula Nubento con esas mediciones. Alturas sobre el nivel del mar; en los gráficos, sobre el suelo.</p>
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
  return `${cab}${guia()}<ul class="rio-l">${xs.map(({ q, d }) => {
    const s = q.sondeos[0], viejo = m.now - Date.parse(s.t) > 26 * 3600_000;
    return `<li><button type="button" class="rio-fila" data-sond="${q.id}" style="--c:${viejo ? '#94a3b8' : capeColorSondeo(s.cape)}"><span class="rio-n"><strong>${esc(q.nombre)}</strong><span class="muted">${PAISES[q.pais].bandera} ${esc(cuandoSondeo(s.t, m.now))}${d !== null ? ` · a ${n0(d)} km` : ''}</span></span>
      <span class="rio-v">${s.cape !== null ? `<b>${n0(s.cape)}</b><span class="rio-d">CAPE, ${capeTexto(s.cape)}</span>` : '<span class="rio-d">no llegó alto</span>'}</span></button></li>`;
  }).join('')}</ul>`;
}
