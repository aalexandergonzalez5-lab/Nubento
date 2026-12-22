/**
 * Lee partes TEMP (FM 35 de la OMM): el texto en clave con que cada servicio informa su sondeo. Parte A (TTAA): niveles
 * fijos hasta 100 hPa; parte B (TTBB): los puntos significativos de temperatura y de viento. Las partes C y D (más arriba
 * de 100 hPa) no se usan. Si un grupo viene corrido, se corta ahí: mejor menos niveles que uno inventado.
 */
import type { Nivel } from '../../../shared/sondeos.ts';

export interface ParteTemp {
  id: string;
  parte: 'A' | 'B';
  t: number;
  largada: number | null;
  niveles: Nivel[];
}
const ESTANDAR: [string, number][] = [['99', 0], ['00', 1000], ['92', 925], ['85', 850], ['70', 700], ['50', 500], ['40', 400], ['30', 300], ['25', 250], ['20', 200], ['15', 150], ['10', 100]];
const presion = (s: string) => (/^\d{3}$/.test(s) ? Number(s) + (Number(s) < 100 ? 1000 : 0) : null);

/** TTTaDD: décimas pares, sobre cero; impares, bajo cero. DD: hasta 50, décimas; desde 56, grados + 50. */
function temp(g: string | undefined): { t: number | null; td: number | null } {
  const m = g?.match(/^(\d{3})(\d{2}|\/\/)$/);
  if (!m) return { t: null, td: null };
  const t = (Number(m[1]) / 10) * (Number(m[1]) % 2 ? -1 : 1);
  if (m[2] === '//') return { t, td: null };
  const d = Number(m[2]), dd = d <= 50 ? d / 10 : d >= 56 ? d - 50 : null;
  return { t, td: dd === null ? null : Math.round((t - dd) * 10) / 10 };
}
/** dddff: la dirección va de a 5° y los cientos de la velocidad se suman a la última cifra. */
function viento(g: string | undefined, nudos: boolean): { dir: number | null; v: number | null } {
  if (!g || !/^\d{5}$/.test(g)) return { dir: null, v: null };
  const ddd = Number(g.slice(0, 3)), ff = Number(g.slice(3)) + (ddd % 5) * 100, dir = ddd - (ddd % 5);
  if (dir > 360 || ff > (nudos ? 300 : 150)) return { dir: null, v: null };
  return { dir: dir % 360, v: nudos ? ff * 0.514444 : ff };
}
const vacio = { t: null, td: null, dir: null, v: null };

function parteA(g: string[], id: string, nudos: boolean): Nivel[] {
  const ns: Nivel[] = [], hasta = id === '/' ? Infinity : id === '0' ? 1000 : Number(id) * 100;
  let i = 0, suelo = 0;
  for (const [cod, p0] of ESTANDAR) {
    if (g[i]?.slice(0, 2) !== cod) return ns;
    const p = p0 || presion(g[i].slice(2));
    const conViento = id !== '/' && (!p0 || p0 >= hasta);
    const n = { ...vacio, ...temp(g[i + 1]), ...(conViento ? viento(g[i + 2], nudos) : {}) };
    if (p0 === 0) {
      if (p === null) return ns;
      suelo = p;
    }
    // Los niveles que quedan bajo tierra vienen con barras o extrapolados.
    if (p !== null && p <= suelo) ns.push({ p, ...n });
    i += conViento ? 3 : 2;
  }
  // Tropopausa (88) y viento máximo (77 o 66).
  if (g[i] === '88999') i++;
  else while (g[i]?.startsWith('88')) {
    const p = presion(g[i].slice(2));
    if (p !== null && p < 1000) ns.push({ p, ...temp(g[i + 1]), ...viento(g[i + 2], nudos) });
    i += 3;
  }
  while (/^(77|66)\d{3}$/.test(g[i] ?? '') && g[i] !== '77999') {
    const p = presion(g[i].slice(2)), w = viento(g[i + 1], nudos);
    if (p !== null && p < 1000 && w.dir !== null) ns.push({ ...vacio, p, ...w });
    i += /^4/.test(g[i + 2] ?? '') ? 3 : 2;
  }
  return ns;
}
function parteB(g: string[], nudos: boolean): Nivel[] {
  const ns: Nivel[] = [], corte = g.indexOf('21212');
  const leer = (xs: string[], f: (x: string) => Partial<Nivel>) => {
    let n = 0, antes = Infinity;
    for (let i = 0; i + 1 < xs.length; i += 2, n = (n % 9) + 1) {
      if (xs[i].slice(0, 2) !== String(n).repeat(2)) return;
      const p = presion(xs[i].slice(2));
      if (p === null) continue;
      if (p >= antes) return;
      antes = p;
      ns.push({ ...vacio, p, ...f(xs[i + 1]) });
    }
  };
  leer(corte < 0 ? g : g.slice(0, corte), temp);
  if (corte >= 0) leer(g.slice(corte + 1), (x) => viento(x, nudos));
  return ns;
}

const DIA = 86_400_000;
/** La última vez que fue ese día del mes a esa hora (UTC); null si no hay ninguna en los últimos 27 días. */
export function fechaDe(dia: number, hora: number, now: number): number | null {
  const d = new Date(now);
  for (let i = -1; i < 28; i++) {
    const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - i, hora);
    if (new Date(t).getUTCDate() === dia && t <= now + 3 * 3600_000) return t;
  }
  return null;
}

export function leerTemp(texto: string, now: number): ParteTemp[] {
  const out: ParteTemp[] = [];
  for (const m of texto.matchAll(/TT(AA|BB)\s+([^=]*?)(?==|TT[A-D]{2}|ZCZC|U[SKLE][A-Z]{2}\d\d\s|$)/g)) {
    const g = m[2].trim().split(/\s+/);
    if (!/^\d{4}[\d/]$/.test(g[0] ?? '') || !/^\d{5}$/.test(g[1] ?? '') || g[2] === 'NIL') continue;
    const yy = Number(g[0].slice(0, 2)), nudos = yy > 50, hh = Number(g[0].slice(2, 4)), t = hh < 24 ? fechaDe(nudos ? yy - 50 : yy, hh, now) : null;
    if (t === null) continue;
    let fin = g.findIndex((x, i) => i > 1 && /^(31313|41414|5[1-9]5\d5|6[1-9]6\d6)$/.test(x) && (i === g.length - 1 || !/^66/.test(x)));
    if (fin < 0) fin = g.length;
    const cuerpo = g.slice(2, fin);
    const niveles = m[1] === 'AA' ? parteA(cuerpo, g[0][4], nudos) : parteB(cuerpo, nudos);
    if (!niveles.length) continue;
    // 31313 srrarasasa 8GGgg: hora en que se soltó.
    const l = g.slice(fin).find((x, i) => i > 1 && /^8([01]\d|2[0-3])[0-5]\d$/.test(x));
    let largada: number | null = null;
    if (l && g[fin] === '31313') {
      largada = t - (hh * 60 - Number(l.slice(1, 3)) * 60 - Number(l.slice(3))) * 60_000;
      if (largada - t > DIA / 2) largada -= DIA;
      if (Math.abs(largada - t) > 3 * 3600_000) largada = null;
    }
    out.push({ id: g[1], parte: m[1] === 'AA' ? 'A' : 'B', t, largada, niveles });
  }
  return out;
}

/** Junta niveles de las dos partes (misma presión, un solo nivel) y saca lo imposible. De abajo para arriba. */
export function juntar(...partes: Nivel[][]): Nivel[] {
  const m = new Map<number, Nivel>();
  for (const n of partes.flat()) {
    const q = m.get(n.p) ?? { ...vacio, p: n.p };
    if (q.t === null && n.t !== null && n.t > -100 && n.t < 55) Object.assign(q, { t: n.t, td: n.td });
    if (q.dir === null && n.dir !== null) Object.assign(q, { dir: n.dir, v: n.v });
    m.set(n.p, q);
  }
  const ns = [...m.values()].filter((n) => n.t !== null || n.dir !== null).sort((a, b) => b.p - a.p);
  // Viento de superficie mal cargado (p. ej. 78 nudos y 21 dos hPa más arriba): se saca.
  const [s, q] = ns.filter((n) => n.v !== null);
  if (s && q && s === ns[0] && s.v! > 20 && q.v! < s.v! / 2 && s.p - q.p < 30) s.dir = s.v = null;
  return ns;
}
