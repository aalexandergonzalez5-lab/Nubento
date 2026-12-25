/** Los dibujos y textos de El Niño, la oscilación antártica y la de Madden-Julian. Sin red ni DOM: se prueba solo. */
import { faseMjo, fuerzaMjo, giroMjo, type Antartica, type Chance, type ClimaResponse, type Madden, type Pacifico } from '../../shared/clima.ts';
import type { Enso } from '../../shared/nino.ts';
import { ensoHtml, FUERZA } from '../rios/nino.ts';
import { PLANO, POLAR } from './costas.ts';
import { dibujo, num, type GrafClima } from './grafico-clima.ts';

export type Tema = 'historia' | 'mapas' | 'enso' | 'aao' | 'mjo' | 'tornados';
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const diaDe = (d: string) => `${Number(d.slice(8))} de ${MES[Number(d.slice(5, 7)) - 1]}`;
const m3 = (d: string) => MES[Number(d.slice(5, 7)) - 1].slice(0, 3);
const mesDe = (d: string) => `${MES[Number(d.slice(5, 7)) - 1]} de ${d.slice(0, 4)}`;
/** Estación del año de acá: 0 verano, 1 otoño, 2 invierno, 3 primavera (por trimestres, como en los estudios). */
export const estacion = (now: number) => Math.floor(((new Date(now - 3 * 3600_000).getUTCMonth() + 1) % 12) / 3);

/** En una o dos palabras, para los botones de arriba. */
export function resumen(c: ClimaResponse | null): Record<Tema, string> {
  const i = c?.enso?.indice, k = i ? FUERZA.findLastIndex(([x]) => Math.abs(i.v) >= x) : -1, a = c?.aao && ultimoAao(c.aao), m = c?.mjo;
  return {
    enso: !c ? '…' : !c.enso ? 'Sin datos' : !c.enso.que ? 'Neutral' : k < 0 ? c.enso.que : `${c.enso.que === 'La Niña' ? 'Niña' : 'Niño'} ${FUERZA[k][1].toLowerCase()}`,
    aao: !c ? '…' : a ? signoAao(a.v) : 'Sin datos',
    historia: 'Tu zona desde 1950',
    mapas: 'Lluvia, campo, mar y fuegos',
    mjo: !c ? '…' : m ? (fuerzaMjo(m.hoy) < 1 ? 'Débil' : LUGAR[faseMjo(m.hoy) - 1].corto) : 'Sin datos',
    tornados: 'El corredor',
  };
}

// ---------- El Niño ----------
/** Las cuatro zonas del Pacífico: [oeste, este, sur, norte] en grados este. La 3.4 se encima con la 3 y la 4: se dibuja lo que queda libre. */
const ZONAS: [string, number, number, number, number][] = [['1+2', 270, 280, -10, 0], ['3', 240, 270, -5, 5], ['3.4', 190, 240, -5, 5], ['4', 160, 190, -5, 5]];
const calor = (v: number) => (Math.abs(v) < 0.5 ? '#9aa3ad' : v > 0 ? (v >= 4 ? '#b91c1c' : v >= 2 ? '#ea580c' : '#f59e0b') : v <= -2 ? '#1d4ed8' : '#3b82f6');
/** `mar`: el dibujo con la temperatura real del satélite, para poner de fondo. */
function pacifico(e: Enso, mar: string | null): string {
  return `<svg viewBox="118 -30 192 62" class="oc-map" role="img" aria-label="Agua del Pacífico contra lo normal: ${ZONAS.map(([n], i) => `zona ${n}, ${num(e.zonas[i])} grados`).join('; ')}">${mar ? `<image href="${mar}" x="118" y="-32" width="192" height="64" preserveAspectRatio="none"/>` : ''}<path d="${PLANO}" class="oc-t"/><path d="${PLANO}" class="oc-t" transform="translate(360 0)"/><path d="M118 0H310" class="oc-ec"/>
    ${ZONAS.map(([n, w, o, s, t], i) => { const x = i ? (w + o) / 2 : 262, y = i ? -10 : 19; return `<rect x="${w}" y="${-t}" width="${o - w}" height="${t - s}" fill="${mar ? 'none' : calor(e.zonas[i])}" class="oc-z${mar ? ' oc-zm' : ''}"/>${i ? '' : '<path d="M275 11L266 14" class="oc-g"/>'}<text x="${x}" y="${y}" text-anchor="middle" class="oc-v">${num(e.zonas[i])}°</text>${i === 2 ? '<text x="215" y="2" text-anchor="middle" class="oc-en">3.4</text>' : ''}`; }).join('')}
    <text x="133" y="27" text-anchor="middle" class="oc-n">Australia</text><text x="307" y="27" text-anchor="end" class="oc-n">Sudamérica</text></svg>`;
}
type Parte = [n: number, fondo: string, letra: string, que: string];
const barra = (t: string, x: Parte[]) => `<div><span>${t}</span><p role="img" aria-label="${x.map((q) => `${q[0]} % ${q[3]}`).join(', ')}">${x.map(([n, f, c]) => (n ? `<i style="flex:${n};background:${f};color:${c}">${n >= 12 ? `${n}%` : ''}</i>` : '')).join('')}</p></div>`;
const partes = (filas: [string, Parte[]][]) => `<div class="oc-ch"><p class="oc-ley">${filas[0][1].map((q) => `<span><i style="background:${q[1]}"></i>${q[3]}</span>`).join('')}</p>${filas.map(([t, x]) => barra(t, x)).join('')}</div>`;
const ROJO = '#dc2626', GRIS = '#9aa3ad', AZUL = '#2563eb', NARANJA = '#ea580c';
const chancesHtml = (x: Chance[]) => partes(x.map((c) => [c.t, [[c.nino, ROJO, '#fff', 'El Niño'], [c.neutral, GRIS, '#10151c', 'Neutral'], [c.nina, AZUL, '#fff', 'La Niña']]]));

const marcasMes = (x: [string, number][], cada: number): [number, string][] => x.flatMap(([d], k) => (k % cada === 0 ? [[k, `${m3(d)} ${d.slice(2, 4)}`] as [number, string]] : []));
const grados = (v: number) => `${num(v) } °C`;
export const grafSemanas = (e: Enso): GrafClima => ({ id: 'sem', alt: 'Agua del Pacífico central contra lo normal, semana a semana, el último año', x: e.semanas.map(([d, v]) => [`Semana del ${diaDe(d)}`, v]), cortes: [[0.5, 'desde acá, Niño'], [-0.5, 'desde acá, Niña']], marcas: marcasMes(e.semanas, 13), tope: 1, piso: -1, tx: grados });
export const grafCalor = (p: Pacifico): GrafClima => ({ id: 'cal', alt: 'Calor del agua entre la superficie y 300 metros, mes a mes, los últimos dos años', x: p.calor.map(([d, v]) => [mesDe(d), v]), barras: true, marcas: marcasMes(p.calor, 6), tope: 1, piso: -1, tx: grados });
export const grafIos = (p: Pacifico): GrafClima => ({ id: 'ios', alt: 'Índice de Oscilación del Sur, mes a mes, los últimos dos años', x: p.ios.map(([d, v]) => [mesDe(d), v]), barras: true, marcas: marcasMes(p.ios, 6), tope: 2, piso: -2, alReves: true, tx: (v) => num(v)  });

/** Las señales que miran los especialistas, cada una dicha en una línea. `v`: hacia el Niño (1), hacia la Niña (−1) o ninguna (0). Cortes de Nubento, salvo el medio grado del agua. */
export function senales(c: ClimaResponse): { t: string; v: -1 | 0 | 1; dice: string }[] {
  const lado = (x: number, corte: number): -1 | 0 | 1 => (x >= corte ? 1 : x <= -corte ? -1 : 0), out: { t: string; v: -1 | 0 | 1; dice: string }[] = [], e = c.enso, p = c.pacifico;
  if (e) { const [, v] = e.semanas.at(-1)!, a = lado(v, 0.5); out.push({ t: 'Agua de arriba', v: a, dice: `${grados(v)}: ${a > 0 ? 'más caliente' : a < 0 ? 'más fría' : 'cerca'} ${a ? 'que' : 'de'} lo normal.` }); }
  if (p) {
    const [, v] = p.calor.at(-1)!, antes = p.calor.at(-2)![1], a = lado(v, 0.5), cambia = Math.abs(v - antes) < 0.2 ? 'Sigue parecido al mes anterior.' : Math.abs(v) < Math.abs(antes) ? 'Aflojó contra el mes anterior.' : 'Creció contra el mes anterior.';
    out.push({ t: 'Agua de abajo', v: a, dice: `${grados(v)}: ${a > 0 ? 'hay calor guardado para seguir alimentándolo' : a < 0 ? 'hay agua fría guardada abajo' : 'no hay calor ni frío guardado'}. ${cambia}` });
    const u = p.ios.slice(-3), m = u.reduce((q, x) => q + x[1], 0) / u.length, b = lado(-m, 0.5);
    out.push({ t: 'El aire', v: b, dice: `${b > 0 ? 'Las presiones acompañan a El Niño' : b < 0 ? 'Las presiones acompañan a La Niña' : 'Las presiones no se definen'} (${num(m) } en promedio, los últimos tres meses).` });
  }
  const q = c.chances?.x[Math.min(3, c.chances.x.length - 1)];
  if (q) { const a = q.nino >= 50 ? 1 : q.nina >= 50 ? -1 : 0; out.push({ t: 'Lo que viene', v: a, dice: `Para ${q.t}: ${a > 0 ? `${q.nino} % de chances de que siga El Niño` : a < 0 ? `${q.nina} % de chances de La Niña` : 'lo más probable es que no haya ninguno'}.` }); }
  return out;
}
const senalesHtml = (x: ReturnType<typeof senales>) => `<ul class="oc-se">${x.map((q) => `<li class="${q.v > 0 ? 'c' : q.v < 0 ? 'f' : ''}"><i>${q.v > 0 ? 'Niño' : q.v < 0 ? 'Niña' : 'Neutral'}</i><span><b>${q.t}</b>${q.dice}</span></li>`).join('')}</ul>`;
export function ensoTema(c: ClimaResponse, mar: { img: string; dia: string } | null = null): string {
  if (!c.enso) return '<p class="ini-sub">Ahora no se pudo leer el informe de la NOAA. Probá más tarde.</p>';
  const n = c.enso.que === 'La Niña';
  return `<h2>El Niño y La Niña</h2><p class="ini-sub">El agua del Pacífico, a la altura del ecuador, se calienta (Niño) o se enfría (Niña) durante meses y mueve las lluvias de medio mundo.</p>
  ${pacifico(c.enso, mar?.img ?? null)}<p class="ini-sub oc-pie">${mar ? `Los colores son la temperatura del mar contra lo normal, medida por satélite el ${diaDe(mar.dia)}: rojo, más caliente; azul, más fría. ` : ''}Los números dicen cuántos grados se aparta cada zona, en la última semana. La del medio (3.4) es la que se usa para decir si hay Niño.</p>
  <h3>Las señales, una por una</h3><p class="ini-sub">Cuando todas apuntan al mismo lado, la señal es clara.</p>${senalesHtml(senales(c))}
  <h3>Cómo está</h3>${ensoHtml(c.enso)}
  <h3>Semana a semana</h3>${dibujo(grafSemanas(c.enso))}
  ${c.pacifico ? `<h3>El calor escondido abajo</h3><p class="ini-sub">Es el agua entre la superficie y los 300 metros. Funciona como un tanque: suele cambiar unos meses antes que la de arriba. Si se vacía, El Niño se apaga.</p>${dibujo(grafCalor(c.pacifico))}
  <h3>Si el aire acompaña</h3><p class="ini-sub">Compara la presión de Tahití con la de Darwin, en Australia. Para abajo empuja a El Niño; para arriba, a La Niña.</p>${dibujo(grafIos(c.pacifico))}` : ''}
  ${c.chances ? `<h3>Qué se espera</h3><p class="ini-sub">Las chances de la NOAA para cada tres meses (${c.chances.mes}).</p>${chancesHtml(c.chances.x)}` : ''}
  <h3>Qué suele hacer acá</h3>
  <ul class="oc-l"><li${c.enso.que && !n ? ' class="on"' : ''}><b>Con El Niño</b>más lluvia en primavera y verano en el Litoral, el centro y noreste argentino, Uruguay y el sur de Brasil. Crecidas más grandes del Paraná y el Uruguay.</li><li${n ? ' class="on"' : ''}><b>Con La Niña</b>menos lluvia en esas mismas zonas, y más chances de sequía.</li></ul>
  <p class="ini-sub">Cambia las chances de toda una temporada. No dice si va a llover un día.</p>
  <p class="ini-fte">Datos: <a href="https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_advisory/ensodisc_Sp.shtml" target="_blank" rel="noopener">NOAA</a>. Los gráficos son nuestros. El efecto en cada río está en Ríos → El Niño.</p>`;
}

// ---------- Antártica ----------
export const ultimoAao = (a: Antartica) => (a.dias.length ? { d: a.dias.at(-1)![0], v: a.dias.at(-1)![1], dia: true } : a.meses.length ? { d: a.meses.at(-1)![0], v: a.meses.at(-1)![1], dia: false } : null);
/** Cerca de cero (menos de medio punto) no se dice ni una cosa ni la otra: criterio de Nubento. */
export const signoAao = (v: number) => (Math.abs(v) < 0.5 ? 'Cerca de cero' : v > 0 ? 'Positiva' : 'Negativa');
function polo(v: number, hielo: string | null): string {
  // El cinturón es un dibujo: con positivo se cierra sobre la Antártida; con negativo se abre hacia nosotros.
  const r = 38 - Math.max(-2, Math.min(2, v)) * 5.5, fl = [20, 80, 140, 200, 260, 320];
  return `<svg viewBox="-66 -66 132 132" class="oc-polo" role="img" aria-label="Mirando desde el Polo Sur: el cinturón de vientos está ${v >= 0.5 ? 'cerrado sobre la Antártida' : v <= -0.5 ? 'abierto hacia el norte, más cerca de nosotros' : 'más o menos en su lugar'}"><circle r="65" class="oc-mar"/><g clip-path="url(#oc-c)">${hielo ? `<image href="${hielo}" x="-40" y="-40" width="80" height="80"/>` : ''}<path d="${POLAR}" class="oc-t"/></g><clipPath id="oc-c"><circle r="65"/></clipPath>
    <circle r="38" class="oc-norm"/><circle r="${r.toFixed(1)}" class="oc-cin"/>${fl.map((a) => { const q = (a * Math.PI) / 180, x = r * Math.sin(q), y = -r * Math.cos(q); return `<path d="M-3.4 -3L2.6 0L-3.4 3" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a})" class="oc-fl"/>`; }).join('')}
    <text y="2.5" text-anchor="middle" class="oc-n">Antártida</text></svg>`;
}
const val = (v: number) => num(v) ;
export const grafDias = (a: Antartica): GrafClima => ({ id: 'dia', alt: 'Índice antártico de cada día, los últimos cuatro meses, y el pronóstico', x: a.dias.map(([d, v]) => [diaDe(d), v]), prono: a.prono.map((p) => [`${diaDe(p.dia)}, pronóstico`, p.medio, p.min, p.max]), marcas: a.dias.flatMap(([d], k) => (d.endsWith('-01') ? [[k, `1 ${m3(d)}`] as [number, string]] : [])), tope: 2, tx: val });
export const grafMeses = (a: Antartica): GrafClima => ({ id: 'mes', alt: 'Promedio de cada mes, los últimos dos años', x: a.meses.map(([d, v]) => [mesDe(d), v]), barras: true, marcas: marcasMes(a.meses, 6), tope: 2, tx: val });
/** De −4 a +4, con el punto de hoy. */
const regla = (v: number) => `<div class="oc-reg" role="img" aria-label="${val(v)} en una escala de menos 4 a 4"><div><i style="left:${(((Math.max(-4, Math.min(4, v)) + 4) / 8) * 100).toFixed(1)}%"></i></div><p><span>Negativa</span><span>0</span><span>Positiva</span></p></div>`;
/** Lo raro que es el valor de hoy, contra todos los días desde 1979. */
export const rareza = (p: number) => (p >= 90 ? `Está más alto que en ${p} de cada 100 días desde 1979: es un valor poco común.` : p <= 10 ? `Está más bajo que en ${100 - p} de cada 100 días desde 1979: es un valor poco común.` : 'Es un valor común: aparece seguido desde que hay registros (1979).');
/** Cuántas versiones del pronóstico van para cada lado, en tres momentos. */
function versiones(a: Antartica): string {
  const q = [2, 6, 13].flatMap((k) => (a.prono[k] ? [a.prono[k]] : [])), pc = (x: number, n: number) => Math.round((x / n) * 100);
  return q.length ? partes(q.map((p) => { const s = pc(p.pos, p.n), b = pc(p.neg, p.n); return [`${Number(p.dia.slice(8))} ${m3(p.dia)}`, [[s, NARANJA, '#fff', 'Positiva'], [100 - s - b, GRIS, '#10151c', 'Cerca de cero'], [b, AZUL, '#fff', 'Negativa']]]; })) : '';
}
/** Hacia dónde va, dicho en una frase. */
export function rumbo(a: Antartica): string {
  const u = a.dias.at(-1)?.[1], p = a.prono[6];
  if (u === undefined || !p) return '';
  const de = signoAao(u), va = signoAao(p.medio), s = `En una semana la NOAA la espera ${va.toLowerCase()} (${val(p.medio)}).`;
  return Math.abs(p.medio - u) < 0.5 ? `${s} Casi sin cambios.` : `${s} ${p.medio < u ? 'Va en baja: el cinturón se abre' : 'Va en alza: el cinturón se cierra'}${de !== va && p.medio < u ? ', así que los frentes fríos tienen el camino más libre que ahora' : ''}.`;
}
/** Qué suele pasar acá según la estación. Silvestri y Vera (2003) y Garreaud y otros (2009): solo lo que esos trabajos encontraron. */
export function efectoAao(v: number, est: number): string {
  if (Math.abs(v) < 0.5) return 'Ahora está cerca de cero: no empuja el tiempo para ningún lado.';
  const p = v > 0;
  if (est === 3) return p ? 'En primavera, así suele llover menos en el noreste argentino, Uruguay, Paraguay y el sur de Brasil.' : 'En primavera, así suele llover más en el noreste argentino, Uruguay, Paraguay y el sur de Brasil.';
  if (est === 0) return p ? 'En verano, así la Patagonia suele estar más cálida, y su mitad norte más seca.' : 'En verano, así la Patagonia suele estar más fresca, y su mitad norte más húmeda.';
  return p ? 'Así la Patagonia suele estar más cálida que lo normal. En el resto, en esta época el efecto es menos claro.' : 'Así la Patagonia suele estar más fría que lo normal. En el resto, en esta época el efecto es menos claro.';
}
export function aaoTema(a: Antartica | null, now: number, hielo: { img: string; dia: string; dice: string; graf: GrafClima } | null = null): string {
  const u = a && ultimoAao(a);
  if (!a || !u) return '<p class="ini-sub">Ahora no se pudo leer el índice de la NOAA. Probá más tarde.</p>';
  const s = signoAao(u.v);
  return `<h2>Oscilación antártica</h2><p class="ini-sub">Alrededor de la Antártida gira un cinturón de vientos muy fuertes. A veces se cierra sobre el polo y a veces se abre hacia nosotros.</p>
  <section class="nn-c oc-dos">${polo(u.v, hielo?.img ?? null)}<div><p class="nn-e">${s}</p><p class="nn-n"><b>${num(u.v)}</b></p><p class="muted small">${u.dia ? `${diaDe(u.d)}` : `promedio de ${mesDe(u.d)}`}</p><p>${s === 'Positiva' ? 'El cinturón está cerrado: los frentes fríos pasan más al sur.' : s === 'Negativa' ? 'El cinturón está abierto: los frentes fríos llegan más fácil al norte.' : 'El cinturón está más o menos en su lugar de siempre.'}</p></div>${regla(u.v)}${u.dia && a.puesto !== null ? `<p class="muted small oc-an">${rareza(a.puesto)}</p>` : ''}</section>
  <p class="ini-sub oc-pie">La línea de rayas es su lugar normal. Los vientos son un dibujo para entenderlo, no una medición.${hielo ? ` Lo blanco es el hielo del mar que vio el satélite el ${diaDe(hielo.dia)}.` : ''}</p>
  <h3>Qué significa ahora</h3><p class="oc-q">${efectoAao(u.v, estacion(now))}</p>
  ${a.dias.length ? `<h3>Día por día</h3>${dibujo(grafDias(a))}${a.prono.length ? `<p class="ini-sub">Con rayas violetas, el pronóstico; la zona clara es todo lo que ve posible. Cuanto más ancha, menos seguro.</p><h3>Qué viene</h3><p class="oc-q">${rumbo(a)}</p><p class="ini-sub">El modelo se corre ${a.prono[0].n} veces con pequeños cambios. Esto es cuántas de esas veces da para cada lado:</p>${versiones(a)}` : ''}` : ''}
  <h3>Mes por mes</h3>${dibujo(grafMeses(a))}
  ${hielo ? `<h3>El hielo del mar</h3><p class="oc-q">${hielo.dice}</p>${dibujo(hielo.graf)}` : ''}
  <h3>En criollo</h3>
  <ul class="oc-l"><li${s === 'Positiva' ? ' class="on"' : ''}><b>Positiva</b>vientos cerrados sobre el polo. Los frentes se quedan más al sur.</li><li${s === 'Negativa' ? ' class="on"' : ''}><b>Negativa</b>vientos abiertos hacia el norte. Los frentes y el aire frío suben más.</li></ul>
  <p class="ini-sub">Cambia en días o semanas, así que sirve para la tendencia, no para un día puntual.</p>
  <p class="ini-fte">Índice: <a href="https://www.cpc.ncep.noaa.gov/products/precip/CWlink/daily_ao_index/aao/aao.shtml" target="_blank" rel="noopener">NOAA</a>. Efectos: <a href="https://doi.org/10.1029/2003GL018277" target="_blank" rel="noopener">Silvestri y Vera, 2003</a>, y <a href="https://doi.org/10.1016/j.palaeo.2007.10.032" target="_blank" rel="noopener">Garreaud y otros, 2009</a>. La relación cambió con las décadas: no siempre se cumple.</p>`;
}

// ---------- Madden-Julian ----------
const LUGAR: { corto: string; en: string }[] = [
  { corto: 'En África', en: 'sobre África' }, { corto: 'En el Índico', en: 'sobre el oeste del océano Índico' }, { corto: 'En el Índico', en: 'sobre el este del océano Índico' },
  { corto: 'En Indonesia', en: 'sobre Indonesia' }, { corto: 'En Indonesia', en: 'sobre el este de Indonesia' }, { corto: 'En el Pacífico', en: 'entrando al Pacífico' }, { corto: 'En el Pacífico', en: 'sobre el Pacífico' }, { corto: 'En América', en: 'cruzando hacia América' },
];
/** Más o menos en qué longitud están las lluvias al empezar cada fase (Wheeler y Hendon, 2004). */
const LON = [15, 55, 75, 95, 120, 140, 160, 195, 375];
export const lonMjo = (g: number) => { const k = Math.min(7, Math.floor(g)); return (LON[k] + (LON[k + 1] - LON[k]) * (g - k)) % 360; };
/** Los atributos de la nube del mapa y del punto de la rueda para un momento: se usan al dibujar y al animar. */
export const nubeEn = (p: { x: number; y: number }) => { const f = fuerzaMjo(p); return { x: `translate(${lonMjo(giroMjo(p)).toFixed(1)} 0)`, r: 9 + Math.min(3, f) * 5, op: f < 1 ? 0.14 : Math.min(0.6, 0.2 + f * 0.16) }; };
const elipses = (r: number) => [-360, 0, 360].map((q) => `<ellipse cx="${q}" rx="${(r * 1.5).toFixed(1)}" ry="${r.toFixed(1)}"/>`).join('');
function cinta(m: Madden): string {
  const h = nubeEn(m.hoy), f = m.fin && fuerzaMjo(m.fin) >= 1 ? nubeEn(m.fin) : null;
  return `<svg viewBox="0 -42 360 84" class="oc-map oc-cinta" role="img" aria-label="Dónde están hoy las lluvias de la oscilación de Madden-Julian: ${LUGAR[faseMjo(m.hoy) - 1].en}${fuerzaMjo(m.hoy) < 1 ? ', pero con poca fuerza' : ''}"><path d="${PLANO}" class="oc-t"/><path d="${PLANO}" class="oc-t" transform="translate(360 0)"/><path d="M0 0H360" class="oc-ec"/>${f ? `<g transform="${f.x}" class="oc-fin">${elipses(f.r)}<text y="-17" text-anchor="middle">En 2 semanas</text></g>` : ''}<g transform="${h.x}" class="oc-hoy" data-mj="nube" style="fill-opacity:${h.op}">${elipses(h.r)}<text y="4" text-anchor="middle" data-mj="t">Hoy</text></g>
    <path d="M150 34H206M199 29.5L206 34L199 38.5" class="oc-va"/><text x="143" y="37.5" text-anchor="end" class="oc-n">viaja hacia el este</text></svg>`;
}
export const escalaRueda = (m: Madden) => 88 / Math.max(2.5, ...[m.hoy, ...(m.fin ? [m.fin] : []), ...m.antes].map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)) + 0.3));
/** La rueda de los especialistas, con los nombres de los lugares en vez de números sueltos. */
function rueda(m: Madden): string {
  const e = escalaRueda(m), q = (p: { x: number; y: number }) => `${(p.x * e).toFixed(1)} ${(-p.y * e).toFixed(1)}`;
  const c = [...m.antes, m.hoy];
  return `<svg viewBox="-125 -112 250 224" class="oc-rueda" role="img" aria-label="El gráfico de los especialistas: hoy en la fase ${faseMjo(m.hoy)}, con fuerza ${num(fuerzaMjo(m.hoy)).slice(1)}"><rect x="-90" y="-90" width="180" height="180" rx="8" class="oc-mar"/><path d="M-90 -90L90 90M-90 90L90 -90M-90 0H90M0 -90V90" class="oc-r"/><circle r="${e.toFixed(1)}" class="oc-cen"/>
    ${Array.from({ length: 8 }, (_, k) => { const a = ((k * 45 + 22.5 - 180) * Math.PI) / 180; return `<text x="${(Math.cos(a) * 78).toFixed(1)}" y="${(-Math.sin(a) * 78 + 4).toFixed(1)}" text-anchor="middle" class="oc-num">${k + 1}</text>`; }).join('')}
    <text y="-97" text-anchor="middle" class="oc-n">Pacífico</text><text y="106" text-anchor="middle" class="oc-n">Índico</text><text transform="translate(-98 0) rotate(-90)" text-anchor="middle" class="oc-n">América y África</text><text transform="translate(98 0) rotate(90)" text-anchor="middle" class="oc-n">Indonesia</text>
    ${c.length > 1 ? `<path d="M${c.map(q).join('L')}" class="oc-cam"/>` : ''}${m.fin ? `<path d="M${q(m.hoy)}L${q(m.fin)}" class="oc-cam oc-pr"/><circle r="4.5" transform="translate(${q(m.fin)})" class="oc-pf"/>` : ''}<circle r="6" transform="translate(${q(m.hoy)})" class="oc-ph" data-mj="punto"/></svg>`;
}
export const grafFuerza = (m: Madden): GrafClima => { const x = [...m.antes, m.hoy]; return { id: 'fue', alt: 'Fuerza de la oscilación cada día', x: x.map((p) => [diaDe(p.dia), fuerzaMjo(p)]), cortes: [[1, 'desde acá se nota']], marcas: x.flatMap((p, k) => (/-(01|15)$/.test(p.dia) ? [[k, `${Number(p.dia.slice(8))} ${m3(p.dia)}`] as [number, string]] : [])), tope: 2, piso: 0, signo: false, tx: (v) => num(v, 1, false)  }; };
const POR_FASE = ['África', 'Índico oeste', 'Índico este', 'Indonesia', 'Indonesia este', 'Pacífico oeste', 'Pacífico', 'América'];
/** Cada lugar por donde pasa y qué nos toca en esta época. Solo lo que encontró el estudio. */
export function tocaMjo(f: number, est: number): { t: string; c: '' | 'mas' | 'menos' } {
  if (est === 0) return f === 3 || f === 4 ? { t: 'Más lluvia', c: 'mas' } : f === 8 || f === 1 ? { t: 'Menos lluvia', c: 'menos' } : { t: 'Sin efecto claro', c: '' };
  return { t: 'Sin efecto claro', c: '' };
}
const fasesHtml = (m: Madden, est: number) => `<ol class="oc-fa">${POR_FASE.map((n, k) => { const q = tocaMjo(k + 1, est), on = fuerzaMjo(m.hoy) >= 1 && faseMjo(m.hoy) === k + 1; return `<li class="${q.c}${on ? ' on' : ''}"><em>${k + 1}</em><b>${n}</b><span>${on ? 'Hoy acá. ' : ''}${q.t}</span></li>`; }).join('')}</ol>`;
/** Qué suele pasar acá con cada fase: Alvarez y otros (2016). Donde no encontraron una señal clara, se dice. */
export function efectoMjo(p: { x: number; y: number }, est: number): string {
  if (fuerzaMjo(p) < 1) return 'Ahora está débil: no cambia el tiempo de acá. Es lo mismo que si no estuviera.';
  const f = faseMjo(p);
  if (est === 0 && (f === 3 || f === 4)) return 'En verano, así suele llover más en el centro y noreste argentino, Uruguay y el sur de Brasil, y estar más fresco.';
  if (est === 0 && (f === 8 || f === 1)) return 'En verano, así suele llover más en el centro y este de Brasil, y menos en el centro y noreste argentino y Uruguay.';
  if (est === 3 && (f === 7 || f === 8)) return 'En primavera, así suele llover más en el centro y este de Brasil.';
  return 'En esta posición y época, los estudios no encuentran un efecto claro para nuestra zona.';
}
export function mjoTema(m: Madden | null, now: number, nino: boolean): string {
  if (!m) return '<p class="ini-sub">Ahora no se pudo leer el índice de la NOAA. Probá más tarde.</p>';
  const f = fuerzaMjo(m.hoy), deb = f < 1, g = m.fin, est = estacion(now);
  return `<h2>Oscilación de Madden-Julian</h2><p class="ini-sub">Es una zona gigante de lluvias y tormentas que da la vuelta al mundo por el trópico, siempre hacia el este, en 30 a 60 días. Por donde pasa, llueve más.</p>
  ${cinta(m)}
  ${m.antes.length > 4 ? `<div class="oc-play"><button type="button" data-mj="play">▶ Ver los últimos ${m.antes.length} días</button><b data-mj="dia"></b></div>` : ''}
  <section class="nn-c"><p class="nn-e">${deb ? 'Hoy está débil' : `Hoy está ${LUGAR[faseMjo(m.hoy) - 1].en}`}</p><p>${deb ? 'Tan débil que no se distingue bien dónde anda: el lugar del mapa es apenas una referencia.' : `Con fuerza ${f >= 2 ? 'grande' : 'moderada'} (${num(f).slice(1)}; desde 1 ya cuenta).`} <span class="muted small">Dato del ${diaDe(m.hoy.dia)}.</span></p>
  ${g ? `<p>${fuerzaMjo(g) < 1 ? 'Para dentro de dos semanas la NOAA la ve débil' : `Para dentro de dos semanas la NOAA la ve ${LUGAR[faseMjo(g) - 1].en}`} <span class="muted small">(${diaDe(g.dia)}).</span></p>` : ''}</section>
  <h3>Qué significa ahora</h3><p class="oc-q">${efectoMjo(m.hoy, est)}</p>
  ${est === 0 ? `<h3>Qué nos toca según por dónde anda</h3><p class="ini-sub">En verano, para el centro y noreste argentino, Uruguay y el sur de Brasil. Solo cuenta cuando está fuerte.</p>${fasesHtml(m, est)}` : ''}
  ${m.antes.length > 4 ? `<h3>Cuánta fuerza trae</h3>${dibujo(grafFuerza(m))}` : ''}
  <h3>El gráfico de los especialistas, traducido</h3>
  <div class="oc-dos oc-rd">${rueda(m)}<ul class="oc-l"><li><b>El punto azul es hoy</b>La línea azul es por dónde vino; el punto violeta, dónde se espera en dos semanas.</li><li><b>Adentro del círculo</b>está débil: no le hagas caso.</li><li><b>Lejos del centro</b>está fuerte.</li><li><b>El lado</b>dice sobre qué parte del mundo está lloviendo de más. Avanza al revés de las agujas del reloj.</li></ul></div>
  <p class="ini-sub">Acá se siente mucho menos que El Niño.${nino ? ' Y con un Niño fuerte, el índice se corre hacia la parte de abajo del gráfico: hay que mirarlo con cuidado.' : ''}</p>
  <p class="ini-fte">Índice: puntos leídos de los <a href="https://www.cpc.ncep.noaa.gov/products/precip/CWlink/MJO/whindex.shtml" target="_blank" rel="noopener">gráficos de la NOAA</a>. Método: <a href="https://doi.org/10.1175/1520-0493(2004)132%3C1917:AARMMI%3E2.0.CO;2" target="_blank" rel="noopener">Wheeler y Hendon, 2004</a>. Efectos: <a href="https://doi.org/10.1007/s00382-015-2581-6" target="_blank" rel="noopener">Alvarez y otros, 2016</a>. El lugar en el mapa es aproximado. Los gráficos son nuestros.</p>`;
}
