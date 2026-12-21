/**
 * Paletas de colores del radar. Formato de archivo: el ".pal" de GR2Analyst (el que usan casi todas las
 * paletas que circulan), con estas líneas:
 *   Product: BR | BV | ZDR …     qué variable (BR/BZ = reflectividad, BV = velocidad, ZDR)
 *   Units: DBZ | MPH | KTS | M/S | DB
 *   Scale: 2.23694               valor_paleta = valor_dato × Scale (si falta, sale de Units: MPH, KTS, KMH)
 *   Color:  v r g b [r2 g2 b2]   degradé desde v hasta el siguiente valor (al color 2, o al del siguiente)
 *   Color4: v r g b a [r2 g2 b2 a2]   igual, con transparencia (0–255)
 *   SolidColor / SolidColor4     color fijo hasta el siguiente valor
 * Se ignoran RF (plegado de rango: WebMet no lo marca), Step, Decimals y comentarios (; o #).
 * Por debajo del primer valor no se pinta; por encima del último se usa el último color.
 *
 * Funciones puras: se prueban en logic.test.ts sin navegador.
 */
/**
 * z: reflectividad · v: velocidad · zdr · rr: lluvia estimada (mm/h) · hdr: señal de granizo (dB) · acc: lluvia
 * acumulada (mm) · rot: rotación (AzShear, 10⁻³ s⁻¹); las cuatro últimas, calculadas por Nubento.
 */
export type Family = 'z' | 'v' | 'zdr' | 'rr' | 'hdr' | 'acc' | 'rot';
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
  /** Multiplicador de dato → valor de la paleta (m/s → mph = 2.23694). */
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
  BR: 'z', BZ: 'z', Z: 'z', DBZ: 'z', REF: 'z', CR: 'z',
  BV: 'v', V: 'v', VEL: 'v', SRV: 'v',
  ZDR: 'zdr', DR: 'zdr',
  RR: 'rr', PRECIP: 'rr',
  HDR: 'hdr',
  // Acumulados: OHA (1 h), THP/STP/DSP (de la tormenta), DAA/DTA (de GR2Analyst y RadarScope).
  AZSHEAR: 'rot', AZS: 'rot', ROT: 'rot',
  ACC: 'acc', OHA: 'acc', THP: 'acc', STP: 'acc', DSP: 'acc', DAA: 'acc', DTA: 'acc',
};
// IN: acumulados en pulgadas (las paletas de EE. UU.): mm → in.
const SCALE_BY_UNITS: Record<string, number> = { MPH: 2.23694, KTS: 1.94384, KT: 1.94384, KMH: 3.6, KPH: 3.6, 'KM/H': 3.6, IN: 1 / 25.4, INCHES: 1 / 25.4 };
const UNIT_BY_FAMILY: Record<Family, string> = { z: 'dBZ', v: 'm/s', zdr: 'dB', rr: 'mm/h', hdr: 'dB', acc: 'mm', rot: '10⁻³ s⁻¹' };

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
      if (!f) throw new PalError(`Producto "${val}" no soportado: Nubento tiene reflectividad (BR), velocidad (BV), ZDR, lluvia (RR) y acumulado (ACC/OHA).`);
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
  if (!family) throw new PalError('Falta "Product:" (BR, BV o ZDR) y no se eligió para qué es la paleta.');
  if (stops.length < 2) throw new PalError('La paleta necesita al menos dos colores.');
  stops.sort((a, b) => a.v - b.v);
  if (scale === null || !Number.isFinite(scale) || scale <= 0) scale = SCALE_BY_UNITS[units] ?? 1;
  return {
    id: meta.id,
    name: name || meta.id,
    family,
    source: meta.source ?? '',
    scale,
    units: units ? units.toLowerCase().replace('dbz', 'dBZ').replace('db', 'dB') : UNIT_BY_FAMILY[family],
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
 * Mapa oscuro: los colores casi negros de una paleta (el núcleo más fuerte en varias, o la franja negra de ~55 dBZ de
 * la del OHMC) se confunden con el fondo y el núcleo parece un agujero sin datos. Se los aclara hasta un gris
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

/**
 * Tabla de colores para los `n` escalones de la paleta lectora (vmin..vmax en unidades del dato):
 * RGBA por escalón, lista para pintar píxel por píxel.
 */
export function buildLut(p: Palette, vmin: number, vmax: number, n: number, transform?: (v: number) => number): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const v = vmin + (i / (n - 1)) * (vmax - vmin);
    const c = colorAt(p.stops, (transform ? transform(v) : v) * p.scale);
    if (c) lut.set(c, i * 4);
  }
  return lut;
}

/** Paleta a partir de una tabla de colores repartida entre vmin y vmax (la oficial de WebMet). */
export function fromColors(meta: Omit<Palette, 'stops' | 'scale' | 'units'>, colors: string[], vmin: number, vmax: number, unit: string): Palette {
  const stops = colors.map((c, i): Stop => ({ v: vmin + (i / (colors.length - 1)) * (vmax - vmin), c: [...hexRgb(c), 255] as RGBA }));
  return { ...meta, scale: 1, units: unit, stops };
}

export function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgbHex = (c: RGBA | [number, number, number]) => '#' + [c[0], c[1], c[2]].map((x) => x.toString(16).padStart(2, '0')).join('');

const PRODUCT_CODE: Record<Family, string> = { z: 'BR', v: 'BV', zdr: 'ZDR', rr: 'RR', hdr: 'HDR', acc: 'ACC', rot: 'AZSHEAR' };

/** Escribe una paleta como .pal (para exportar y compartir). */
export function toPal(p: Palette): string {
  const unit = p.family === 'z' ? 'DBZ' : p.family === 'v' ? (p.scale === 1 ? 'M/S' : p.units.toUpperCase()) : p.family === 'rr' ? 'MM/H' : p.family === 'acc' ? (p.scale === 1 ? 'MM' : p.units.toUpperCase()) : p.family === 'rot' ? '1E-3/S' : 'DB';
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

const gradient = (from: number, to: number, hexes: string[]): Stop[] =>
  hexes.map((h, i) => ({ v: from + (i / (hexes.length - 1)) * (to - from), c: [...hexRgb(h), 255] as RGBA }));

function generated(id: string, name: string, family: Family, stops: Stop[], source = 'Nubento · apta para daltonismo'): Palette {
  const p: Palette = { id, name, family, source, scale: 1, units: UNIT_BY_FAMILY[family], stops };
  p.text = toPal(p);
  return p;
}

const at = (vs: number[], hexes: string[]): Stop[] => hexes.map((h, i) => ({ v: vs[i], c: [...hexRgb(h), 255] as RGBA }));
const RR_STEPS = [0.1, 0.3, 1, 2.5, 5, 10, 25, 50, 100];
const ACC_STEPS = [0.5, 1, 2.5, 5, 10, 25, 50, 100, 200];

const VIRIDIS_9 = Array.from({ length: 9 }, (_, i) => rgbHex(viridis(i / 8)));

/** Paletas para daltonismo: el orden de los colores se entiende por claridad, sin depender de rojo/verde. */
export const ACCESSIBLE: Palette[] = [
  generated('nb-viridis-z', 'Daltonismo · Viridis', 'z', gradient(5, 70, VIRIDIS_9)),
  // ColorBrewer YlGnBu (9): de claro a oscuro, segura para los tres tipos de daltonismo.
  generated('nb-ylgnbu-z', 'Daltonismo · Alto contraste', 'z', gradient(5, 70, ['#ffffd9', '#edf8b1', '#c7e9b4', '#7fcdbb', '#41b6c4', '#1d91c0', '#225ea8', '#253494', '#081d58'])),
  // ColorBrewer PuOr (11): violeta = se acerca, naranja = se aleja, gris claro ≈ 0.
  generated('nb-puor-v', 'Daltonismo · Violeta/naranja', 'v', gradient(-30, 30, ['#2d004b', '#542788', '#8073ac', '#b2abd2', '#d8daeb', '#f7f7f7', '#fee0b6', '#fdb863', '#e08214', '#b35806', '#7f3b08'])),
  generated('nb-viridis-zdr', 'Daltonismo · Viridis', 'zdr', gradient(-2, 8, VIRIDIS_9)),
  // Lluvia: los valores van de a saltos (0,1 a 150 mm/h): los colores se reparten parejo en escala logarítmica.
  generated('nb-viridis-rr', 'Daltonismo · Viridis', 'rr', at(RR_STEPS, VIRIDIS_9)),
  generated('nb-viridis-hdr', 'Daltonismo · Viridis', 'hdr', gradient(0, 40, VIRIDIS_9)),
  generated('nb-viridis-acc', 'Daltonismo · Viridis', 'acc', at(ACC_STEPS, VIRIDIS_9)),
  generated('nb-viridis-rot', 'Daltonismo · Viridis', 'rot', gradient(3, 10, VIRIDIS_9)),
];

/** Paletas propias de Nubento para los productos que calcula (no hay una oficial de WebMet). */
export const NUBENTO_PALETTES: Palette[] = [
  // Celestes y azules para lo débil, verdes y amarillos para lo moderado, naranja y rojo para lo fuerte,
  // magenta y violeta para lo torrencial: el orden de casi todas las escalas de lluvia de radar.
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
  // Rotación: como las «rotation tracks» de EE. UU.: celeste y verde lo débil, amarillo y naranja moderado, rojo
  // fuerte, magenta y blanco muy fuerte. Va sobre la reflectividad en gris. Cortes en la escala calibrada con MRMS
  // (ROT_RANGE): amarillo desde 4 (moderada), rojo desde 6 (fuerte), magenta desde 8 (muy fuerte).
  generated(
    'nb-rotacion',
    'Nubento · Rotación',
    'rot',
    at([3, 3.5, 4, 5, 6, 7, 8, 10], ['#67e8f9', '#4ade80', '#facc15', '#f97316', '#dc2626', '#9f1239', '#d946ef', '#ffffff']),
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
  // Granizo: verde → amarillo → naranja → rojo → violeta, el orden de las capas de granizo de EE. UU. (MESH),
  // con los cambios fuertes en los cortes del HDR (10 y 21 dB). Va sobre la reflectividad en gris.
  generated(
    'nb-granizo',
    'Nubento · Granizo',
    'hdr',
    at([0, 5, 10, 15, 21, 28, 35, 40], ['#22c55e', '#a3e635', '#facc15', '#fb923c', '#ef4444', '#b91c1c', '#c026d3', '#7e22ce']),
    'Nubento',
  ),
  // La anterior (amarillo → rojo → blanco), por si alguien la prefiere.
  generated(
    'nb-granizo-calida',
    'Nubento · Granizo cálida',
    'hdr',
    [
      { v: 0, c: [250, 204, 21, 230] },
      { v: 10, c: [249, 115, 22, 255] },
      { v: 21, c: [220, 38, 38, 255] },
      { v: 30, c: [192, 38, 211, 255] },
      { v: 40, c: [255, 255, 255, 255] },
    ],
    'Nubento',
  ),
];

/** Familia de cada producto: COLMAX y DBZH comparten paletas de reflectividad. */
export const familyOf = (product: string): Family =>
  product === 'vrad' || product === 'srv' ? 'v' : product === 'zdr' ? 'zdr' : product === 'lluvia' ? 'rr' : product === 'granizo' ? 'hdr' : product === 'acumulado' ? 'acc' : product === 'rotacion' || product === 'divergencia' ? 'rot' : 'z';
