/**
 * Paletas de colores de la lluvia estimada y del satélite (las del satélite están en paletas-sat.ts). Formato de archivo: el ".pal" de GR2Analyst, con estas líneas:
 *   Product: RR | ACC | IR | WV  qué variable (RR = lluvia en mm/h; ACC/OHA/STP = lluvia acumulada en mm; IR = temperatura
 *                                del tope y WV = vapor de agua, en °C)
 *   Units: MM/H | MM | IN | C
 *   Scale: 0.03937               valor_paleta = valor_dato × Scale (si falta, sale de Units: pulgadas)
 *   Color:  v r g b [r2 g2 b2]   degradé desde v hasta el siguiente valor (al color 2, o al del siguiente)
 *   Color4: v r g b a [r2 g2 b2 a2]   igual, con transparencia (0–255)
 *   SolidColor / SolidColor4     color fijo hasta el siguiente valor
 * Se ignoran Step, Decimals y comentarios (; o #).
 * Por debajo del primer valor no se pinta; por encima del último se usa el último color.
 */
import { PTYPE_STOPS, type TipoPintado } from '../../shared/tipo-precip.ts';
/** rr: lluvia por hora (mm/h) · acc: lluvia acumulada (mm) · ir: temperatura del tope (°C) · wv: vapor de agua (°C). */
export type Family = 'rr' | 'acc' | 'ir' | 'wv';
export const FAMILIAS: readonly Family[] = ['rr', 'acc', 'ir', 'wv'];
export const esSat = (f: Family) => f === 'ir' || f === 'wv';
export type RGBA = [number, number, number, number];

export interface Stop {
  v: number;
  c: RGBA;
  /** Color al final del tramo (si falta, el del siguiente valor). */
  c2?: RGBA;
  solid?: boolean;
}

export interface Palette {
  id: string;
  name: string;
  family: Family;
  /** De dónde salió (autor, programa o "Nubento"). */
  source: string;
  /** Multiplicador de dato → valor de la paleta (mm → pulgadas = 0,03937). */
  scale: number;
  /** Unidad en que están escritos los valores de la paleta, para mostrarla. */
  units: string;
  stops: Stop[];
  /** Texto original (.pal), para paletas propias e importadas. */
  text?: string;
  /** Paleta propia del usuario (se puede editar y borrar). */
  custom?: boolean;
}

export class PalError extends Error {}

const FAMILY_BY_PRODUCT: Record<string, Family> = {
  RR: 'rr', PRECIP: 'rr', DPR: 'rr',
  // Acumulados: OHA (1 h), THP/STP/DSP (de la tormenta), DAA/DTA.
  ACC: 'acc', OHA: 'acc', THP: 'acc', STP: 'acc', DSP: 'acc', DAA: 'acc', DTA: 'acc',
  IR: 'ir', C13: 'ir', C14: 'ir', WV: 'wv', C09: 'wv', C08: 'wv', C10: 'wv',
};
// IN: en pulgadas (las paletas de EE. UU.): mm → in.
const SCALE_BY_UNITS: Record<string, number> = { IN: 1 / 25.4, INCHES: 1 / 25.4, 'IN/H': 1 / 25.4, 'IN/HR': 1 / 25.4 };
const UNIT_BY_FAMILY: Record<Family, string> = { rr: 'mm/h', acc: 'mm', ir: '°C', wv: '°C' };

const nums = (s: string) => s.trim().split(/[\s,]+/).filter(Boolean).map(Number);
const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

/** Lee un .pal. `fallback` decide la familia si el archivo no trae "Product". */
export function parsePal(text: string, meta: { id: string; name?: string; source?: string; family?: Family }): Palette {
  let family: Family | undefined;
  let units = '';
  let scale: number | null = null;
  let name = meta.name;
  const stops: Stop[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[;#].*$/, '').trim();
    const m = /^([A-Za-z0-9]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'product') {
      const f = FAMILY_BY_PRODUCT[val.toUpperCase()];
      if (!f) throw new PalError(`Producto "${val}" no soportado: Nubento usa paletas de lluvia (RR), lluvia acumulada (ACC u OHA), temperatura de las nubes (IR) y vapor de agua (WV).`);
      family = f;
    } else if (key === 'units') units = val.toUpperCase();
    else if (key === 'scale') scale = Number(val);
    else if (key === 'name' || key === 'title') name ??= val;
    else if (key === 'color' || key === 'color4' || key === 'solidcolor' || key === 'solidcolor4') {
      const n = nums(val);
      const alpha = key.endsWith('4');
      const k = alpha ? 4 : 3;
      if (n.length < 1 + k || n.some((x) => !Number.isFinite(x))) throw new PalError(`Línea mal formada: "${raw.trim()}"`);
      const c = (o: number): RGBA => [clamp255(n[o]), clamp255(n[o + 1]), clamp255(n[o + 2]), alpha ? clamp255(n[o + 3]) : 255];
      const stop: Stop = { v: n[0], c: c(1) };
      if (n.length >= 1 + 2 * k) stop.c2 = c(1 + k);
      if (key.startsWith('solid')) stop.solid = true;
      stops.push(stop);
    }
  }
  family ??= meta.family;
  if (!family) throw new PalError('Falta "Product:" (RR o ACC) y no se eligió para qué es la paleta.');
  if (esSat(family) && /^(K|KELVIN|F)$/.test(units)) throw new PalError('Las paletas del satélite tienen que estar en °C (Units: C).');
  if (stops.length < 2) throw new PalError('La paleta necesita al menos dos colores.');
  stops.sort((a, b) => a.v - b.v);
  if (scale === null || !Number.isFinite(scale) || scale <= 0) scale = SCALE_BY_UNITS[units] ?? 1;
  return {
    id: meta.id,
    name: name || meta.id,
    family,
    source: meta.source ?? '',
    scale,
    units: units && !esSat(family) ? units.toLowerCase() : UNIT_BY_FAMILY[family],
    stops,
    text,
  };
}

/** Color de la paleta para un valor YA escalado a sus unidades. null = no se pinta. */
export function colorAt(stops: Stop[], pv: number): RGBA | null {
  if (!stops.length || !(pv >= stops[0].v)) return null;
  // búsqueda binaria del último tramo que empieza en o antes de pv
  let lo = 0;
  let hi = stops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (stops[mid].v <= pv) lo = mid;
    else hi = mid - 1;
  }
  const s = stops[lo];
  const next = stops[lo + 1];
  if (!next || s.solid) return s.c;
  const end = s.c2 ?? next.c;
  const f = next.v === s.v ? 0 : (pv - s.v) / (next.v - s.v);
  return [0, 1, 2, 3].map((i) => Math.round(s.c[i] + (end[i] - s.c[i]) * f)) as RGBA;
}

/** Casi negro: ningún canal llega a este valor (0–255). Un rojo puro o un azul fuerte no cuentan. */
export const NEAR_BLACK = 60;
/** Canal más brillante que queda tras aclarar un casi negro sobre el mapa oscuro. */
export const DARK_MAP_MIN = 95;

/**
 * Mapa oscuro: los colores casi negros de una paleta (lo más fuerte en varias) se confunden con el fondo y el núcleo parece un agujero sin datos. Se los aclara hasta un gris
 * visible, sin tocar el resto. Cambia la tabla en el lugar.
 */
export function liftDarkColors(lut: Uint8ClampedArray): Uint8ClampedArray {
  for (let i = 0; i < lut.length; i += 4) {
    if (lut[i + 3] === 0) continue;
    const top = Math.max(lut[i], lut[i + 1], lut[i + 2]);
    if (top >= NEAR_BLACK) continue;
    const add = DARK_MAP_MIN - top;
    lut[i] += add;
    lut[i + 1] += add;
    lut[i + 2] += add;
    lut[i + 3] = Math.max(lut[i + 3], 200);
  }
  return lut;
}

export function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgbHex = (c: RGBA | [number, number, number]) => '#' + [c[0], c[1], c[2]].map((x) => x.toString(16).padStart(2, '0')).join('');

const PRODUCT_CODE: Record<Family, string> = { rr: 'RR', acc: 'ACC', ir: 'IR', wv: 'WV' };

/** Escribe una paleta como .pal (para exportar y compartir). */
export function toPal(p: Palette): string {
  const unit = p.scale === 1 ? { rr: 'MM/H', acc: 'MM', ir: 'C', wv: 'C' }[p.family] : p.units.toUpperCase();
  const lines = [`; ${p.name}${p.source ? ` — ${p.source}` : ''}`, '; Exportada desde Nubento', `Product: ${PRODUCT_CODE[p.family]}`, `Units: ${unit}`];
  if (p.scale !== 1) lines.push(`Scale: ${p.scale}`);
  lines.push('');
  for (const s of p.stops) {
    const alpha = s.c[3] !== 255 || (s.c2 && s.c2[3] !== 255);
    const kw = (s.solid ? 'SolidColor' : 'Color') + (alpha ? '4' : '');
    const col = (c: RGBA) => (alpha ? c : c.slice(0, 3)).join(' ');
    lines.push(`${kw}: ${+s.v.toFixed(3)} ${col(s.c)}${s.c2 && !s.solid ? ' ' + col(s.c2) : ''}`);
  }
  return lines.join('\n') + '\n';
}

// ---------------- paletas generadas por Nubento (aptas para daltonismo) ----------------

/** Viridis (aproximación polinómica de la paleta de matplotlib): legible con daltonismo y en gris. */
export function viridis(t: number): [number, number, number] {
  const c = [
    [0.2777273272234177, 0.005407344544966578, 0.3340998053353061],
    [0.1050930431085774, 1.404613529898575, 1.384590162594685],
    [-0.3308618287255563, 0.214847559468213, 0.09509516302823659],
    [-4.634230498983486, -5.799100973351585, -19.33244095627987],
    [6.228269936347081, 14.17993336680509, 56.69055260068105],
    [4.776384997670288, -13.74514537774601, -65.35303263337234],
    [-5.435455855934631, 4.645852612178535, 26.3124352495832],
  ];
  return [0, 1, 2].map((k) => clamp255(255 * c.reduceRight((acc, row) => acc * t + row[k], 0))) as [number, number, number];
}

function generated(id: string, name: string, family: Family, stops: Stop[], source = 'Nubento · apta para daltonismo'): Palette {
  const p: Palette = { id, name, family, source, scale: 1, units: UNIT_BY_FAMILY[family], stops };
  p.text = toPal(p);
  return p;
}

const at = (vs: number[], hexes: string[]): Stop[] => hexes.map((h, i) => ({ v: vs[i], c: [...hexRgb(h), 255] as RGBA }));
const RR_STEPS = [0.1, 0.3, 1, 2.5, 5, 10, 25, 50, 100];
const ACC_STEPS = [0.5, 1, 2.5, 5, 10, 25, 50, 100, 200];

const VIRIDIS_9 = Array.from({ length: 9 }, (_, i) => rgbHex(viridis(i / 8)));

// ColorBrewer YlGnBu (9): de claro a oscuro, segura para los tres tipos de daltonismo.
const YLGNBU_9 = ['#ffffd9', '#edf8b1', '#c7e9b4', '#7fcdbb', '#41b6c4', '#1d91c0', '#225ea8', '#253494', '#081d58'];

/** Paletas para daltonismo: el orden de los colores se entiende por claridad, sin depender de rojo/verde. */
export const ACCESSIBLE: Palette[] = [
  // Los valores van de a saltos: los colores se reparten parejo en escala logarítmica.
  generated('nb-viridis-rr', 'Daltonismo · Viridis', 'rr', at(RR_STEPS, VIRIDIS_9)),
  generated('nb-ylgnbu-rr', 'Daltonismo · Alto contraste', 'rr', at(RR_STEPS, YLGNBU_9)),
  generated('nb-viridis-acc', 'Daltonismo · Viridis', 'acc', at(ACC_STEPS, VIRIDIS_9)),
  generated('nb-ylgnbu-acc', 'Daltonismo · Alto contraste', 'acc', at(ACC_STEPS, YLGNBU_9)),
];

/** Paletas propias de Nubento. */
export const NUBENTO_PALETTES: Palette[] = [
  // Celestes y azules para lo débil, verdes y amarillos para lo moderado, naranja y rojo para lo fuerte,
  // magenta y violeta para lo torrencial: el orden de casi todas las escalas de lluvia.
  generated(
    'nb-lluvia',
    'Nubento · Lluvia',
    'rr',
    at(
      [0.1, 0.5, 1, 2.5, 5, 10, 20, 35, 50, 75, 100, 150],
      ['#c6e9f5', '#7cc5ec', '#3f8fd8', '#1f9e3f', '#4cc24a', '#f4e04d', '#f59e0b', '#ea4b25', '#c01d1d', '#c026d3', '#7e22ce', '#f5f5f5'],
    ),
    'Nubento',
  ),
  // Acumulado: el orden de los mapas de precipitación acumulada (verdes poco, amarillos y naranjas bastante, rojos
  // mucho, violetas y blanco extremo), con cortes en milímetros redondos.
  generated(
    'nb-acumulado',
    'Nubento · Acumulado',
    'acc',
    at(
      [0.5, 1, 2.5, 5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200],
      ['#bfe7c5', '#7bcf86', '#2fa84f', '#13753a', '#f4e04d', '#f5b400', '#f57c00', '#e0461b', '#b71c1c', '#8b0a3a', '#c026d3', '#7e22ce', '#3b0764', '#f5f5f5'],
    ),
    'Nubento',
  ),
];

/** Otras escalas de lluvia, para elegir. */
const RR_L = [0.1, 0.5, 1, 2.5, 5, 10, 20, 35, 50, 100], ACC_L = [0.5, 1, 2.5, 5, 10, 20, 35, 50, 100, 200];
const MAS: [string, string, string[]][] = [
  ['arcoiris', 'Arcoíris', ['#4662d7', '#36aaf9', '#1ae4b6', '#72fe5e', '#c7ef34', '#faba39', '#f66b19', '#ca2a04', '#9b1003', '#f0abfc']],
  ['azules', 'Azules', ['#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1d4ed8', '#4338ca', '#6d28d9', '#c026d3']],
  ['neon', 'Neón', ['#3a4dff', '#00a2ff', '#00f0ff', '#00ff9d', '#39ff14', '#f7ff00', '#ff9d00', '#ff1f4b', '#ff2bd6', '#ffffff']],
  ['fuego', 'Fuego', ['#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f9c81f', '#f9e35a', '#fcf6a4', '#ffffff']],
];
export const MAS_LLUVIA: Palette[] = MAS.flatMap(([id, n, c]) => [generated(`nb-${id}-rr`, n, 'rr', at(RR_L, c), 'Nubento'), generated(`nb-${id}-acc`, n, 'acc', at(ACC_L, c), 'Nubento')]);

/** Familia de lo que se ve: lluvia del momento o acumulada, temperatura (sola o con la foto) o vapor. */
export const familyOf = (vista: string): Family => (vista === 'lluvia' ? 'rr' : vista === 'acumulado' ? 'acc' : vista === 'vapor' ? 'wv' : 'ir');

/** Escala de cada familia: extremos (en el satélite, de cálido a frío) y marcas. */
export const ESCALA: Record<Family, { range: [number, number]; ticks: number[]; unit: string; nombre: string }> = {
  rr: { range: [0.1, 150], ticks: [0.5, 2, 10, 50], unit: 'mm/h', nombre: 'lluvia' },
  acc: { range: [0.5, 200], ticks: [1, 5, 20, 100], unit: 'mm', nombre: 'lluvia acumulada' },
  ir: { range: [14, -92], ticks: [0, -30, -50, -70, -90], unit: '°C', nombre: 'temperatura de las nubes' },
  wv: { range: [-8, -84], ticks: [-20, -40, -60, -80], unit: '°C', nombre: 'vapor de agua' },
};
/** Valor en la posición `t` (0–1) de la escala: la lluvia, logarítmica; el satélite, pareja. */
export const enEscala = (f: Family, [lo, hi]: readonly [number, number], t: number) => (esSat(f) ? lo + (hi - lo) * t : lo * Math.pow(hi / lo, t));
/** Posición (0–1) de un valor en la escala. */
export const posEscala = (f: Family, [lo, hi]: readonly [number, number], v: number) => (esSat(f) ? (v - lo) / (hi - lo) : Math.log(v / lo) / Math.log(hi / lo));
/** Color de la paleta para un dato. En el satélite, lo más frío que el primer valor toma su color. */
export const colorDe = (p: Palette, v: number) => colorAt(p.stops, esSat(p.family) ? Math.max(p.stops[0].v, v * p.scale) : v * p.scale);

/** Lo que no es lluvia (nieve, graupel…) se pinta siempre con su paleta, sea cual sea la elegida para la lluvia. */
export const PALETA_TIPO = Object.fromEntries(Object.entries(PTYPE_STOPS).map(([k, s]) => [k, generated(`nb-${k}`, k, 'rr', at(s.map((x) => x[0]), s.map((x) => x[1]))).stops])) as Record<TipoPintado, Palette['stops']>;
