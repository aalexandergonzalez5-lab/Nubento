/**
 * Las chances de El Niño, la oscilación antártica y la de Madden-Julian, del Centro de Predicción Climática de la NOAA (www.cpc.ncep.noaa.gov, dominio público).
 * La MJO de cada día la NOAA la publica dibujada: se lee el punto negro (hoy) y el violeta (dentro de 15 días) de sus dos gráficos. Si no coinciden o
 * cambió el dibujo, no se muestra nada.
 */
import type { Antartica, Chance, ClimaResponse, DiaAao, Madden, Pacifico, PuntoMjo } from '../../shared/clima.ts';
import type { Enso } from '../../shared/nino.ts';
import type { TextFile } from '../github-file.ts';
import { decodePngRgba } from '../png.ts';
import SEMILLA from './mjo-semilla.json' with { type: 'json' };

const CPC = 'https://www.cpc.ncep.noaa.gov/products', FTP = 'https://ftp.cpc.ncep.noaa.gov/cwlinks';
export const CLIMA_URL = {
  chances: `${CPC}/analysis_monitoring/enso/roni/probabilities/`,
  meses: `${CPC}/precip/CWlink/daily_ao_index/aao/monthly.aao.index.b79.current.ascii`,
  dias: `${FTP}/norm.daily.aao.cdas.z700.19790101_current.csv`,
  prono: `${FTP}/norm.daily.aao.gefs.z700.120days.csv`,
  calor: `${CPC}/analysis_monitoring/ocean/index/heat_content_index.txt`,
  ios: 'https://www.cpc.ncep.noaa.gov/data/indices/soi',
  mjo: `${CPC}/precip/mjo/img/rmm_obs40.png`,
  mjoProno: `${CPC}/precip/mjo/img/GEFS_BC.png`,
} as const;
const HOUR = 3600_000, DAY = 24 * HOUR;
/** Días del índice que se guardan para dibujar el camino. */
const CAMINO = 45;

export interface Bajado { datos: Uint8Array; cambio: number }
export type Bajar = (url: string) => Promise<Bajado>;
export const bajarClima: Bajar = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': 'Nubento/0.1 (clima; cache propia, pocos pedidos)' }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${new URL(url).hostname}`);
  return { datos: new Uint8Array(await r.arrayBuffer()), cambio: Date.parse(r.headers.get('last-modified') ?? '') };
};

const MES3: Record<string, string> = { Jan: 'ene', Feb: 'feb', Mar: 'mar', Apr: 'abr', May: 'may', Jun: 'jun', Jul: 'jul', Aug: 'ago', Sep: 'sep', Oct: 'oct', Nov: 'nov', Dec: 'dic' };
const MES: Record<string, string> = { January: 'enero', February: 'febrero', March: 'marzo', April: 'abril', May: 'mayo', June: 'junio', July: 'julio', August: 'agosto', September: 'septiembre', October: 'octubre', November: 'noviembre', December: 'diciembre' };
/** La tabla de la página: «DJF Dec Jan Feb 0 0 100» (La Niña, neutral, El Niño). Cada fila tiene que sumar 100. */
export function leerChances(html: string): ClimaResponse['chances'] {
  const t = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&\w+;/g, ' ').replace(/\s+/g, ' ');
  const m = /ENSO Probabilities data for (\w+) (\d{4})/.exec(t), M = Object.keys(MES3).join('|');
  const x = [...t.matchAll(new RegExp(`\\b[A-Z]{3} (${M}) (${M}) (${M}) (\\d{1,3}) (\\d{1,3}) (\\d{1,3})\\b`, 'g'))]
    .map((q): Chance => ({ t: `${MES3[q[1]]}-${MES3[q[2]]}-${MES3[q[3]]}`, nina: Number(q[4]), neutral: Number(q[5]), nino: Number(q[6]) }));
  if (!m || !MES[m[1]] || x.length < 5 || x.some((c) => Math.abs(c.nina + c.neutral + c.nino - 100) > 2)) return null;
  return { mes: `${MES[m[1]]} de ${m[2]}`, x };
}

/** «2026   11    0.9945». */
export const leerMeses = (tx: string): [string, number][] =>
  [...tx.matchAll(/^\s*(\d{4})\s+(\d{1,2})\s+(-?\d+\.\d+(?:E[+-]\d+)?)\s*$/gm)].map((m) => [`${m[1]}-${m[2].padStart(2, '0')}`, Number(m[3])]);

const r2 = (v: number) => Math.round(v * 100) / 100;
/** «1979,1,1,-1.55»: todos los días desde 1979. */
export const leerDias = (csv: string): [string, number][] =>
  [...csv.matchAll(/^(\d{4}),(\d{1,2}),(\d{1,2}),(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*$/gm)].map((m) => [`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, Number(m[4])]);
/** El archivo del modelo trae sus análisis (lead 0) y los pronósticos: «lead,versión,corrida,valor,día». Solo la última corrida. */
export function leerProno(csv: string): { dias: [string, number][]; prono: DiaAao[] } {
  const f = [...csv.matchAll(/^(\d+),(\d+),(\d{4}-\d\d-\d\d),(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?),(\d{4}-\d\d-\d\d)\s*$/gm)];
  const run = f.reduce((a, m) => (m[3] > a ? m[3] : a), ''), hoy = new Map<string, number[]>(), pr = new Map<string, number[]>();
  for (const m of f) {
    const q = m[1] === '0' ? hoy : m[3] === run ? pr : null, v = Number(m[4]);
    if (q) q.set(m[5], [...(q.get(m[5]) ?? []), v]);
  }
  const media = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length, orden = <T>(m: Map<string, T>) => [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return {
    dias: orden(hoy).map(([d, x]) => [d, r2(media(x))]),
    prono: orden(pr).filter(([, x]) => x.length >= 10).map(([dia, x]) => ({ dia, medio: r2(media(x)), min: r2(Math.min(...x)), max: r2(Math.max(...x)), pos: x.filter((v) => v >= 0.5).length, neg: x.filter((v) => v <= -0.5).length, n: x.length })),
  };
}
/** Los días: los del modelo de la NOAA, que llegan hasta hoy, y antes la serie larga. */
export function armarAao(meses: string, dias: string | null, prono: string | null, now: number): Antartica | null {
  const m = leerMeses(meses), d = dias ? leerDias(dias) : [], p = prono ? leerProno(prono) : { dias: [], prono: [] };
  if (m.length < 24) return null;
  const de = new Map([...d.slice(-130), ...p.dias]), xs = [...de].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-120), u = xs.at(-1);
  // Un archivo que dejó de actualizarse no es lo de hoy.
  if (!u || now - Date.parse(u[0]) > 7 * DAY) return { meses: m.slice(-24), dias: [], prono: [], puesto: null };
  return { meses: m.slice(-24), dias: xs.map(([k, v]) => [k, r2(v)]), prono: p.prono.filter((q) => q.dia > u[0]), puesto: d.length > 5000 ? Math.round((d.filter(([, v]) => v < u[1]).length / d.length) * 100) : null };
}
/** Calor bajo el agua («2026   11     1.67   2.43   2.60»: la última columna) y la tabla estandarizada del IOS (la segunda), con −999,9 donde falta. */
export function armarPacifico(calor: string, ios: string): Pacifico | null {
  const c = [...calor.matchAll(/^\s*(\d{4})\s+(\d{1,2})\s+-?\d*\.\d+\s+-?\d*\.\d+\s+(-?\d*\.\d+)\s*$/gm)].map((m): [string, number] => [`${m[1]}-${m[2].padStart(2, '0')}`, Number(m[3])]);
  const s = (/STANDARDIZED\s+DATA([\s\S]*)/.exec(ios)?.[1] ?? '').split('\n').flatMap((l) => {
    const y = /^(\d{4})/.exec(l)?.[1], v = l.slice(4).match(/-?\d+\.\d/g) ?? [];
    return y && v.length === 12 ? v.map((x, k): [string, number] => [`${y}-${String(k + 1).padStart(2, '0')}`, Number(x)]).filter(([, x]) => x > -90) : [];
  });
  return c.length < 24 || s.length < 24 ? null : { calor: c.slice(-24), ios: s.slice(-24) };
}

/** Los gráficos son de 650 × 650: el 0,0 y cuántos píxeles vale 1. */
const CX = 333, CY = 328.8, UNO = 62.5;
const punto = (px: number, py: number) => ({ x: Math.round(((px - CX) / UNO) * 100) / 100, y: Math.round(((CY - py) / UNO) * 100) / 100 });
/** El punto negro grande (hoy) y el violeta (el último del pronóstico, si está). */
export function leerRueda(png: Uint8Array): { hoy: { x: number; y: number }; fin: { x: number; y: number } | null } | null {
  const i = decodePngRgba(png);
  if (!i || i.width !== 650 || i.height !== 650) return null;
  const osc = (x: number, y: number) => { const o = (y * 650 + x) * 4; return 1 - (i.rgba[o] + i.rgba[o + 1] + i.rgba[o + 2]) / 765; };
  // El marco tiene que estar donde siempre: si no, cambió el dibujo y la cuenta no vale.
  let marco = 0;
  for (let k = 100; k < 560; k += 10) marco += Number(osc(83, k) > 0.7) + Number(osc(583, k) > 0.7) + Number(osc(k, 78) > 0.7) + Number(osc(k, 579) > 0.7);
  if (marco < 160) return null;
  let mejor = 0, bx = 0, by = 0, mx = 0, my = 0, mn = 0;
  for (let y = 88; y < 570; y++) for (let x = 93; x < 574; x++) {
    const o = (y * 650 + x) * 4;
    if (i.rgba[o] > 150 && i.rgba[o + 2] > 150 && i.rgba[o + 1] < 60) { mx += x; my += y; mn++; }
    if (osc(x, y) < 0.9) continue;
    let s = 0, n = 0;
    for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (a * a + b * b <= 9) { s += osc(x + a, y + b); n++; }
    if (s / n > mejor) { mejor = s / n; bx = x; by = y; }
  }
  if (mejor < 0.96) return null;
  return { hoy: punto(bx, by), fin: mn >= 5 ? punto(mx / mn, my / mn) : null };
}
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Los dos gráficos salen a la mañana con el dato del día anterior; el pronóstico llega a 15 días. */
export function armarMjo(obs: Bajado, prono: Bajado | null, now: number): { hoy: PuntoMjo; fin: PuntoMjo | null } | null {
  const a = leerRueda(obs.datos), b = prono && leerRueda(prono.datos);
  if (!a || !(now - obs.cambio < 6 * DAY)) return null;
  const dia = obs.cambio - DAY, mismo = b && Math.hypot(a.hoy.x - b.hoy.x, a.hoy.y - b.hoy.y) < 0.12;
  // Los dos tienen que decir lo mismo de hoy. Si uno se actualizó antes, vale solo el de lo medido.
  return { hoy: { dia: iso(dia), ...a.hoy }, fin: mismo && b.fin ? { dia: iso(dia + 15 * DAY), ...b.fin } : null };
}

type Caja<T> = { hasta: number; v: T | null };
/** Se pide cuando alguien abre la pestaña y se guarda: lo diario cada 4 h y lo mensual cada 12. Si falla, queda lo anterior y se prueba en 10 minutos. */
export class Clima {
  private bajar: Bajar;
  private pacifico: () => Promise<Enso | null>;
  private file: TextFile | null;
  private chances: Caja<NonNullable<ClimaResponse['chances']>> = { hasta: 0, v: null };
  private pac: Caja<Pacifico> = { hasta: 0, v: null };
  private aao: Caja<Antartica> = { hasta: 0, v: null };
  private mjo: Caja<Omit<Madden, 'antes'>> = { hasta: 0, v: null };
  private camino: PuntoMjo[] | null = null;
  private pide: Promise<unknown> | null = null;

  constructor(bajar: Bajar, pacifico: () => Promise<Enso | null>, file: TextFile | null) {
    this.bajar = bajar;
    this.pacifico = pacifico;
    this.file = file;
  }
  private async uno<T>(c: Caja<T>, horas: number, now: number, trae: () => Promise<T | null>) {
    if (now < c.hasta) return;
    const v = await trae().catch(() => null);
    c.hasta = now + (v ? horas * HOUR : 10 * 60_000);
    c.v = v ?? c.v;
  }
  private texto = async (u: string) => new TextDecoder().decode((await this.bajar(u)).datos);
  private async traerMjo(now: number) {
    const [a, b] = await Promise.all([this.bajar(CLIMA_URL.mjo), this.bajar(CLIMA_URL.mjoProno).catch(() => null)]), v = armarMjo(a, b, now);
    if (!v) return null;
    if (!this.camino) {
      const g = await Promise.resolve(this.file?.read()).then((t) => (t ? (JSON.parse(t) as PuntoMjo[]) : []), () => []);
      // La primera vez, los 40 días que ya estaban en el gráfico del 24/12/2026.
      this.camino = [...SEMILLA.filter((p) => !g.some((q) => q.dia <= p.dia)), ...g];
    }
    const desde = iso(Date.parse(v.hoy.dia) - CAMINO * DAY);
    if (this.camino.at(-1)?.dia !== v.hoy.dia) {
      this.camino = [...this.camino.filter((p) => p.dia < v.hoy.dia && p.dia > desde), v.hoy];
      await Promise.resolve(this.file?.write(JSON.stringify(this.camino), 'Camino de la MJO')).catch(() => undefined);
    }
    return v;
  }
  private junta(now: number) {
    return Promise.all([
      this.uno(this.chances, 12, now, async () => leerChances(await this.texto(CLIMA_URL.chances))),
      this.uno(this.aao, 4, now, async () => {
        const [m, d, p] = await Promise.all([this.texto(CLIMA_URL.meses), this.texto(CLIMA_URL.dias).catch(() => null), this.texto(CLIMA_URL.prono).catch(() => null)]);
        return armarAao(m, d, p, now);
      }),
      this.uno(this.pac, 12, now, async () => armarPacifico(await this.texto(CLIMA_URL.calor), await this.texto(CLIMA_URL.ios))),
      this.uno(this.mjo, 4, now, () => this.traerMjo(now)),
    ]);
  }
  /** La MJO se mira todos los días aunque nadie abra la pestaña, para que el camino no quede con huecos. */
  start() {
    const va = () => void this.uno(this.mjo, 4, Date.now(), () => this.traerMjo(Date.now()));
    setTimeout(va, 90_000).unref();
    setInterval(va, 6 * HOUR).unref();
  }
  async response(now = Date.now()): Promise<ClimaResponse> {
    this.pide ??= this.junta(now).finally(() => { this.pide = null; });
    if (!this.aao.v || !this.mjo.v || !this.chances.v) await this.pide;
    const m = this.mjo.v;
    return { enso: await this.pacifico().catch(() => null), pacifico: this.pac.v, chances: this.chances.v, aao: this.aao.v, mjo: m && { ...m, antes: (this.camino ?? []).filter((p) => p.dia < m.hoy.dia) } };
  }
}
