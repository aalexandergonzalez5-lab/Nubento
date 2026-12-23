/** Qué muestran las estaciones en el mapa: el valor, sus colores, los filtros y el ranking. */
import { reciente, type ClaveResumen, type EstacionMeteo } from '../../shared/estaciones.ts';
import { esc } from '../ui/panel.ts';
import { baseNubes, deltaT, ith, rocioDe, sensacion, separacion, tres30 } from './calculos.ts';
import type { Medida } from './historial.ts';

/** [desde, color, número en blanco] */
export type Escala = [number, string, boolean][];
/** Color por temperatura (°C, desde) y si el número va en blanco. */
export const TEMPS: Escala = [
  [-99, '#5b21b6', true],
  [-10, '#1e40af', true],
  [0, '#2563eb', true],
  [5, '#0284c7', true],
  [10, '#67e8f9', false],
  [15, '#86efac', false],
  [20, '#d9f99d', false],
  [25, '#fde047', false],
  [30, '#fb923c', false],
  [35, '#dc2626', true],
  [40, '#86198f', true],
];
export const VIENTO: Escala = [[-1, '#cbd5e1', false], [20, '#93c5fd', false], [40, '#fde047', false], [60, '#fb923c', false], [80, '#dc2626', true], [100, '#86198f', true], [120, '#3b0764', true]];
export const LLUVIA: Escala = [[-1, '#e2e8f0', false], [0.1, '#bae6fd', false], [5, '#38bdf8', false], [10, '#2563eb', true], [30, '#1e3a8a', true], [50, '#a21caf', true], [100, '#dc2626', true], [150, '#7f1d1d', true]];
const HUMEDAD: Escala = [[0, '#b45309', true], [30, '#fcd34d', false], [50, '#d9f99d', false], [70, '#5eead4', false], [85, '#0284c7', true], [95, '#1e3a8a', true]];
const PRESION: Escala = [[0, '#6d28d9', true], [990, '#2563eb', true], [1000, '#7dd3fc', false], [1010, '#e2e8f0', false], [1018, '#fdba74', false], [1026, '#ea580c', true]];

// Cambios: azul baja, naranja sube, gris casi igual.
const CAMBIO: Escala = [[-99, '#1e3a8a', true], [-8, '#2563eb', true], [-4, '#7dd3fc', false], [-1.5, '#e2e8f0', false], [1.5, '#fdba74', false], [4, '#ea580c', true], [8, '#9a3412', true]];
const CAMBIO_P: Escala = [[-99, '#7f1d1d', true], [-5, '#dc2626', true], [-3, '#fb923c', false], [-1, '#e2e8f0', false], [1, '#93c5fd', false], [3, '#2563eb', true], [5, '#1e3a8a', true]];
const BASE: Escala = [[0, '#475569', true], [0.3, '#64748b', true], [0.6, '#94a3b8', false], [1, '#bae6fd', false], [1.5, '#7dd3fc', false], [2, '#fde68a', false], [3, '#f59e0b', false]];
const NIEBLA: Escala = [[0, '#475569', true], [1, '#94a3b8', false], [2.5, '#cbd5e1', false], [5, '#fef9c3', false], [10, '#fde047', false], [15, '#d97706', true]];
const DELTA: Escala = [[0, '#60a5fa', false], [2, '#4ade80', false], [8, '#fde047', false], [10, '#dc2626', true]];
const ITH: Escala = [[0, '#86efac', false], [72, '#fde047', false], [79, '#fb923c', false], [89, '#dc2626', true]];
const FUEGO: Escala = [[0, '#cbd5e1', false], [1, '#fde047', false], [2, '#fb923c', false], [3, '#dc2626', true]];

export type Grupo = 'temp' | 'viento' | 'lluvia' | 'aire' | 'cambios' | 'campo';
export const GRUPOS: Record<Grupo, string> = { temp: 'Temperatura', viento: 'Viento', lluvia: 'Lluvia', aire: 'Aire', cambios: 'Cambios', campo: 'Campo' };

export interface Vista {
  id: string;
  grupo: Grupo;
  /** En el botón, dentro de su grupo. */
  boton: string;
  /** Nombre completo. */
  nombre: string;
  un: string;
  escala: Escala;
  /** Qué quiere decir cada tramo de la escala, si son categorías. */
  pasos?: string[];
  /** Filtros que se ofrecen: '>=60', '<=0'. */
  cortes: readonly string[];
  de(e: EstacionMeteo): { v: number; t: number } | null;
  /** Dibuja hacia dónde va el viento. */
  punta?: boolean;
  /** 1: si se pisan queda el más alto; -1: el más bajo; 0: el que más se aparta de cero. */
  gana?: 1 | -1 | 0;
  dec?: boolean;
  /** Va con signo (un cambio o una diferencia). */
  signo?: boolean;
  /** Extrema o suma de un período: no se apaga aunque la última lectura tenga unas horas. */
  periodo?: boolean;
  /** Lo calcula Nubento con lo medido. */
  calc?: boolean;
  /** Se puede pintar entre estaciones: hasta dónde cuenta cada una (km). El viento no: cambia de golpe. */
  radio?: number;
  /** Cómo se lee, en una o dos frases. */
  guia: string;
  nota?: string;
  medida: Medida;
}

type Campo = 'temp' | 'hum' | 'viento' | 'rafaga';
const ahora = (k: Campo) => (e: EstacionMeteo) => (e[k] === null ? null : { v: e[k], t: Date.parse(e.t) });
const res = (k: ClaveResumen) => (e: EstacionMeteo) => (e.r?.[k] ? { v: e.r[k][0], t: e.r[k][1] } : null);
const cuenta = (f: (e: EstacionMeteo) => number | null) => (e: EstacionMeteo) => {
  const v = f(e);
  return v === null ? null : { v, t: Date.parse(e.t) };
};

const N_RAF = 'Las ráfagas las publican los aeropuertos, y solo cuando son bastante más fuertes que el viento. Si una estación no aparece, no informó ninguna.';
const N_EXT = 'Sale de las lecturas de cada hora: la real pudo ser un poco más extrema.';
const N_MM = 'Lluvia medida por la Red Hidrológica Nacional (INA) e INUMET. El SMN y los aeropuertos no la publican en sus datos abiertos.';
const G_RAF = 'Desde 60 km/h vuelan ramas y objetos sueltos; desde 90 puede haber daños en techos y árboles.';
const calor = ['>=30', '>=35', '>=40', '<=5', '<=0'];
const T = { grupo: 'temp', un: '°C', escala: TEMPS, medida: 'temp', radio: 170 } as const;
const V = { grupo: 'viento', un: 'km/h', escala: VIENTO, cortes: ['>=40', '>=60', '>=80', '>=100'], gana: 1, medida: 'viento' } as const;
const L = { grupo: 'lluvia', un: 'mm', escala: LLUVIA, gana: 1, dec: true, periodo: true, nota: N_MM, medida: 'lluvia', guia: '1 mm es un litro de agua por metro cuadrado. Más de 30 mm en una hora o 100 en un día suele anegar calles.' } as const;
const lluvia = (k: ClaveResumen, boton: string, cortes: string[]): Vista => ({ ...L, id: k, boton, nombre: `Lluvia en ${boton}`, cortes, de: res(k), radio: 60 });
const C = { grupo: 'cambios', gana: 0, signo: true } as const;

export const VISTAS: Vista[] = [
  { ...T, id: 'temp', boton: 'Ahora', nombre: 'Temperatura ahora', cortes: calor, de: ahora('temp'), punta: true, guia: 'Donde el color cambia de golpe en pocos kilómetros suele haber un frente o el aire frío de una tormenta.' },
  { ...T, id: 'st', boton: 'Sensación', nombre: 'Sensación térmica', cortes: ['>=35', '>=40', '<=5', '<=0'], de: cuenta(sensacion), calc: true, guia: 'Cómo lo siente el cuerpo: con calor pesa la humedad, con frío pesa el viento.', nota: 'La del SMN donde la publica; en las demás, el índice de calor o de frío por viento.' },
  { ...T, id: 'tmax', periodo: true, boton: 'Máxima de hoy', nombre: 'Máxima de hoy', cortes: calor, de: res('tmax'), gana: 1, nota: N_EXT, guia: 'Lo más alto que marcó cada una desde la medianoche.' },
  { ...T, id: 'tmin', periodo: true, boton: 'Mínima de hoy', nombre: 'Mínima de hoy', cortes: ['<=10', '<=5', '<=0', '<=-5', '>=25'], de: res('tmin'), gana: -1, nota: N_EXT, guia: 'Se mide a 1,5 m del suelo: con 3 °C o menos ya puede haber helada en el pasto.' },
  { ...V, id: 'viento', boton: 'Viento ahora', nombre: 'Viento ahora', cortes: ['>=20', '>=40', '>=60'], de: ahora('viento'), punta: true, guia: 'La punta señala hacia dónde va. Donde dos vientos se chocan el aire sube y pueden nacer tormentas.' },
  { ...V, id: 'rafaga', boton: 'Ráfaga ahora', nombre: 'Ráfaga ahora', de: ahora('rafaga'), punta: true, nota: N_RAF, guia: G_RAF },
  { ...V, id: 'rafHoy', periodo: true, boton: 'Ráfaga máx. hoy', nombre: 'Ráfaga máxima de hoy', de: res('rafHoy'), nota: N_RAF, guia: G_RAF },
  { ...V, id: 'raf24', periodo: true, boton: 'Ráfaga máx. 24 h', nombre: 'Ráfaga máxima en 24 h', de: res('raf24'), nota: N_RAF, guia: G_RAF },
  { ...V, id: 'raf7d', periodo: true, boton: 'Ráfaga máx. 7 días', nombre: 'Ráfaga máxima en 7 días', de: res('raf7d'), nota: N_RAF, guia: G_RAF },
  { ...lluvia('mmHoy', 'hoy', ['>=1', '>=10', '>=30', '>=50']), boton: 'Hoy', nombre: 'Lluvia de hoy', de: res('mmHoy') },
  { ...lluvia('mm3', '1 h', ['>=1', '>=10', '>=30', '>=50']), id: 'mm1', radio: undefined, de: (e) => (e.lluvia?.que === 'hora' ? { v: e.lluvia.mm, t: Date.parse(e.t) } : null) },
  { ...lluvia('mm3', '3 h', ['>=1', '>=10', '>=30', '>=50']), radio: undefined },
  lluvia('mm6', '6 h', ['>=1', '>=10', '>=30', '>=50']),
  lluvia('mm12', '12 h', ['>=1', '>=10', '>=30', '>=50']),
  lluvia('mm24', '24 h', ['>=1', '>=20', '>=50', '>=100']),
  lluvia('mm48', '48 h', ['>=1', '>=20', '>=50', '>=100']),
  lluvia('mm72', '72 h', ['>=1', '>=20', '>=50', '>=100']),
  lluvia('mm7d', '7 días', ['>=10', '>=50', '>=100', '>=150']),
  { id: 'hum', grupo: 'aire', boton: 'Humedad', nombre: 'Humedad', un: '%', escala: HUMEDAD, cortes: ['<=30', '>=80', '>=95'], de: ahora('hum'), medida: 'hum', radio: 170, guia: 'Cuánta agua tiene el aire de la que podría tener a esa temperatura. Por eso baja a la tarde y sube de noche.' },
  { ...T, id: 'rocio', grupo: 'aire', boton: 'Punto de rocío', nombre: 'Punto de rocío', cortes: ['>=16', '>=20', '>=24'], de: cuenta(rocioDe), calc: true, guia: 'La humedad de verdad, sin que influya la hora. Desde 20 °C está pesado y las tormentas tienen mucho combustible.', nota: 'Donde la estación no lo publica sale de su temperatura y humedad.' },
  { id: 'base', grupo: 'aire', boton: 'Base de nubes', nombre: 'Base de nubes estimada', un: 'km', escala: BASE, cortes: ['<=0.5', '<=1', '>=2'], de: cuenta(baseNubes), medida: 'hum', radio: 170, dec: true, calc: true, gana: -1, guia: 'A qué altura del suelo se formaría una nube de tormenta. Baja: aire húmedo. Muy alta: la lluvia se evapora al caer y puede dar ráfagas secas.', nota: 'Sirve con sol y aire mezclado; de noche o con nubes de capa no.' },
  { id: 'niebla', grupo: 'aire', boton: 'Niebla', nombre: 'Lo que falta para la niebla', un: '°C', escala: NIEBLA, cortes: ['<=1', '<=2.5'], de: cuenta(separacion), medida: 'hum', radio: 170, dec: true, calc: true, gana: -1, guia: 'Cuántos grados tendría que enfriarse el aire para llenarse de gotitas. Con 1 o menos, noche despejada y poco viento, puede haber niebla o rocío.' },
  { id: 'presion', grupo: 'aire', boton: 'Presión', nombre: 'Presión a nivel del mar', un: 'hPa', escala: PRESION, cortes: ['<=1000', '>=1020'], de: (e) => (e.presion !== null && e.presionEn === 'mar' ? { v: e.presion, t: Date.parse(e.t) } : null), medida: 'presion', radio: 260, guia: 'Baja: el aire sube, nubes y tormentas. Alta: el aire baja, tiempo estable. El viento sopla de la alta a la baja, desviado.' },
  { ...C, id: 'dt24', boton: 'Contra ayer', nombre: 'Temperatura contra ayer', un: '°C', escala: CAMBIO, cortes: ['>=4', '<=-4', '<=-8'], de: res('dt24'), medida: 'temp', radio: 170, guia: 'Cuántos grados más o menos que ayer a la misma hora. El borde entre naranja y azul muestra por dónde va el aire frío.' },
  { ...C, id: 'dt3', boton: 'En 3 h', nombre: 'Temperatura en 3 h', un: '°C', escala: CAMBIO, cortes: ['>=4', '<=-4', '<=-8'], de: res('dt3'), medida: 'temp', guia: 'Un bajón de 5 °C o más en pocas horas casi siempre es el aire frío que larga una tormenta o un frente que pasó.' },
  { ...C, id: 'dp3', boton: 'Presión en 3 h', nombre: 'Presión en 3 h', un: 'hPa', escala: CAMBIO_P, cortes: ['<=-2', '>=2'], de: res('dp3'), medida: 'presion', radio: 260, dec: true, guia: 'Cae rápido: se acerca una baja o un frente. Sube de golpe: ya pasó y entra aire más frío.', nota: 'De tarde baja y de noche sube 1 o 2 hPa sola, todos los días.' },
  { ...C, id: 'mod', boton: 'Contra el modelo', nombre: 'Medido contra el modelo europeo', un: '°C', escala: CAMBIO, cortes: ['>=3', '<=-3'], de: (e) => (e.mod === undefined ? null : { v: e.mod, t: Date.parse(e.t) }), medida: 'temp', radio: 130, calc: true, guia: 'Dónde le está errando el pronóstico ahora. Naranja: hace más calor que el previsto. Azul: menos, muchas veces por una tormenta que el modelo no vio.', nota: 'ECMWF, a la hora de cada medición. Sin las estaciones de montaña ni las que no publican su altura.' },
  { id: 'delta', grupo: 'campo', boton: 'Pulverizar', nombre: 'Para pulverizar (Delta T)', un: '°C', escala: DELTA, pasos: ['Muy húmedo', 'Ideal', 'Justo', 'No conviene'], cortes: ['<=8', '>=10'], de: cuenta(deltaT), medida: 'hum', radio: 170, dec: true, calc: true, guia: 'Dice si la gota llega o se evapora en el aire. Entre 2 y 8 es lo recomendado; arriba de 10 se pierde producto. Mirá también el viento.' },
  { id: 'ith', grupo: 'campo', boton: 'Estrés del ganado', nombre: 'Estrés por calor del ganado (ITH)', un: '', escala: ITH, pasos: ['Sin estrés', 'Leve', 'Moderado', 'Grave'], cortes: ['>=72', '>=79', '>=89'], de: cuenta(ith), medida: 'temp', radio: 170, calc: true, gana: 1, guia: 'Junta temperatura y humedad. Desde 72 las vacas lecheras empiezan a sufrir: sombra, agua y no moverlas al mediodía.' },
  { id: 'fuego', grupo: 'campo', boton: 'Fuego', nombre: 'Tiempo para incendios (regla de los 30)', un: 'de 3', escala: FUEGO, pasos: ['Ninguna', 'Una', 'Dos', 'Las tres'], cortes: ['>=1', '>=2', '>=3'], de: cuenta(tres30), medida: 'viento', calc: true, gana: 1, guia: 'Cuántas se cumplen: 30 °C o más, humedad de 30 % o menos y viento de 30 km/h o más. Con las tres, un fuego se descontrola rápido.', nota: 'No mira qué tan seco está el pasto ni si hay fuego. El índice oficial es el del Servicio Nacional de Manejo del Fuego.' },
];
export const vistaDe = (id: string): Vista => VISTAS.find((v) => v.id === id) ?? VISTAS[0];

/** Con qué se entra a cada grupo. */
export const PRIMERA: Partial<Record<Grupo, string>> = { viento: 'rafHoy', lluvia: 'mm24' };

/** El corte guardado, si esa vista lo ofrece. */
export const corteDe = (v: Vista, c: string) => (v.cortes.includes(c) ? c : '');
export const pasa = (x: number, c: string) => !c || (c[0] === '>' ? x >= Number(c.slice(2)) : x <= Number(c.slice(2)));
const menos = (s: string) => s.replace('-', '−');
export const dichoCorte = (c: string, un: string) => (c ? `${menos(c.slice(2)).replace('.', ',')}${un ? ` ${un}` : ''} o ${c[0] === '>' ? 'más' : 'menos'}` : 'Todas');

/** Número para el círculo del mapa. */
export const corto = (v: number, vista: Vista) => {
  const x = vista.dec && Math.abs(v) >= 0.05 && Math.abs(v) < 9.95 ? v.toFixed(1).replace('.', ',') : String(Math.round(v) || 0);
  return (vista.signo && v > 0 && !/^0(,0)?$/.test(x) ? '+' : '') + menos(x);
};

export interface Fila {
  e: EstacionMeteo;
  v: number;
  t: number;
}
/** Sumas de dos días o más y la ráfaga de la semana: unas horas de atraso no las cambian. */
const LARGAS = new Set(['mm48', 'mm72', 'mm7d', 'raf7d']);
/** Por defecto el mapa muestra solo lo medido hace poco: un dato viejo al lado de uno nuevo parece de ahora. */
export const recientes = (es: EstacionMeteo[], vista: Vista, now: number): EstacionMeteo[] => (LARGAS.has(vista.id) ? es : es.filter((e) => reciente(e, now)));

export function filtrar(es: EstacionMeteo[], vista: Vista, corte: string): Fila[] {
  return es.flatMap((e) => {
    const x = vista.de(e);
    return x && pasa(x.v, corte) ? [{ e, ...x }] : [];
  });
}

const cuando = (t: number, now: number) => {
  const o = { timeZone: 'America/Argentina/Buenos_Aires' } as const;
  const dia = (x: number) => new Date(x).toLocaleDateString('es-AR', { ...o, day: 'numeric', month: 'numeric' });
  const h = new Date(t).toLocaleTimeString('es-AR', { ...o, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return dia(t) === dia(now) ? h : `${dia(t)} ${h}`;
};
const TOPE = 10;

/** Mediana de una lista ordenada. */
const mitad = (xs: number[]) => (xs[(xs.length - 1) >> 1] + xs[xs.length >> 1]) / 2;
export const banda = (v: number, esc: Escala = TEMPS) => {
  let i = esc.length - 1;
  while (i > 0 && v < esc[i][0]) i--;
  return i;
};

/** Lo que muestra el mapa, en una frase. */
export function resumenVista(vista: Vista, xs: Fila[]): string {
  if (xs.length < 2) return '';
  const o = [...xs].sort((a, b) => a.v - b.v), lo = o[0], hi = o.at(-1)!, d = (f: Fila) => `<b>${corto(f.v, vista)}${vista.un ? ` ${vista.un}` : ''}</b> en ${esc(f.e.nombre)}`;
  if (vista.pasos) {
    const n = vista.pasos.map((_, i) => o.filter((f) => banda(f.v, vista.escala) === i).length), k = n.indexOf(Math.max(...n));
    return `En la mayoría: <b>${vista.pasos[k].toLowerCase()}</b> (${n[k]} de ${o.length}).`;
  }
  if (vista.grupo === 'lluvia') {
    const n = o.filter((f) => f.v >= 0.2).length;
    return n ? `Lo más: ${d(hi)}. Midieron lluvia ${n} de ${o.length}.` : 'Ninguna midió lluvia.';
  }
  if (vista.grupo === 'viento') return `Lo más fuerte: ${d(hi)}.`;
  return `De ${d(lo)} a ${d(hi)}. La mitad mide ${corto(mitad(o.map((f) => f.v)), vista)}${vista.un === '%' ? ' %' : ''} o más.`;
}

/** Referencias y a la vez gráfico: cada columna es un color de la escala, y su altura, cuántas estaciones caen ahí. */
export function escalaHtml(vista: Vista, xs: Fila[]): string {
  const n = vista.escala.map(() => 0);
  for (const f of xs) n[banda(f.v, vista.escala)]++;
  const max = Math.max(1, ...n), num = (x: number) => menos(String(x).replace('.', ','));
  const rot = (i: number) => vista.pasos?.[i] ?? (i ? `${vista.signo && vista.escala[i][0] > 0 ? '+' : ''}${num(vista.escala[i][0])}` : 'menos');
  return `<div class="ev-h${vista.pasos ? ' pal' : ''}" role="img" aria-label="Cuántas estaciones hay en cada tramo: ${n.map((k, i) => `${vista.pasos ? '' : 'desde '}${rot(i)}, ${k}`).join('; ')}">${vista.escala.map(([, c], i) => `<div><em>${n[i] || ''}</em><i style="height:${n[i] ? Math.max(3, Math.round((n[i] / max) * 38)) : 0}px;background:${c}"></i><s style="background:${c}"></s><span>${rot(i)}</span></div>`).join('')}</div>`;
}

/** Barrita de colores para las referencias del mapa. */
export const barraHtml = (vista: Vista): string => {
  const e = vista.escala, a = vista.pasos?.[0] ?? menos(String(e[1][0])), z = vista.pasos?.at(-1) ?? menos(String(e.at(-1)![0]));
  return `<span class="lg-esc"><u>${a.replace('.', ',')}</u>${e.map(([, c]) => `<b style="background:${c}"></b>`).join('')}<u>${z.replace('.', ',')}</u></span>`;
};

/** Panel para elegir. `filas`: las que se ven en esta parte del mapa, ya filtradas. */
export function verHtml(vista: Vista, corte: string, filas: Fila[], now: number, color = true, viejas = { n: 0, on: false }): string {
  const b = (at: string, on: boolean, tx: string) => `<button type="button" ${at} aria-pressed="${on}">${tx}</button>`;
  const menor = vista.gana === -1 || corte[0] === '<';
  const xs = [...filas].sort((a, z) => (vista.gana === 0 && !corte ? Math.abs(z.v) - Math.abs(a.v) : menor ? a.v - z.v : z.v - a.v));
  const n = xs.length, resumen = resumenVista(vista, xs);
  return `<h2>${vista.nombre}${vista.calc ? ' <small>calculado</small>' : ''}</h2>
  <div class="ev-g" role="group" aria-label="Tipo de dato">${(Object.keys(GRUPOS) as Grupo[]).map((g) => b(`data-ev-g="${g}"`, g === vista.grupo, GRUPOS[g])).join('')}</div>
  <div class="ev-c" role="group" aria-label="Dato">${VISTAS.filter((v) => v.grupo === vista.grupo).map((v) => b(`data-ev="${v.id}"`, v.id === vista.id, v.boton)).join('')}</div>
  <p class="ev-q">${vista.guia}</p>
  ${n ? escalaHtml(vista, xs) : `<p class="ev-s ev-no">${corte ? 'Ninguna llega a ese valor en esta parte del mapa.' : 'Ninguna estación de esta parte del mapa midió esto hace poco. Alejá el mapa o probá más tarde.'}</p>`}
  ${resumen ? `<p class="ev-s">${resumen}</p>` : ''}
  <h3>Mostrar solo</h3>
  <div class="ev-c" role="group" aria-label="Filtro">${['', ...vista.cortes].map((c) => b(`data-ev-k="${c}"`, c === corte, dichoCorte(c, vista.un))).join('')}</div>
  ${vista.radio ? `<div class="ev-c ev-m">${b('data-ev-m', color, 'Pintar el mapa')}<span class="muted small">El color entre estaciones es estimado.</span></div>` : ''}
  ${viejas.n ? `<div class="ev-c ev-m">${b('data-ev-v', viejas.on, viejas.on ? 'Ocultar datos viejos' : 'Mostrar datos viejos')}<span class="muted small">${viejas.n} ${viejas.n === 1 ? 'estación lleva' : 'estaciones llevan'} más de 2 horas sin informar${viejas.on ? ': van apagadas, con su hora en la lista' : ''}.</span></div>` : ''}
  ${n ? `<h3>${n} ${n === 1 ? 'estación' : 'estaciones'} en esta parte del mapa</h3>` : ''}
  <ol class="ev-r">${xs.slice(0, TOPE).map((f) => `<li><button type="button" data-ev-e="${esc(f.e.id)}"><b><i style="background:${vista.escala[banda(f.v, vista.escala)][1]}"></i>${corto(f.v, vista)}<small> ${vista.un}</small></b><span>${esc(f.e.nombre)}</span><time>${cuando(f.t, now)}</time></button></li>`).join('')}</ol>
  ${n > TOPE ? `<p class="muted small">Van las ${TOPE} ${vista.gana === 0 && !corte ? 'que más cambiaron' : menor ? 'más bajas' : 'más altas'}. Acercá el mapa para ver las de tu zona.</p>` : ''}
  ${vista.nota ? `<p class="muted small">${vista.nota}</p>` : ''}`;
}
