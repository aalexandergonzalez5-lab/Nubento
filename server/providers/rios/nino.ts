/**
 * El Niño y las crecidas. El estado y los índices son del Centro de Predicción Climática de la NOAA (www.cpc.ncep.noaa.gov, dominio público); las alturas, del
 * INA. Las crecidas de 1982-83, 1997-98 y 2015-16 no cambian: van en crecidas.json, ya resumidas (scripts/calibracion/crecidas.py).
 */
import type { AnioNino, Crecida, Enso, NinoResponse } from '../../../shared/nino.ts';
import { inicioTemporada, PASO, temporada } from '../../../shared/nino.ts';
import type { Fetcher } from '../smn/index.ts';
import HIST from './crecidas.json' with { type: 'json' };

const CPC = 'https://www.cpc.ncep.noaa.gov';
const DATOS = [`${CPC}/data/indices/RONI.ascii.txt`, `${CPC}/data/indices/wksst9120.for`, `${CPC}/products/analysis_monitoring/enso_advisory/ensodisc_Sp.shtml`] as const;
const DAY = 86400_000, HOUR = 3600_000;
const MESES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Trimestres por el mes del medio, de enero a diciembre. */
const TRIM = ['DJF', 'JFM', 'FMA', 'MAM', 'AMJ', 'MJJ', 'JJA', 'JAS', 'ASO', 'SON', 'OND', 'NDJ'];
const TRIM_ES = ['diciembre a febrero', 'enero a marzo', 'febrero a abril', 'marzo a mayo', 'abril a junio', 'mayo a julio', 'junio a agosto', 'julio a septiembre', 'agosto a octubre', 'septiembre a noviembre', 'octubre a diciembre', 'noviembre a enero'];
/** Los más fuertes con crecidas grandes, por el año en que empezaron. */
const FUERTES = [1982, 1997, 2015];

/** «SON 2026 2.15» → [año del mes del medio, mes 0-11, valor]. */
export const leerRoni = (tx: string): [number, number, number][] =>
  [...tx.matchAll(/^\s*([A-Z]{3})\s+(\d{4})\s+(-?\d+(?:\.\d+)?)\s*$/gm)].flatMap((m) => { const k = TRIM.indexOf(m[1]); return k < 0 ? [] : [[Number(m[2]), k, Number(m[3])] as [number, number, number]]; });

/** Semanas: día y anomalía de las cuatro zonas (Niño 1+2, 3, 3.4 y 4). El signo viene pegado: «30.2 3.6», «26.5-0.2». */
export const leerZonas = (tx: string): [string, number[]][] =>
  [...tx.matchAll(/^\s*(\d\d)([A-Z]{3})(\d{4})((?:\s+\d+\.\d\s*-?\d+\.\d){4})\s*$/gm)].flatMap((m) => {
    const k = MESES.indexOf(m[2]);
    return k < 0 ? [] : [[`${m[3]}-${String(k + 1).padStart(2, '0')}-${m[1]}`, [...m[4].matchAll(/(\d+\.\d)\s*(-?\d+\.\d)/g)].map((v) => Number(v[2]))] as [string, number[]]];
  });
/** Solo la zona 3.4, la que se usa para decir si hay Niño. */
export const leerSemanas = (tx: string): [string, number][] => leerZonas(tx).map(([d, v]) => [d, v[2]]);

const ENT: Record<string, string> = { ntilde: 'ñ', Ntilde: 'Ñ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', uuml: 'ü', nbsp: ' ', deg: '°', amp: '&' };
/** Las estaciones del año, dichas para acá: la primavera del hemisferio norte es nuestro otoño. */
const ACA: Record<string, string> = { 'la primavera': 'nuestro otoño', 'el verano': 'nuestro invierno', 'el otoño': 'nuestra primavera', 'el invierno': 'nuestro verano' };
const aca = (t: string) => t.replace(/(la primavera|el verano|el otoño|el invierno) del hemisferio norte/gi, (_, x: string) => ACA[x.toLowerCase()]);
/** Informe mensual en español: estado, frase y fecha. null si cambió el formato: no se inventa nada. */
export function leerInforme(html: string): Pick<Enso, 'que' | 'estado' | 'dice' | 'fecha'> | null {
  const t = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&(\w+);/g, (m, n) => ENT[n] ?? m).replace(/\s+/g, ' ');
  const e = /Sistema de alerta del ENSO\s*:\s*(.{4,60}?)\s*Sinopsis\s*:\s*(.{20,500}?\.)(?=\s+[A-ZÁÉÍÓÚÑ])/.exec(t), f = /(\d{1,2} de \p{L}+ de \d{4})\s+Estatus/u.exec(t);
  if (!e || !f || /[<>]/.test(e[1] + e[2])) return null;
  return { estado: e[1], dice: aca(e[2].replace(/\s*\(manteni[^)]*\)/, '')), fecha: f[1], que: /Ni[ñn]o/i.test(e[1]) ? 'El Niño' : /Ni[ñn]a/i.test(e[1]) ? 'La Niña' : null };
}

export function armarEnso(roni: string, semanas: string, informe: string, now: number): Enso | null {
  const r = leerRoni(roni), s = leerSemanas(semanas), i = leerInforme(informe);
  if (!i || r.length < 100 || s.length < 60) return null;
  const de = new Map(r.map(([y, m, v]) => [`${y}-${m}`, v])), y0 = Number(inicioTemporada(now).slice(0, 4)), u = r.at(-1)!;
  const anios = [...new Set([...FUERTES, y0])].map((y): AnioNino => ({ n: temporada(`${y}-07-01`), x: Array.from({ length: 12 }, (_, k) => de.get(`${k < 6 ? y : y + 1}-${(k + 6) % 12}`) ?? null) }));
  return { ...i, indice: { v: u[2], trimestre: `${TRIM_ES[u[1]]} de ${u[0]}` }, semanas: s.slice(-53), zonas: leerZonas(semanas).at(-1)![1], anios };
}

/** Alturas sueltas → la crecida de la temporada, de a 3 días. */
export function armarCrecida(obs: [number, number][], inicio: string): Crecida | null {
  const t0 = Date.parse(`${inicio}T00:00:00-03:00`), x: (number | null)[] = [];
  let max: [number, number] | null = null;
  for (const [t, v] of obs) {
    const k = Math.floor((t - t0) / (PASO * DAY));
    if (k < 0 || k > 151) continue;
    while (x.length <= k) x.push(null);
    x[k] = Math.max(x[k] ?? -99, v);
    if (!max || v > max[1]) max = [t, v];
  }
  return max && { n: temporada(inicio), max: max[1], dia: new Date(max[0] - 3 * HOUR).toISOString().slice(0, 10), x };
}

/** Se pide recién cuando alguien abre la pantalla: la NOAA cada 12 h y el INA cada 6. Si algo falla, queda lo anterior y se prueba de nuevo en 10 minutos. */
export class Nino {
  private fetcher: Fetcher;
  private diario: (id: string, desde: number, now: number) => Promise<[number, number][]>;
  private enso: { hasta: number; v: Enso | null } = { hasta: 0, v: null };
  private hoy = new Map<string, { hasta: number; v: Crecida | null }>();
  private pide: Promise<void> | null = null;

  constructor(fetcher: Fetcher, diario: Nino['diario']) {
    this.fetcher = fetcher;
    this.diario = diario;
  }

  private serie: { hasta: number; v: [number, number, number][] | null } = { hasta: 0, v: null };
  /** El índice de todos los trimestres desde 1950. */
  async roni(now = Date.now()): Promise<[number, number, number][] | null> {
    if (now >= this.serie.hasta) {
      const v = await this.fetcher(DATOS[0]).then(leerRoni, () => null);
      this.serie = { hasta: now + (v?.length ? 24 * HOUR : HOUR / 6), v: v?.length ? v : this.serie.v };
    }
    return this.serie.v;
  }
  private pideEnso: Promise<void> | null = null;
  /** Solo el Pacífico, sin esperar a los ríos (también lo usa la pestaña Climatología). */
  async pacifico(now = Date.now()): Promise<Enso | null> {
    if (now >= this.enso.hasta)
      this.pideEnso ??= Promise.all(DATOS.map((u) => this.fetcher(u))).then(([a, b, c]) => armarEnso(a, b, c, now), () => null).then((v) => { this.enso = { hasta: now + (v ? 12 * HOUR : 10 * 60_000), v: v ?? this.enso.v }; }).finally(() => { this.pideEnso = null; });
    if (!this.enso.v) await this.pideEnso;
    return this.enso.v;
  }

  private async junta(now: number) {
    const inicio = inicioTemporada(now), desde = Date.parse(`${inicio}T00:00:00-03:00`);
    const jobs: Promise<unknown>[] = [this.pacifico(now)];
    // De a dos: el INA es un servicio público y estas consultas son largas.
    const faltan = Object.keys(HIST).filter((id) => now >= (this.hoy.get(id)?.hasta ?? 0));
    const uno = async () => { for (let id = faltan.shift(); id; id = faltan.shift()) { const v = await this.diario(id, desde, now).then((o) => armarCrecida(o, inicio), () => null), a = this.hoy.get(id)?.v ?? null; this.hoy.set(id, { hasta: now + (v ? 6 * HOUR : 10 * 60_000), v: v ?? (a?.n === temporada(inicio) ? a : null) }); } };
    jobs.push(uno(), uno());
    await Promise.all(jobs);
  }

  async response(now = Date.now()): Promise<NinoResponse> {
    this.pide ??= this.junta(now).finally(() => { this.pide = null; });
    // Con algo para mostrar no se espera a lo nuevo.
    if (!this.enso.v && !this.hoy.size) await this.pide;
    return { enso: this.enso.v, puertos: Object.entries(HIST as Record<string, Crecida[]>).map(([id, hist]) => ({ id, hist, ahora: this.hoy.get(id)?.v ?? null })) };
  }
}
