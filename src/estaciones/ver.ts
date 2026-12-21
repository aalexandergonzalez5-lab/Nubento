/** Qué muestran las estaciones en el mapa: el valor, sus colores, los filtros y el ranking. */
import { esOficial, type ClaveResumen, type EstacionMeteo } from '../../shared/estaciones.ts';
import { esc } from '../ui/panel.ts';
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
const VIENTO: Escala = [[-1, '#cbd5e1', false], [20, '#93c5fd', false], [40, '#fde047', false], [60, '#fb923c', false], [80, '#dc2626', true], [100, '#86198f', true], [120, '#3b0764', true]];
const LLUVIA: Escala = [[-1, '#e2e8f0', false], [0.1, '#bae6fd', false], [5, '#38bdf8', false], [10, '#2563eb', true], [30, '#1e3a8a', true], [50, '#a21caf', true], [100, '#dc2626', true], [150, '#7f1d1d', true]];
const HUMEDAD: Escala = [[0, '#b45309', true], [30, '#fcd34d', false], [50, '#d9f99d', false], [70, '#5eead4', false], [85, '#0284c7', true], [95, '#1e3a8a', true]];
const PRESION: Escala = [[0, '#6d28d9', true], [990, '#2563eb', true], [1000, '#7dd3fc', false], [1010, '#e2e8f0', false], [1018, '#fdba74', false], [1026, '#ea580c', true]];

export type Grupo = 'temp' | 'viento' | 'lluvia' | 'aire';
export const GRUPOS: Record<Grupo, string> = { temp: 'Temperatura', viento: 'Viento', lluvia: 'Lluvia', aire: 'Aire' };

export interface Vista {
  id: string;
  grupo: Grupo;
  /** En el botón, dentro de su grupo. */
  boton: string;
  /** Nombre completo. */
  nombre: string;
  un: string;
  escala: Escala;
  /** Filtros que se ofrecen: '>=60', '<=0'. */
  cortes: readonly string[];
  de(e: EstacionMeteo): { v: number; t: number } | null;
  /** Dibuja hacia dónde va el viento. */
  punta?: boolean;
  /** 1: si se pisan queda el más alto; -1: el más bajo. */
  gana?: 1 | -1;
  dec?: boolean;
  /** Extrema o suma de un período: no se apaga aunque la última lectura tenga unas horas. */
  periodo?: boolean;
  nota?: string;
  medida: Medida;
}

type Campo = 'temp' | 'st' | 'rocio' | 'hum' | 'viento' | 'rafaga';
const ahora = (k: Campo) => (e: EstacionMeteo) => (e[k] === null ? null : { v: e[k], t: Date.parse(e.t) });
const res = (k: ClaveResumen) => (e: EstacionMeteo) => (e.r?.[k] ? { v: e.r[k][0], t: e.r[k][1] } : null);

const N_RAF = 'Las ráfagas las publican los aeropuertos, y solo cuando son bastante más fuertes que el viento. Si una estación no aparece, no informó ninguna.';
const N_EXT = 'Sale de las lecturas de cada hora: la real pudo ser un poco más extrema.';
const N_MM = 'Lluvia medida por la Red Hidrológica Nacional (INA) e INUMET. El SMN y los aeropuertos no la publican en sus datos abiertos.';
const calor = ['>=30', '>=35', '>=40', '<=5', '<=0'];
const T = { grupo: 'temp', un: '°C', escala: TEMPS, medida: 'temp' } as const;
const V = { grupo: 'viento', un: 'km/h', escala: VIENTO, cortes: ['>=40', '>=60', '>=80', '>=100'], gana: 1, medida: 'viento' } as const;
const L = { grupo: 'lluvia', un: 'mm', escala: LLUVIA, gana: 1, dec: true, periodo: true, nota: N_MM, medida: 'lluvia' } as const;
const lluvia = (k: ClaveResumen, boton: string, cortes: string[]): Vista => ({ ...L, id: k, boton, nombre: `Lluvia en ${boton}`, cortes, de: res(k) });

export const VISTAS: Vista[] = [
  { ...T, id: 'temp', boton: 'Ahora', nombre: 'Temperatura ahora', cortes: calor, de: ahora('temp'), punta: true },
  { ...T, id: 'tmax', periodo: true, boton: 'Máxima de hoy', nombre: 'Máxima de hoy', cortes: calor, de: res('tmax'), gana: 1, nota: N_EXT },
  { ...T, id: 'tmin', periodo: true, boton: 'Mínima de hoy', nombre: 'Mínima de hoy', cortes: ['<=10', '<=5', '<=0', '<=-5', '>=25'], de: res('tmin'), gana: -1, nota: N_EXT },
  { ...T, id: 'st', boton: 'Sensación', nombre: 'Sensación térmica', cortes: ['>=35', '>=40', '<=5', '<=0'], de: ahora('st'), nota: 'Solo la publica el SMN.' },
  { ...V, id: 'viento', boton: 'Viento ahora', nombre: 'Viento ahora', cortes: ['>=20', '>=40', '>=60'], de: ahora('viento'), punta: true },
  { ...V, id: 'rafaga', boton: 'Ráfaga ahora', nombre: 'Ráfaga ahora', de: ahora('rafaga'), punta: true, nota: N_RAF },
  { ...V, id: 'rafHoy', periodo: true, boton: 'Ráfaga máx. hoy', nombre: 'Ráfaga máxima de hoy', de: res('rafHoy'), nota: N_RAF },
  { ...V, id: 'raf24', periodo: true, boton: 'Ráfaga máx. 24 h', nombre: 'Ráfaga máxima en 24 h', de: res('raf24'), nota: N_RAF },
  { ...V, id: 'raf7d', periodo: true, boton: 'Ráfaga máx. 7 días', nombre: 'Ráfaga máxima en 7 días', de: res('raf7d'), nota: N_RAF },
  { ...lluvia('mmHoy', 'hoy', ['>=1', '>=10', '>=30', '>=50']), boton: 'Hoy', nombre: 'Lluvia de hoy', nota: `${N_MM} Las particulares también la dan.`, de: (e) => res('mmHoy')(e) ?? (e.lluvia?.que === 'dia' ? { v: e.lluvia.mm, t: Date.parse(e.t) } : null) },
  { ...lluvia('mm3', '1 h', ['>=1', '>=10', '>=30', '>=50']), id: 'mm1', de: (e) => (e.lluvia?.que === 'hora' ? { v: e.lluvia.mm, t: Date.parse(e.t) } : null) },
  lluvia('mm3', '3 h', ['>=1', '>=10', '>=30', '>=50']),
  lluvia('mm6', '6 h', ['>=1', '>=10', '>=30', '>=50']),
  lluvia('mm12', '12 h', ['>=1', '>=10', '>=30', '>=50']),
  lluvia('mm24', '24 h', ['>=1', '>=20', '>=50', '>=100']),
  lluvia('mm48', '48 h', ['>=1', '>=20', '>=50', '>=100']),
  lluvia('mm72', '72 h', ['>=1', '>=20', '>=50', '>=100']),
  lluvia('mm7d', '7 días', ['>=10', '>=50', '>=100', '>=150']),
  { id: 'hum', grupo: 'aire', boton: 'Humedad', nombre: 'Humedad', un: '%', escala: HUMEDAD, cortes: ['<=30', '>=80', '>=95'], de: ahora('hum'), medida: 'hum' },
  { ...T, id: 'rocio', grupo: 'aire', boton: 'Punto de rocío', nombre: 'Punto de rocío', cortes: ['>=16', '>=20', '>=24'], de: ahora('rocio'), nota: 'Cuanto más alto, más humedad tiene el aire: más combustible para las tormentas.' },
  { id: 'presion', grupo: 'aire', boton: 'Presión', nombre: 'Presión a nivel del mar', un: 'hPa', escala: PRESION, cortes: ['<=1000', '>=1020'], de: (e) => (e.presion !== null && e.presionEn === 'mar' ? { v: e.presion, t: Date.parse(e.t) } : null), medida: 'presion' },
];
export const vistaDe = (id: string): Vista => VISTAS.find((v) => v.id === id) ?? VISTAS[0];

/** El corte guardado, si esa vista lo ofrece. */
export const corteDe = (v: Vista, c: string) => (v.cortes.includes(c) ? c : '');
export const pasa = (x: number, c: string) => !c || (c[0] === '>' ? x >= Number(c.slice(2)) : x <= Number(c.slice(2)));
const menos = (s: string) => s.replace('-', '−');
export const dichoCorte = (c: string, un: string) => (c ? `${menos(c.slice(2))} ${un} o ${c[0] === '>' ? 'más' : 'menos'}` : 'Todas');

/** Número para el círculo del mapa. */
export const corto = (v: number, vista: Vista) => menos(vista.dec && v > 0 && v < 9.95 ? v.toFixed(1).replace('.', ',') : String(Math.round(v)));

export interface Fila {
  e: EstacionMeteo;
  v: number;
  t: number;
}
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

/** Panel para elegir. `filas`: las que se ven en esta parte del mapa, ya filtradas. */
export function verHtml(vista: Vista, corte: string, filas: Fila[], now: number): string {
  const b = (at: string, on: boolean, tx: string) => `<button type="button" ${at} aria-pressed="${on}">${tx}</button>`;
  const menor = vista.gana === -1 || corte[0] === '<';
  const xs = [...filas].sort((a, z) => (menor ? a.v - z.v : z.v - a.v));
  const n = xs.length;
  return `<h2>Qué muestran las estaciones</h2>
  <div class="ev-g" role="group" aria-label="Tipo de dato">${(Object.keys(GRUPOS) as Grupo[]).map((g) => b(`data-ev-g="${g}"`, g === vista.grupo, GRUPOS[g])).join('')}</div>
  <div class="ev-c" role="group" aria-label="Dato">${VISTAS.filter((v) => v.grupo === vista.grupo).map((v) => b(`data-ev="${v.id}"`, v.id === vista.id, v.boton)).join('')}</div>
  <h3>Mostrar solo</h3>
  <div class="ev-c" role="group" aria-label="Filtro">${['', ...vista.cortes].map((c) => b(`data-ev-k="${c}"`, c === corte, dichoCorte(c, vista.un))).join('')}</div>
  <h3>${n ? `${n} ${n === 1 ? 'estación' : 'estaciones'} en esta parte del mapa` : corte ? 'Ninguna llega a ese valor en esta parte del mapa' : 'Ninguna estación de esta parte del mapa tiene este dato'}</h3>
  <ol class="ev-r">${xs.slice(0, TOPE).map((f) => `<li><button type="button" data-ev-e="${esc(f.e.id)}"><b>${corto(f.v, vista)}<small> ${vista.un}</small></b><span>${esc(f.e.nombre)}${esOficial(f.e) ? '' : ' <i>particular</i>'}</span><time>${cuando(f.t, now)}</time></button></li>`).join('')}</ol>
  ${n > TOPE ? `<p class="muted small">Van las ${TOPE} ${menor ? 'más bajas' : 'más altas'}. Acercá el mapa para ver las de tu zona.</p>` : ''}
  ${vista.nota ? `<p class="muted small">${vista.nota}</p>` : ''}`;
}
