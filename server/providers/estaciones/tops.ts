/** Rankings: extremas y sumas de cada estación por período. En un ranking un sensor roto sale primero, así que se filtra. */
import { reciente, type EstacionMeteo, type PuntoHist } from '../../../shared/estaciones.ts';
import type { DatoTop, DiaTop, FilaTop, MarcaTop, PeriodoTop, TopsResponse, ValorTop, ZonaTop } from '../../../shared/tops.ts';
import { placeAt } from '../../geo/zonas.ts';
import { rocioDe, sensacion } from '../../../src/estaciones/calculos.ts';
import { diaDe } from './registro.ts';

const HORA = 3600_000;
const DIA = 24 * HORA;
/** Horas distintas con dato que tiene que haber en un día para dar su máxima y mínima (la misma regla del registro). */
const HORAS_DIA = 12;
export type Dia365 = [string, number | null, number | null];
export interface EstTop {
  e: EstacionMeteo;
  ps: PuntoHist[];
}
type V = Partial<Record<DatoTop, ValorTop>>;
const r1 = (x: number) => Math.round(x * 10) / 10;
const medianoche = (d: string) => Date.parse(`${d}T00:00:00-03:00`);

export const zonaDe = (e: Pick<EstacionMeteo, 'lat' | 'pais'>): ZonaTop | null => (e.lat < -60 ? 'AQ' : e.pais);

/** Extremas y suma entre dos horas. */
export function ventana(ps: PuntoHist[], a: number, b: number): V {
  const v: V = {};
  const horas = new Set<number>();
  const mas = (k: DatoTop, x: number | null, t: number) => {
    if (x !== null && (!v[k] || x > v[k]![0])) v[k] = [x, t];
  };
  let min: ValorTop | null = null, mm = 0, fin = 0;
  const llueve = new Set<number>();
  for (const p of ps) {
    // La lluvia de una lectura cayó en la hora anterior.
    if (p[5] !== null && p[0] > a && p[0] <= b) {
      mm += p[5];
      fin = p[0];
      llueve.add(Math.ceil(p[0] / HORA));
    }
    if (p[0] < a || p[0] >= b) continue;
    if (p[1] !== null) {
      horas.add(Math.floor(p[0] / HORA));
      mas('max', p[1], p[0]);
      if (!min || p[1] < min[0]) min = [p[1], p[0]];
    }
    mas('viento', p[3], p[0]);
    mas('raf', p[4], p[0]);
  }
  if (min && horas.size >= HORAS_DIA) {
    v.min = min;
    v.amp = [r1(v.max![0] - min[0]), v.max![1]];
  } else delete v.max;
  // Con huecos la suma queda corta: se dice que fue eso o más.
  if (llueve.size) v.mm = [r1(mm), fin, ...(llueve.size < 0.8 * ((b - a) / HORA) ? ([1] as const) : ([] as const))];
  return v;
}

/**
 * Las que no concuerdan con sus vecinas (al menos 4 a menos de 200 km): máxima 9 °C arriba o mínima 14 °C abajo de la
 * mediana, con la altura descontada si se conoce. Para abajo se tolera más: hay valles y cerros de verdad fríos.
 * Criterio de Nubento.
 */
export function raras(xs: { id: string; lon: number; lat: number; alt: number | null; max: number; min: number }[]): Set<string> {
  const out = new Set<string>();
  const nivel = (x: { alt: number | null }, v: number) => v + (x.alt ?? 0) * 0.0065;
  for (const x of xs) {
    const cos = Math.cos((x.lat * Math.PI) / 180);
    const v = xs.filter((o) => o !== x && Math.abs(o.lat - x.lat) < 1.8 && Math.hypot(o.lat - x.lat, (o.lon - x.lon) * cos) < 1.8);
    if (v.length < 4) continue;
    const med = (k: 'max' | 'min') => v.map((o) => nivel(o, o[k])).sort((a, b) => a - b)[v.length >> 1];
    if (nivel(x, x.max) - med('max') > 9 || nivel(x, x.min) - med('min') < -14) out.add(x.id);
  }
  return out;
}

const QUE = ['max', 'min', 'mm', 'raf'] as const;
/** Quién ganó ese día en cada zona. */
export function ganadores(d: string, filas: Pick<FilaTop, 'id' | 'nombre' | 'zona' | 'v'>[]): DiaTop {
  const zonas: DiaTop['zonas'] = {};
  for (const f of filas)
    for (const k of QUE) {
      const x = f.v[k]?.[0];
      if (x === undefined || (k === 'mm' && x <= 0)) continue;
      for (const z of f.zona === 'AQ' ? (['AQ'] as const) : f.zona ? ([f.zona, 'todas'] as const) : (['todas'] as const)) {
        const o = (zonas[z] ??= {}), a = o[k];
        if (!a || (k === 'min' ? x < a.v : x > a.v)) o[k] = { id: f.id, nombre: f.nombre, v: x };
      }
    }
  return { d, zonas };
}

/** ¿Hacía cuánto que no había una máxima tan alta o una mínima tan baja? Desde 30 días cuenta como marca. */
export function marcaDe(xs: Dia365[], dia: string): Pick<MarcaTop, 'que' | 'v' | 'desde' | 'dias'>[] {
  const i = xs.findIndex((x) => x[0] === dia);
  if (i < 0) return [];
  const out: Pick<MarcaTop, 'que' | 'v' | 'desde' | 'dias'>[] = [];
  for (const [que, k, s] of [['max', 1, 1], ['min', 2, -1]] as const) {
    const v = xs[i][k];
    if (v === null) continue;
    let j = i - 1;
    while (j >= 0 && (xs[j][k] === null || xs[j][k]! * s < v * s)) j--;
    const dias = Math.round((medianoche(dia) - medianoche(xs[Math.max(0, j)][0])) / DIA);
    // Con pocos días de archivo no se puede decir "en el año".
    if (dias >= 30 && (j >= 0 || dias >= 330)) out.push({ que, v, desde: j >= 0 ? xs[j][0] : null, dias });
  }
  return out;
}

export function armarTops(p: PeriodoTop, xs: EstTop[], anual: Map<string, Dia365[]>, now: number): TopsResponse {
  const base = ({ e }: EstTop, v: V): FilaTop => ({ id: e.id, nombre: nombreCorto(e), red: e.red, zona: zonaDe(e), prov: provincia(e), lon: e.lon, lat: e.lat, v });
  const limpias = (filas: { x: EstTop; v: V }[]) => {
    const r = raras(filas.flatMap(({ x, v }) => (v.max && v.min ? [{ id: x.e.id, lon: x.e.lon, lat: x.e.lat, alt: x.e.alt, max: v.max[0], min: v.min[0] }] : [])));
    for (const f of filas) if (r.has(f.x.e.id)) delete f.v.max, delete f.v.min, delete f.v.amp;
    return filas;
  };
  const hechas = (filas: { x: EstTop; v: V }[]) => filas.filter((f) => Object.keys(f.v).length).map((f) => base(f.x, f.v));

  if (p === 'ahora') {
    return { p, generado: now, filas: hechas(xs.map((x) => {
      const { e } = x, t = Date.parse(e.t), v: V = {};
      // Para decir "ahora" tiene que ser de hace poco.
      if (!reciente(e, now)) return { x, v };
      const pon = (k: DatoTop, n: number | null | undefined) => { if (n !== null && n !== undefined) v[k] = [r1(n), t]; };
      pon('max', e.temp); pon('min', e.temp); pon('sens', sensacion(e)); pon('rocio', rocioDe(e)); pon('seco', e.hum); pon('viento', e.viento); pon('raf', e.rafaga);
      if (e.temp !== null) pon('dt24', e.r?.dt24?.[0]);
      if (e.lluvia?.que === 'hora') pon('mm', e.lluvia.mm);
      return { x, v };
    })) };
  }

  if (p === '30d' || p === 'anio') {
    // Solo las del SMN tienen extremas oficiales de tantos días.
    const desde = diaDe(now - (p === '30d' ? 30 : 366) * DIA);
    return { p, generado: now, filas: hechas(xs.flatMap((x) => {
      const ds = (anual.get(x.e.id) ?? []).filter((d) => d[0] >= desde);
      if (ds.length < (p === '30d' ? 20 : 250)) return [];
      const v: V = {};
      for (const [d, max, min] of ds) {
        if (max !== null && (!v.max || max > v.max[0])) v.max = [max, d];
        if (min !== null && (!v.min || min < v.min[0])) v.min = [min, d];
        if (max !== null && min !== null && (!v.amp || max - min > v.amp[0])) v.amp = [r1(max - min), d];
      }
      return [{ x, v }];
    })) };
  }

  if (p === '24h')
    return { p, generado: now, filas: hechas(limpias(xs.map((x) => {
      const v = ventana(x.ps, now - DIA, now + HORA / 6);
      // Algunas redes ya publican su suma de 24 h.
      if (!v.mm && typeof x.e.lluvia24 === 'number') v.mm = [x.e.lluvia24, Date.parse(x.e.t)];
      return { x, v };
    }))) };

  /** Un día entero, con las extremas oficiales del SMN si ya salieron. */
  const unDia = (d: string) => limpias(xs.map((x) => {
    const a = medianoche(d), v = ventana(x.ps, a, a + DIA);
    const o = anual.get(x.e.id)?.find((q) => q[0] === d);
    if (o && o[1] !== null && o[2] !== null) {
      v.max = [o[1], v.max && Math.abs(v.max[0] - o[1]) <= 1.5 ? v.max[1] : d];
      v.min = [o[2], v.min && Math.abs(v.min[0] - o[2]) <= 1.5 ? v.min[1] : d];
      v.amp = [r1(o[1] - o[2]), d];
    }
    return { x, v };
  }));

  const ayer = diaDe(now - DIA);
  if (p === 'ayer') {
    // El archivo del SMN sale con uno o dos días de demora.
    const ult = [...anual.values()].reduce((a, ds) => ((ds.at(-1)?.[0] ?? '') > a ? ds.at(-1)![0] : a), '');
    const marcas = ult < diaDe(now - 4 * DIA) ? [] : xs.filter(({ e }) => e.lat >= -60).flatMap(({ e }) => marcaDe(anual.get(e.id) ?? [], ult).map((m) => ({ id: e.id, nombre: nombreCorto(e), prov: provincia(e), ...m })));
    return { p, generado: now, filas: hechas(unDia(ayer)), marcas: marcas.sort((a, b) => b.dias - a.dias), marcasDe: ult };
  }

  // 7 días: los seis que terminaron y el de hoy.
  const dias: DiaTop[] = [];
  const total = new Map<string, V>();
  for (let i = 6; i >= 0; i--) {
    const d = diaDe(now - i * DIA), filas = unDia(d);
    dias.push(ganadores(d, hechas(filas)));
    for (const { x, v } of filas) {
      const t = total.get(x.e.id) ?? {};
      for (const k of ['max', 'min', 'amp', 'raf', 'viento'] as const) {
        const a = v[k], b = t[k];
        if (a && (!b || (k === 'min' ? a[0] < b[0] : a[0] > b[0]))) t[k] = a;
      }
      total.set(x.e.id, t);
    }
  }
  for (const x of xs) {
    const v = ventana(x.ps, medianoche(diaDe(now - 6 * DIA)), now + HORA / 6).mm;
    if (v) (total.get(x.e.id)!).mm = v;
  }
  return { p, generado: now, filas: hechas(xs.map((x) => ({ x, v: total.get(x.e.id)! }))), dias: dias.reverse() };
}

const llano = (s: string) => s.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
/** El INA pone la provincia (a veces cortada) después de la coma: acá ya va aparte. */
export function nombreCorto(e: EstacionMeteo): string {
  const prov = provincia(e), xs = e.nombre.split(', '), u = llano(xs.at(-1)!);
  return prov && xs.length > 1 && (llano(prov).startsWith(u) || /^(stgo|ctes|bsas|tdel|sgodel)/.test(u)) ? xs.slice(0, -1).join(', ') : e.nombre;
}

const provs = new Map<string, string | null>();
/** Provincia argentina; las estaciones no se mueven, así que se busca una vez. */
function provincia(e: EstacionMeteo): string | null {
  if (e.pais !== 'AR') return null;
  let p = provs.get(e.id);
  if (p === undefined) provs.set(e.id, (p = placeAt(e.lon, e.lat)?.provincia ?? null));
  return p;
}
