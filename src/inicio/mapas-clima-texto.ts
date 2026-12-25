/** Mapas de Climatología: colores, leyendas y lo que se dice de cada lugar. Sin pantalla, para poder probarlo. */
import { DIAS_LLUVIA, NADA, REGION, REGION_LLUVIA, abre, valorEn, type DiasLluvia, type Foco, type Grilla, type MapasClima } from '../../shared/mapas-clima.ts';
import { diaDe } from './oscilaciones-texto.ts';

export type CapaMapa = 'campo' | 'lluvia' | 'suelo' | 'plantas' | 'mar' | 'fuegos';
/** Colores de un corte al siguiente: hay uno más que cortes. */
export interface Escala { cortes: number[]; colores: string[]; ley: string[] }
const SECO = ['#b4531a', '#e0a258', '#9aa5bd', '#4fb3a5', '#0b7a86'];
export const MAR: Escala = { cortes: [-20, -10, -5, 5, 10, 20, 30.5], colores: ['#1d4ed8', '#5b93e8', '#a9c8f5', '#e6eaf0', '#fbd38d', '#f59042', '#d9402b', '#8f1239'], ley: ['−2° o menos', '', '', 'Normal', '', '', '', '+3° o más'] };
export const CAPAS: Record<CapaMapa, { n: string; que: string; escala: Escala | null; sobreAgua?: boolean; fte: string }> = {
  campo: { n: 'Agua en el campo', que: 'Junta la humedad del suelo que mide el satélite con la lluvia de los últimos 90 días, contra lo normal para esta fecha.', escala: { cortes: [-120, -50, 50, 120], colores: SECO, ley: ['Muy seco', 'Seco', 'Normal', 'Húmedo', 'Muy húmedo'] }, fte: 'Índice de Nubento con datos de la NASA (SMAP) y la NOAA (CPC)' },
  lluvia: { n: 'Lluvia', que: 'Lo que llovió, medido en estaciones, contra lo normal para esos mismos días.', escala: { cortes: [50, 80, 120, 160], colores: SECO, ley: ['Menos de la mitad', 'Menos', 'Normal', 'Más', 'Mucho más'] }, fte: 'NOAA (CPC), estaciones de lluvia' },
  suelo: { n: 'Suelo', que: 'La humedad de la tierra hasta un metro, donde toman agua las raíces, contra la misma fecha de otros años.', escala: { cortes: [-25, -10, 10, 25], colores: SECO, ley: ['Mucho más seco', 'Más seco', 'Normal', 'Más húmedo', 'Mucho más'] }, fte: 'NASA, satélite SMAP' },
  plantas: { n: 'Plantas', que: 'Qué tan verde está todo, contra la misma fecha de otros años. Marrón: sequía, cosecha o campo quemado.', escala: { cortes: [-100, -40, 40, 100], colores: ['#94531f', '#d3a468', '#9aa5bd', '#6fbf5a', '#1f7a34'], ley: ['Mucho menos', 'Menos verde', 'Normal', 'Más verde', 'Mucho más'] }, fte: 'NASA/NOAA, satélite NOAA-20 (VIIRS)' },
  mar: { n: 'Mar', que: 'La temperatura del agua contra lo normal. Un mar más caliente le da más humedad al aire.', escala: MAR, sobreAgua: true, fte: 'NASA (MUR), varios satélites' },
  fuegos: { n: 'Fuegos', que: 'Puntos muy calientes que vio el satélite. Casi siempre es fuego, pero también puede ser una quema controlada, un volcán o el gas de Vaca Muerta.', escala: null, fte: 'NASA (FIRMS), satélites NOAA-20 y NOAA-21' },
};
export const colorDe = (e: Escala, v: number) => { let k = 0; while (k < e.cortes.length && v >= e.cortes[k]) k++; return e.colores[k]; };
const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));

/** Pinta una grilla en w×h píxeles. `en`: longitud y latitud de cada píxel, o null afuera. */
export function pintar(x: Int16Array, g: Grilla, e: Escala, w: number, h: number, en: (i: number, j: number) => [number, number] | null): Uint8ClampedArray<ArrayBuffer> {
  const px = new Uint8ClampedArray(w * h * 4), col = e.colores.map(rgb);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const p = en(i, j), v = p && valorEn(x, g, p[0], p[1]);
      if (v === null) continue;
      let k = 0;
      while (k < e.cortes.length && v >= e.cortes[k]) k++;
      const q = (j * w + i) * 4;
      px[q] = col[k][0]; px[q + 1] = col[k][1]; px[q + 2] = col[k][2]; px[q + 3] = 255;
    }
  return px;
}
const merc = (la: number) => Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360));
/** Píxel → lugar en un mapa web (Mercator), para que la mancha caiga justo sobre la costa. */
export function mercator(g: Grilla, w: number, h: number) {
  const a = merc(g.norte), b = merc(g.norte - g.nj * g.paso);
  return (i: number, j: number): [number, number] => [g.oeste + ((i + 0.5) / w) * g.ni * g.paso, (Math.atan(Math.exp(a + ((j + 0.5) / h) * (b - a))) * 360) / Math.PI - 90];
}

const entero = (v: number) => Math.round(Math.abs(v));
const km = (a: [number, number], b: [number, number]) => { const r = Math.PI / 180, x = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * r), y = b[1] - a[1]; return Math.hypot(x, y) * 111.2; };
const RUMBO = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
export const rumboA = (a: [number, number], b: [number, number]) => RUMBO[Math.round(((Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI + 360) / 45) % 8];

export function nivelCampo(v: number): string { const e = CAPAS.campo.escala!; let k = 0; while (k < 4 && v >= e.cortes[k]) k++; return e.ley[k]; }
export function diceLluvia(mm: number, pct: number): string { return `${entero(mm)} mm: ${pct >= 80 && pct < 120 ? 'lo normal' : pct < 5 ? 'casi nada' : pct >= 195 ? `${String(Math.round(pct / 10) / 10).replace('.', ',')} veces lo normal` : `${entero(pct - 100)} % ${pct < 100 ? 'menos' : 'más'} que lo normal`}`; }
export const diceSuelo = (v: number) => (Math.abs(v) < 10 ? 'Parecida a otros años' : `${entero(v)} % más ${v < 0 ? 'seca' : 'húmeda'} que otros años`);
export const dicePlantas = (v: number) => (Math.abs(v) < 40 ? 'Como otros años' : `${Math.abs(v) >= 100 ? 'Mucho ' : ''}${Math.abs(v) >= 100 ? (v < 0 ? 'menos verdes' : 'más verdes') : v < 0 ? 'Menos verdes' : 'Más verdes'} que otros años`);
export const diceMar = (v: number) => (Math.abs(v) < 5 ? 'Temperatura normal' : `${Math.abs(v) > 30.4 ? 'Más de 3' : (Math.round(Math.abs(v)) / 10).toFixed(1).replace('.', ',')}° más ${v < 0 ? 'fría' : 'caliente'} que lo normal`);
/** Los focos a menos de 100 km de un lugar. */
export function diceFuegos(xs: Foco[], p: [number, number]): string {
  const c = xs.map((f) => [km(p, [f[0], f[1]]), f] as const).filter((q) => q[0] <= 100).sort((a, b) => a[0] - b[0]);
  if (!c.length) return 'Ninguno a menos de 100 km';
  const n = c.reduce((s, q) => s + q[1][2], 0), [d, f] = c[0];
  return `${n} ${n === 1 ? 'punto caliente' : 'puntos calientes'} a menos de 100 km. ${d < 12 ? 'El más cercano, a unos 10 km o menos' : `El más cercano, a unos ${Math.round(d / 5) * 5} km al ${rumboA(p, [f[0], f[1]])}`}`;
}

export interface Abiertos { campo: Int16Array | null; suelo: Int16Array | null; plantas: Int16Array | null; mar: Int16Array | null; mm: Record<DiasLluvia, Int16Array> | null; pct: Record<DiasLluvia, Int16Array> | null; fuegos: Foco[] | null }
const por = (r: Record<DiasLluvia, string>) => Object.fromEntries(DIAS_LLUVIA.map((n) => [n, abre(r[n])])) as Record<DiasLluvia, Int16Array>;
export const abrir = (d: MapasClima): Abiertos => ({ campo: d.campo && abre(d.campo.b), suelo: d.suelo && abre(d.suelo.b), plantas: d.plantas && abre(d.plantas.b), mar: d.mar && abre(d.mar.b), mm: d.lluvia && por(d.lluvia.mm), pct: d.lluvia && por(d.lluvia.pct), fuegos: d.fuegos?.x ?? null });

/** Todo lo que se sabe de un lugar: título, texto y, si va, el color de su nivel. */
export function enLugar(a: Abiertos, lon: number, lat: number): { filas: [CapaMapa, string, string, string?][]; nota: string } {
  const filas: [CapaMapa, string, string, string?][] = [], v = (x: Int16Array | null) => x && valorEn(x, REGION, lon, lat), color = (c: CapaMapa, n: number) => colorDe(CAPAS[c].escala!, n);
  const mar = v(a.mar), c = v(a.campo), s = v(a.suelo), p = v(a.plantas);
  if (c !== null) filas.push(['campo', 'Campo', nivelCampo(c), color('campo', c)]);
  if (a.mm && a.pct)
    for (const n of DIAS_LLUVIA) {
      const m = valorEn(a.mm[n], REGION_LLUVIA, lon, lat), q = valorEn(a.pct[n], REGION_LLUVIA, lon, lat);
      if (m !== null && q !== null && (s !== null || c !== null)) filas.push(['lluvia', n === 365 ? 'Lluvia en un año' : `Lluvia en ${n} días`, diceLluvia(m, q), color('lluvia', q)]);
    }
  if (s !== null) filas.push(['suelo', 'Tierra', diceSuelo(s), color('suelo', s)]);
  if (p !== null) filas.push(['plantas', 'Plantas', dicePlantas(p), color('plantas', p)]);
  if (mar !== null && s === null) filas.push(['mar', 'Agua del mar', diceMar(mar), color('mar', mar)]);
  if (a.fuegos && (s !== null || c !== null || mar === null)) filas.push(['fuegos', 'Fuegos', diceFuegos(a.fuegos, [lon, lat])]);
  const nota = c === null ? '' : c >= 120 ? 'La tierra ya tiene mucha agua: si llueve fuerte, entra poca y se junta o corre más rápido.' : c <= -120 ? 'Está todo muy seco: el fuego prende y avanza más fácil.' : '';
  return { filas, nota };
}
export const fechaCapa = (d: MapasClima, c: CapaMapa): string => { const x = c === 'fuegos' ? d.fuegos?.hasta : d[c]?.dia; return !x ? '' : c === 'fuegos' ? `Del ${diaDe(d.fuegos!.desde)} al ${diaDe(x)}` : c === 'plantas' ? `Los 16 días desde el ${diaDe(x)}` : `Datos del ${diaDe(x)}`; };
/** Cuánto hielo hay contra el promedio de los años anteriores en la misma fecha. */
export function diceHielo(h: NonNullable<MapasClima['hielo']>): string {
  const [, v] = h.anos.at(-1)!, n = h.anos.length - 1, puesto = h.anos.filter((q) => q[1] < v).length + 1;
  return `${Math.abs(v) < 3 ? 'Hay casi lo mismo que' : `Hay ${entero(v)} % ${v < 0 ? 'menos' : 'más'} que`} el promedio de esta fecha en los ${n} años anteriores.${puesto === 1 ? ' Es el que menos tiene de todos.' : puesto === n + 1 ? ' Es el que más tiene de todos.' : ''}`;
}
export { NADA };
