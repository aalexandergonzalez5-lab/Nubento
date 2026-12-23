/**
 * INA (Instituto Nacional del Agua, Sistema de Información y Alerta Hidrológico): API pública "a5",
 * https://alerta.ina.gob.ar/a5/apiUI. Trae las escalas de Prefectura, la Red Hidrológica Nacional, los mareógrafos y
 * el pronóstico de altura del INA. Las horas de los índices (date_range) vienen en hora argentina sin zona; las de las
 * mediciones, en UTC.
 */
import { estadoDe, type CurvaRio, type EstacionRio, type PronosticoRio } from '../../../shared/rios.ts';
import type { Fetcher } from '../smn/index.ts';

const BASE = 'https://alerta.ina.gob.ar/a5';
/** "escalas Prefectura Nacional" en el catálogo de redes del INA. */
const RED_PREFECTURA = 10;
const DAY = 86400_000;
const HOUR = 3600_000;

interface Estacion {
  id: number;
  nombre: string;
  geom: { coordinates: [number, number] } | null;
  rio: string | null;
  pais: string | null;
  nivel_alerta: number | null;
  nivel_evacuacion: number | null;
  public: boolean;
  red: { id: number; nombre: string } | null;
}
export interface SerieIna {
  id: number;
  estacion: Estacion;
  procedimiento: { id: number };
  date_range: { timeend: string | null } | null;
  pronosticos: { series_id: number; cal_id: number; end_date: string; public: boolean; cal_grupo_id: number | null }[] | null;
}
interface Obs {
  series_id: number;
  timestart: string;
  valor: number | null;
}

/** Los nombres de río del INA vienen en clave ("PARANAMED"). */
const RIOS: Record<string, string> = {
  IGUAZU: 'Iguazú', PARANAMED: 'Paraná', PARANAINF: 'Paraná', BARRANQUERAS: 'Riacho Barranqueras', SANJAVIER: 'San Javier', VICTORIA: 'Riacho Victoria',
  BARADERO: 'Baradero', PARANADELASPALMAS: 'Paraná de las Palmas', LATINTA: 'Delta del Paraná', CANALGAFOTRE: 'Delta del Paraná', PARANAIBICUY: 'Paraná Ibicuy',
  GUALEGUAY: 'Gualeguay', GUALEGUAYCHU: 'Gualeguaychú', RIODELAPLATA: 'Río de la Plata', PARANAGUAZU: 'Paraná Guazú', LUJAN: 'Luján', CHANA: 'Chaná', PARAGUAY: 'Paraguay',
  URUGUAY: 'Uruguay', SALADOSANTAFE: 'Salado (Santa Fe)', 'Salado Santafesino': 'Salado (Santa Fe)',
};

/** "Paraná - Corrientes" (red automática) → río y lugar. */
export function nombreRio(nombre: string, rio: string | null): { nombre: string; rio: string } {
  const r = (rio ?? '').trim();
  const cut = /^(.+?)\s+-\s+(.+)$/.exec(nombre);
  // Mareógrafos sin río cargado.
  if (!r && (nombre === 'La Plata' || nombre === 'Oyarvide')) return { rio: 'Río de la Plata', nombre };
  const pegado = !r && !/^EML/.test(nombre) ? /^(.+?)\s*-\s*(.+)$/.exec(nombre) : null;
  if (pegado) return { rio: pegado[1].replace(/^Aº\s*/, 'Arroyo ').replace(/^Lag\.\s*/, 'Laguna ').replace(/^Can\.\s*/, 'Canal ').replace(/^Sis\.\s*/, 'Sistema '), nombre: pegado[2].replace(/^Pto\.\s*/, 'Puerto ') };
  if (cut && r && cut[1].toLowerCase().startsWith(r.toLowerCase().slice(0, 6))) return { rio: r, nombre: cut[2] };
  return { rio: RIOS[r] ?? r, nombre };
}

/** "ESTANCIA TAPENAGA" → "Estancia Tapenaga" (solo si viene todo en mayúsculas). */
export const prolijo = (n: string) =>
  n.length > 4 && n === n.toUpperCase() ? n.toLowerCase().replace(/\p{L}+/gu, (w, i: number) => (i && /^(de|del|la|las|los|el|y)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))) : n;

/** Hora argentina sin zona → ms. */
const arMs = (s: string | null | undefined) => (s ? Date.parse(/Z|[+-]\d\d:\d\d$/.test(s) ? s : `${s}-03:00`) : NaN);

const esCentral = (q: string) => q === 'main' || q === 'medio';
const esBajo = (q: string) => q === 'inferior' || q === 'p05' || q === 'p01' || q === 'error_band_01';
const esAlto = (q: string) => q === 'superior' || q === 'p95' || q === 'p99' || q === 'error_band_99';

export type Punto = [number, number, number, number];

/** Corrida del INA → puntos [ms, central, mínimo, máximo] por serie, ordenados. */
export function leerCorrida(j: { series?: { series_id: number; pronosticos: { timestart: string; valor: number; qualifier: string }[] }[] }): Map<number, Punto[]> {
  const out = new Map<number, Punto[]>();
  for (const s of j.series ?? []) {
    const m = new Map<number, Punto>();
    for (const p of s.pronosticos ?? []) {
      const t = Date.parse(p.timestart);
      if (!Number.isFinite(t) || !Number.isFinite(p.valor)) continue;
      const q = m.get(t) ?? [t, NaN, NaN, NaN];
      if (esCentral(p.qualifier)) q[1] = p.valor;
      else if (esBajo(p.qualifier)) q[2] = p.valor;
      else if (esAlto(p.qualifier)) q[3] = p.valor;
      m.set(t, q);
    }
    const pts = [...m.values()].filter((q) => Number.isFinite(q[1])).sort((a, b) => a[0] - b[0]);
    for (const q of pts) {
      if (!Number.isFinite(q[2])) q[2] = q[1];
      if (!Number.isFinite(q[3])) q[3] = q[1];
    }
    if (pts.length) out.set(s.series_id, pts);
  }
  return out;
}

export function resumirPronostico(pts: Punto[], emitido: string, h: number | null, alerta: number | null, now: number): PronosticoRio | undefined {
  const fut = pts.filter((p) => p[0] > now);
  if (!fut.length) return undefined;
  const top = fut.reduce((a, b) => (b[1] > a[1] ? b : a));
  const cruza = alerta !== null && h !== null && h < alerta ? fut.find((p) => p[1] >= alerta) : undefined;
  return { max: top[1], t: new Date(top[0]).toISOString(), emitido, alerta: cruza ? new Date(cruza[0]).toISOString() : null };
}

/** Cambio contra 24 h antes: la medición más cercana a esa hora, con ±3 h de margen. */
export const cambio24 = (obs: [number, number][]) => cambio(obs, 24, 3);

/** Cambio contra `horas` antes, con ese margen (horas). */
export function cambio(obs: [number, number][], horas: number, margen: number): number | null {
  const last = obs.at(-1);
  if (!last) return null;
  const lejos = (o: [number, number]) => Math.abs(o[0] - (last[0] - horas * HOUR));
  const best = obs.reduce((a, o) => (lejos(o) < lejos(a) ? o : a));
  return lejos(best) <= margen * HOUR ? last[1] - best[1] : null;
}

/** El sensor salta y vuelve (o cae más de 2 m en 3 h): un río no hace eso. El cambio de ese día no se da. */
export function salta(mini: (number | null)[]): boolean {
  const xs = mini.filter((x): x is number => x !== null);
  const ds = xs.slice(1).map((x, i) => x - xs[i]);
  return ds.some((d, i) => d < -2 || (Math.abs(d) > 1 && i + 1 < ds.length && Math.sign(ds[i + 1]) !== Math.sign(d) && Math.abs(ds[i + 1]) > 0.7 * Math.abs(d)));
}

/** Altura cada 3 h de las últimas 24; null donde no hay medición a menos de 1,5 h. */
export function cada3(obs: [number, number][]): (number | null)[] {
  const t = obs.at(-1)![0];
  return Array.from({ length: 9 }, (_, i) => {
    const q = t - (8 - i) * 3 * HOUR, b = obs.reduce((a, o) => (Math.abs(o[0] - q) < Math.abs(a[0] - q) ? o : a));
    return Math.abs(b[0] - q) <= 1.5 * HOUR ? Math.round(b[1] * 100) / 100 : null;
  });
}

const chunk = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));
/** Más que esto no es una altura de río sobre su escala (son cotas sobre el mar o errores). */
const H_MAX = 60;

export class Ina {
  private fetcher: Fetcher;
  private series: SerieIna[] = [];
  private seriesAt = 0;
  private obs = new Map<number, [number, number][]>();
  private obsAt = 0;
  private prono = new Map<number, { pts: Punto[]; emitido: string }>();
  private pronoAt = 0;

  constructor(fetcher: Fetcher) {
    this.fetcher = fetcher;
  }

  private async json<T>(path: string): Promise<T> {
    return JSON.parse(await this.fetcher(`${BASE}/${path}`)) as T;
  }

  private vivas(now: number): SerieIna[] {
    return this.series.filter((s) => s.procedimiento.id === 1 && s.estacion.public && s.estacion.geom && now - arMs(s.date_range?.timeend) < 3 * DAY);
  }

  async refresh(now = Date.now()): Promise<void> {
    if (now - this.seriesAt > HOUR || !this.series.length) {
      const j = await this.json<{ rows: SerieIna[] }>('obs/puntual/series?var_id=2&format=json');
      if (!Array.isArray(j.rows) || !j.rows.length) throw new Error('El INA no devolvió estaciones');
      this.series = j.rows;
      this.seriesAt = now;
    }
    const vivas = this.vivas(now);
    // Las escalas de Prefectura se cargan una vez por día con la fecha del día: hay que mirar más atrás.
    const lentas = vivas.filter((s) => s.estacion.red?.id === RED_PREFECTURA).map((s) => s.id);
    const auto = vivas.filter((s) => s.estacion.red?.id !== RED_PREFECTURA).map((s) => s.id);
    const primera = !this.obs.size;
    const jobs = [
      ...chunk(lentas, 50).map((ids) => ({ ids, desde: now - 3 * DAY })),
      ...chunk(auto, 60).map((ids) => ({ ids, desde: primera || now - this.obsAt > 6 * HOUR ? now - 28 * HOUR : now - 6 * HOUR })),
    ];
    let bien = 0;
    let err = '';
    for (let i = 0; i < jobs.length; i += 2)
      await Promise.all(
        jobs.slice(i, i + 2).map(async ({ ids, desde }) => {
          try {
            const rows = await this.json<Obs[]>(`obs/puntual/observaciones?series_id=${ids.join(',')}&timestart=${new Date(desde).toISOString()}&timeend=${new Date(now + HOUR).toISOString()}&format=json`);
            this.merge(rows, desde, now);
            bien++;
          } catch (e) {
            err = (e as Error).message;
          }
        }),
      );
    if (!bien && jobs.length) throw new Error(err || 'El INA no devolvió mediciones');
    this.obsAt = now;
    if (now - this.pronoAt > 3 * HOUR) await this.refreshProno(vivas, now);
  }

  private merge(rows: Obs[], desde: number, now: number) {
    const nuevas = new Map<number, [number, number][]>();
    for (const o of rows) {
      const t = Date.parse(o.timestart);
      if (o.valor === null || !Number.isFinite(o.valor) || Math.abs(o.valor) > H_MAX || !Number.isFinite(t) || t > now + HOUR) continue;
      (nuevas.get(o.series_id) ?? nuevas.set(o.series_id, []).get(o.series_id)!).push([t, o.valor]);
    }
    for (const [id, xs] of nuevas) {
      const prev = (this.obs.get(id) ?? []).filter((x) => x[0] < desde && x[0] > now - 3 * DAY);
      this.obs.set(id, [...prev, ...xs.sort((a, b) => a[0] - b[0])]);
    }
  }

  private async refreshProno(vivas: SerieIna[], now: number) {
    // Una sola corrida por estación: la del grupo principal del INA si hay varias.
    const pick = new Map<number, { serie: number; cal: number }>();
    for (const s of vivas) {
      const ps = (s.pronosticos ?? []).filter((p) => p.public && arMs(p.end_date) > now);
      const p = ps.find((x) => x.cal_grupo_id === 1) ?? ps[0];
      if (p) pick.set(s.id, { serie: p.series_id, cal: p.cal_id });
    }
    const cals = [...new Set([...pick.values()].map((p) => p.cal))];
    for (const cal of cals) {
      try {
        const j = await this.json<{ forecast_date: string } & Parameters<typeof leerCorrida>[0]>(`sim/calibrados/${cal}/corridas/last?format=json&includeProno=true`);
        const runs = leerCorrida(j);
        for (const [id, p] of pick) {
          const pts = p.cal === cal ? runs.get(p.serie) : undefined;
          if (pts) this.prono.set(id, { pts, emitido: j.forecast_date });
        }
      } catch {
        /* sin pronóstico esta vez: queda el anterior mientras tenga horas por delante */
      }
    }
    this.pronoAt = now;
  }

  estaciones(now = Date.now()): EstacionRio[] {
    const out: EstacionRio[] = [];
    const auto = new Set<string>();
    for (const s of this.vivas(now)) {
      const obs = this.obs.get(s.id);
      const last = obs?.at(-1);
      if (!obs || !last || now - last[0] > 3 * DAY) continue;
      const e = s.estacion;
      const alerta = e.nivel_alerta, evac = e.nivel_evacuacion;
      const pr = this.prono.get(s.id);
      if (e.red?.id !== RED_PREFECTURA) auto.add(`ina-${s.id}`);
      const diaria = (t: number) => t % DAY === 3 * HOUR;
      const d3 = cambio(obs, 3, 1), mini = cada3(obs), roto = salta(mini);
      out.push({
        id: `ina-${s.id}`,
        fuente: 'INA',
        pais: /urug/i.test(e.pais ?? '') ? 'UY' : 'AR',
        ...nombreRio(prolijo(e.nombre.trim()), e.rio),
        lon: e.geom!.coordinates[0],
        lat: e.geom!.coordinates[1],
        h: last[1],
        t: new Date(last[0]).toISOString(),
        dia: diaria(last[0]) && obs.slice(-3).every((o) => diaria(o[0])),
        d24: roto ? null : cambio24(obs),
        ...(d3 !== null && !roto ? { d3: Math.round(d3 * 100) / 100 } : {}),
        ...(mini.filter((x) => x !== null).length >= 6 && !roto ? { mini } : {}),
        alerta,
        evac,
        estado: estadoDe(last[1], alerta, evac),
        pr: pr && resumirPronostico(pr.pts, pr.emitido, last[1], alerta, now),
      });
    }
    return sinRepetidas(out, auto);
  }

  /** Curva de los últimos días y el pronóstico de una estación. */
  /** Todas las alturas de una estación desde una fecha: [ms, m]. */
  async desde(id: string, desde: number, now = Date.now()): Promise<[number, number][]> {
    const n = Number(/^ina-(\d+)$/.exec(id)?.[1]);
    if (!n) return [];
    const rows = await this.json<Obs[]>(`obs/puntual/observaciones?series_id=${n}&timestart=${new Date(desde).toISOString()}&timeend=${new Date(now + HOUR).toISOString()}&format=json`);
    return rows.filter((o) => o.valor !== null && Math.abs(o.valor) <= H_MAX).map((o): [number, number] => [Date.parse(o.timestart), o.valor!]).sort((a, b) => a[0] - b[0]);
  }

  async curva(id: string, now = Date.now(), dias = 10): Promise<CurvaRio | null> {
    const n = Number(/^ina-(\d+)$/.exec(id)?.[1]);
    const s = this.vivas(now).find((x) => x.id === n);
    if (!s) return null;
    const rows = await this.json<Obs[]>(`obs/puntual/observaciones?series_id=${n}&timestart=${new Date(now - dias * DAY).toISOString()}&timeend=${new Date(now + HOUR).toISOString()}&format=json`);
    const med = rows
      .filter((o) => o.valor !== null && Math.abs(o.valor) <= H_MAX)
      .map((o): [number, number] => [Date.parse(o.timestart), o.valor!])
      .sort((a, b) => a[0] - b[0]);
    const { nivel_alerta: al, nivel_evacuacion: ev } = s.estacion;
    return {
      id,
      medido: ralear(med, 300),
      previsto: ralear((this.prono.get(n)?.pts ?? []).filter((p) => p[0] > now), 160),
      niveles: [...(al !== null ? [{ nombre: 'Alerta', h: al, estado: 2 as const }] : []), ...(ev !== null ? [{ nombre: 'Evacuación', h: ev, estado: 3 as const }] : [])],
      h: med.at(-1)?.[1] ?? null,
      t: med.length ? new Date(med.at(-1)![0]).toISOString() : null,
    };
  }
}

/** Deja como mucho `n` puntos, siempre con el último y con el máximo de cada tramo (no se pierde un pico). */
export function ralear<T extends [number, number, ...number[]]>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  const paso = xs.length / n;
  const out: T[] = [];
  for (let i = 0; i < n; i++) {
    const tramo = xs.slice(Math.floor(i * paso), Math.max(Math.floor(i * paso) + 1, Math.floor((i + 1) * paso)));
    out.push(tramo.reduce((a, b) => (b[1] > a[1] ? b : a)));
  }
  if (out.at(-1) !== xs.at(-1)) out.push(xs.at(-1)!);
  return out;
}

/**
 * La red automática repite puertos de Prefectura: se saca la automática si hay otra a menos de ~3 km en el mismo río, o
 * con el mismo nombre a menos de ~15 km. Las de Prefectura quedan todas (San Fernando y Tigre están muy cerca).
 */
export function sinRepetidas(xs: EstacionRio[], auto: Set<string>): EstacionRio[] {
  const repite = (a: EstacionRio, b: EstacionRio) => {
    if (a.rio.slice(0, 5) !== b.rio.slice(0, 5)) return false;
    const g = Math.hypot(a.lat! - b.lat!, (a.lon! - b.lon!) * 0.88);
    return g < 0.027 || (g < 0.135 && a.nombre === b.nombre);
  };
  const out = xs.filter((e) => !auto.has(e.id));
  for (const e of xs) if (auto.has(e.id) && !out.some((o) => repite(o, e))) out.push(e);
  return out;
}
