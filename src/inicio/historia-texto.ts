/** «Antes y ahora»: lo de este mes y este año contra todos desde 1950, y qué hicieron El Niño y La Niña en cada lugar. Cuentas y textos, sin pantalla. */
import { ESTACION4_TEXT, ESTACIONES4, type Estacion4, type HistoriaPunto } from '../../shared/historia-clima.ts';
import { dibujo, num, type GrafClima } from './grafico-clima.ts';

export const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const corto = (m: number) => MES[m].slice(0, 3);
export type Que = 'mm' | 'te';
const media = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
/** La lluvia se suma y la temperatura se promedia. */
const junta = (q: Que, x: number[]) => (q === 'mm' ? x.reduce((s, v) => s + v, 0) : media(x));
const grados = (v: number) => `${v.toFixed(1).replace('.', ',')}°`;
export const valor = (q: Que, v: number) => (q === 'mm' ? `${Math.round(v)} mm` : grados(v));

/** El mismo grupo de meses en todos los años: `fin` es el último mes y `n` cuántos. */
export function mismos(h: HistoriaPunto, q: Que, fin: number, n: number): [number, number][] {
  const x = h[q], out: [number, number][] = [];
  for (let k = fin % 12; k < x.length; k += 12) {
    const v = x.slice(Math.max(0, k - n + 1), k + 1);
    if (v.length === n && !v.includes(null)) out.push([h.desde + Math.floor(k / 12), junta(q, v as number[])]);
  }
  return out;
}
/**
 * La temperatura mensual no corrige los cambios de estaciones: en la montaña aparecen saltos de varios grados que no son del clima. Si 8 años seguidos difieren
 * de los 8 anteriores en 0,9° o más, se usa solo lo que viene después; si queda poco, null. (El corte es de Nubento: en el llano el cambio real no llega a 0,7°.)
 */
export function confiable(h: HistoriaPunto): { h: HistoriaPunto; desde: number } | null {
  const a = mismos(h, 'te', 11, 12), v = a.map((p) => p[1]);
  let k = 0;
  for (let i = 8; i + 8 <= v.length; i++) if (Math.abs(media(v.slice(i, i + 8)) - media(v.slice(i - 8, i))) >= 0.9) k = i;
  if (!a.length || a[k][0] > 1991) return null;
  const m = (a[k][0] - h.desde) * 12;
  return { desde: a[k][0], h: { ...h, te: h.te.map((x, i) => (i < m ? null : x)) } };
}
/** Lo normal: el promedio de 1991 a 2020, como pide la Organización Meteorológica Mundial. */
export const normal = (xs: [number, number][]) => { const v = xs.filter(([y]) => y >= 1991 && y <= 2020).map((p) => p[1]); return v.length >= 20 ? media(v) : null; };
export const ultimo = (h: HistoriaPunto, q: Que) => h[q].findLastIndex((v) => v !== null);
/** Desde cuándo no pasaba algo igual, o el puesto. '' si no llama la atención. */
export function puesto(xs: [number, number][], q: Que): string {
  const [ano, v] = xs.at(-1)!, antes = xs.slice(0, -1), mas = antes.filter((p) => p[1] > v).length, menos = antes.filter((p) => p[1] < v).length;
  const di = (k: number, a: string) => (k === 0 ? `el ${a} desde ${xs[0][0]}` : k <= 4 ? `el ${k + 1}.º ${a} desde ${xs[0][0]}` : '');
  const top = mas <= menos ? di(mas, q === 'mm' ? 'más lluvioso' : 'más cálido') : di(menos, q === 'mm' ? 'más seco' : 'más frío');
  if (top) return top;
  const igual = antes.filter((p) => (mas <= menos ? p[1] >= v : p[1] <= v)).at(-1);
  return igual && ano - igual[0] >= 8 ? `no pasaba algo así desde ${igual[0]}` : '';
}
const contra = (q: Que, v: number, n: number) => (q === 'mm' ? (Math.abs(v / n - 1) < 0.1 ? 'lo normal' : `${Math.round(Math.abs(v / n - 1) * 100)} % ${v > n ? 'más' : 'menos'} que lo normal`) : Math.abs(v - n) < 0.3 ? 'lo normal' : `${grados(Math.abs(v - n))} más ${v > n ? 'caliente' : 'frío'} que lo normal`);

export interface Ficha { t: string; v: string; dice: string }
/** El último mes, los últimos 3, lo que va del año y los últimos 12 meses. */
export function fichas(h: HistoriaPunto, q: Que): Ficha[] {
  const k = ultimo(h, q), m = k % 12, ano = h.desde + Math.floor(k / 12);
  const xs: [string, number][] = [[`${MES[m][0].toUpperCase()}${MES[m].slice(1)}`, 1], ['Últimos 3 meses', 3], ...(m >= 4 && m < 11 ? [[`${ano} hasta ${MES[m]}`, m + 1] as [string, number]] : []), ['Últimos 12 meses', 12]];
  return xs.flatMap(([t, n]) => {
    const x = mismos(h, q, k, n), no = normal(x);
    if (no === null || !x.length) return [];
    const p = puesto(x, q), c = contra(q, x.at(-1)![1], no);
    return [{ t, v: valor(q, x.at(-1)![1]), dice: `${c[0].toUpperCase()}${c.slice(1)}${p ? `. Es ${p}`.replace('. Es no', '. No') : ''}` }];
  });
}
/** Todos los años, los últimos 12 meses contra lo normal: lluvia en %, temperatura en grados. */
export function grafAnos(h: HistoriaPunto, q: Que): GrafClima | null {
  const k = ultimo(h, q), xs = mismos(h, q, k, 12), n = normal(xs);
  if (n === null) return null;
  const x = xs.map(([y, v]): [string, number] => [k % 12 === 11 ? `${y}` : `${y - 1}/${y}`, q === 'mm' ? (v / n - 1) * 100 : v - n]);
  return {
    id: `h-${q}`, alt: `${q === 'mm' ? 'Lluvia' : 'Temperatura'} de cada año desde ${xs[0][0]} contra lo normal`, x, barras: true, alReves: q === 'mm', tope: q === 'mm' ? 30 : 1,
    marcas: xs.flatMap(([y], i): [number, string][] => (y % 20 === 0 || i === xs.length - 1 ? [[i, String(y)]] : [])).filter(([i], j, a) => j === a.length - 1 || a[a.length - 1][0] - i > 8),
    tx: (v) => (q === 'mm' ? (Math.abs(v) < 0.5 ? 'lo normal' : `${num(v, 0)} % de lluvia`) : `${num(v)}°`),
  };
}
/** Los últimos 12 meses: la barra es lo que hubo; la franja, donde cayeron 8 de cada 10 años; la raya, lo normal. */
export interface MesGraf { t: string; v: number; lo: number; hi: number; no: number; dice: string }
export function meses(h: HistoriaPunto, q: Que): MesGraf[] {
  const k = ultimo(h, q);
  return Array.from({ length: 12 }, (_, i) => k - 11 + i).flatMap((j) => {
    const xs = mismos(h, q, j, 1).filter(([y]) => y <= h.desde + Math.floor(j / 12)), no = normal(xs), v = h[q][j];
    if (no === null || v === null) return [];
    const s = xs.map((p) => p[1]).sort((a, b) => a - b), en = (f: number) => s[Math.round(f * (s.length - 1))], p = puesto(xs, q);
    return [{ t: corto(j % 12), v, lo: en(0.1), hi: en(0.9), no, dice: `${MES[j % 12][0].toUpperCase()}${MES[j % 12].slice(1)} de ${h.desde + Math.floor(j / 12)}: <b>${valor(q, v)}</b>. Lo normal: ${valor(q, no)}${p ? `; ${p}` : ''}` }];
  });
}
const W = 340, H = 170, L = 28, B = 20, T = 8;
export function dibujoMeses(ms: MesGraf[], q: Que): string {
  if (!ms.length) return '';
  const hi = Math.max(...ms.flatMap((m) => [m.v, m.hi])) * 1.05, lo = q === 'mm' ? 0 : Math.floor(Math.min(...ms.flatMap((m) => [m.v, m.lo])) - 1), y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B), w = (W - L - 6) / ms.length, x = (i: number) => L + 3 + i * w;
  const paso = [2, 5, 10, 25, 50, 100, 200, 400].find((p) => (hi - lo) / p <= 5) ?? 500;
  let s = '';
  for (let v = Math.ceil(lo / paso) * paso; v <= hi; v += paso) s += `<path d="M${L} ${y(v).toFixed(1)}H${W}" class="${v ? 'oc-r' : 'oc-0'}"/><text x="${L - 5}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${v}</text>`;
  ms.forEach((m, i) => {
    const a = x(i), col = q === 'mm' ? (m.v < m.lo ? 'se' : 'ag') : m.v > m.no ? 'ca' : 'ag';
    s += `<rect x="${(a + 1).toFixed(1)}" y="${y(m.hi).toFixed(1)}" width="${(w - 2).toFixed(1)}" height="${(y(m.lo) - y(m.hi)).toFixed(1)}" rx="3" class="hi-f"/>`;
    s += q === 'mm' ? `<rect x="${(a + w * 0.25).toFixed(1)}" y="${y(m.v).toFixed(1)}" width="${(w * 0.5).toFixed(1)}" height="${Math.max(1, y(0) - y(m.v)).toFixed(1)}" rx="2" class="hi-${col}"/>` : `<circle cx="${(a + w / 2).toFixed(1)}" cy="${y(m.v).toFixed(1)}" r="4.5" class="hi-${col}"/>`;
    s += `<path d="M${(a + 2).toFixed(1)} ${y(m.no).toFixed(1)}h${(w - 4).toFixed(1)}" class="hi-n"/><text x="${(a + w / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle">${m.t}</text>`;
  });
  return `<div class="oc-gr"><p data-hi-lee>${ms.at(-1)!.dice}</p><svg viewBox="0 0 ${W} ${H}" class="oc-svg" data-hi="meses" role="img" aria-label="Los últimos 12 meses contra lo normal">${s}</svg></div>`;
}
export const mesEn = (n: number, en: number) => Math.max(0, Math.min(n - 1, Math.floor(((en * W - L - 3) / (W - L - 6)) * n)));
export { dibujo };

/** Cuánto cambió: los últimos 10 años contra los de 1951 a 1980. */
export function cambio(h: HistoriaPunto, q: Que): string {
  const x = mismos(h, q, Math.floor((h[q].length - 12) / 12) * 12 + 11, 12), a = x.filter(([y]) => y >= 1951 && y <= 1980).map((p) => p[1]), b = x.slice(-10).map((p) => p[1]);
  if (a.length < 25 || b.length < 10) return '';
  const d = media(b) - media(a);
  if (q === 'te') return Math.abs(d) < 0.2 ? 'La temperatura de los últimos 10 años es casi igual a la de 1951-1980.' : `Los últimos 10 años fueron ${grados(Math.abs(d))} más ${d > 0 ? 'cálidos' : 'fríos'} que los de 1951-1980.`;
  const p = Math.round((d / media(a)) * 100);
  // Tanto cambio es más de la serie que del clima.
  if (Math.abs(p) > 35) return '';
  return Math.abs(p) < 5 ? 'En los últimos 10 años llovió casi lo mismo que entre 1951 y 1980.' : `En los últimos 10 años llovió ${Math.abs(p)} % ${p > 0 ? 'más' : 'menos'} que entre 1951 y 1980.`;
}

const MESES4: Record<Estacion4, number> = { verano: 1, otono: 4, invierno: 7, primavera: 10 };
export interface FilaEnso { e: Estacion4; no: number; x: Record<'nino' | 'nina', { n: number; dif: number; iguales: number; anos: { y: number; mas: boolean }[] }> }
/** Lluvia de cada estación del año cuando hubo Niño y cuando hubo Niña, contra el promedio de todos los años. */
export function filasEnso(h: HistoriaPunto): FilaEnso[] {
  const ind = new Map(h.roni.map(([y, m, v]) => [`${y}-${m}`, v]));
  return ESTACIONES4.flatMap((e) => {
    const fin = MESES4[e], xs = mismos(h, 'mm', fin, 3).flatMap(([y, v]) => { const i = ind.get(`${y}-${fin - 1}`); return i === undefined ? [] : [{ y, v, i }]; });
    if (xs.length < 40) return [];
    const no = media(xs.map((q) => q.v)), de = (f: (i: number) => boolean) => {
      const s = xs.filter((q) => f(q.i)), dif = (media(s.map((q) => q.v)) / no - 1) * 100;
      return { n: s.length, dif, iguales: s.filter((q) => (dif < 0 ? q.v < no : q.v > no)).length, anos: s.map((q) => ({ y: q.y, mas: q.v > no })) };
    };
    return [{ e, no, x: { nino: de((i) => i >= 0.5), nina: de((i) => i <= -0.5) } }];
  });
}
/** Menos de 6 de cada 10 veces no es una señal. */
export const senal = (q: FilaEnso['x']['nino']) => (q.iguales / q.n < 0.6 || Math.abs(q.dif) < 5 ? 0 : Math.sign(q.dif));
export const diceEnso = (q: FilaEnso['x']['nino']) => (senal(q) ? `${Math.round(Math.abs(q.dif))} % ${q.dif > 0 ? 'más' : 'menos'} lluvia, ${q.iguales} de ${q.n} veces` : 'Sin una señal clara');
export const filaEnsoHtml = (f: FilaEnso, solo?: 'nina') => `<li><b>${ESTACION4_TEXT[f.e]}</b>${(solo ? [solo] : (['nino', 'nina'] as const)).map((k) => `<div><em>${k === 'nino' ? 'El Niño' : 'La Niña'}</em><span>${diceEnso(f.x[k])}</span><p aria-hidden="true">${f.x[k].anos.map((a) => `<i class="${a.mas ? 'm' : ''}" title="${a.y}"></i>`).join('')}</p></div>`).join('')}</li>`;
