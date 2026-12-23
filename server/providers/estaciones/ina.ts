/**
 * Red Hidrológica Nacional (estaciones automáticas satelitales), por la API pública "a5" del INA:
 * https://alerta.ina.gob.ar/a5/apiUI. Miden cada hora y llegan con 1 a 2 h de demora. No publican ráfagas.
 */
import { enZona, type EstacionMeteo, type PuntoHist } from '../../../shared/estaciones.ts';
import { conDatos, grados, hpa, hum, r1, temp, val, type Bajar } from './comun.ts';

const BASE = 'https://alerta.ina.gob.ar/a5/obs/puntual';
/** "RHN - SAT" en el catálogo de redes del INA. */
const RED = 27;
const HORA = 3600_000;
const DIA = 24 * HORA;
/** Variables del INA: lluvia, temperatura, viento (km/h), dirección, humedad, presión en la estación. */
const VARS = { mm: 27, temp: 53, viento: 55, dir: 57, hum: 58, presion: 60 } as const;
type Var = keyof typeof VARS;

interface Serie {
  id: number;
  estacion: { id: number; nombre: string; geom: { coordinates: [number, number] } | null; public: boolean; altitud: number | null; red: { id: number } | null };
  procedimiento: { id: number };
  date_range: { timeend: string | null } | null;
}
interface Ficha {
  id: number;
  nombre: string;
  lon: number;
  lat: number;
  alt: number | null;
  series: Partial<Record<Var, number>>;
}
export type ObsIna = Map<number, [number, number][]>;

/** "RMET- Neuquén- Neuquén" → "Neuquén, Neuquén"; "RMA1_VMA - Villa María" → "Villa María". */
export function nombreIna(s: string): string {
  const n = s
    .replace(/^(RMET|RMA\d+_\w+|CIRHBAS|NIV|PN)\s*[-–]\s*(?=\S)/i, (m, p: string) => (p.toUpperCase() === 'PN' ? 'Parque Nacional ' : ''))
    .replace(/^PN\s+/, 'Parque Nacional ')
    .replace(/^MET\s+|\s+MET(-\w+)?$/g, '')
    .replace(/\s*[-–]\s*/g, ', ')
    .replace(/[\s,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return n || s.trim();
}

/** "serie,inicio,fin,valor" por línea. */
export function leerCsv(txt: string): ObsIna {
  const out: ObsIna = new Map();
  for (const l of txt.split('\n')) {
    const c = l.split(',');
    const t = Date.parse(c[2] ?? '');
    if (c.length < 4 || !Number.isFinite(t) || c[3].trim() === '') continue;
    const v = Number(c[3]);
    if (!Number.isFinite(v)) continue;
    const id = Number(c[0]);
    const xs = out.get(id) ?? [];
    xs.push([t, v]);
    out.set(id, xs);
  }
  for (const xs of out.values()) xs.sort((a, b) => a[0] - b[0]);
  return out;
}

const LIMPIO: Record<Var, (x: unknown) => number | null> = {
  mm: (x) => val(x, 0, 200),
  temp,
  viento: (x) => val(x, 0, 250),
  dir: grados,
  hum,
  presion: hpa,
};

export class InaMeteo {
  private bajar: Bajar;
  private fichas = new Map<number, Ficha>();
  private fichasAt = 0;
  private obs: ObsIna = new Map();
  private obsAt = 0;
  /** Lluvia y temperatura: se guardan 7 días (sumas y rankings). */
  private largas = new Set<number>();

  constructor(bajar: Bajar) {
    this.bajar = bajar;
  }

  private async texto(ruta: string) {
    return new TextDecoder().decode(await this.bajar(`${BASE}/${ruta}`));
  }

  private async catalogo(now: number) {
    const out = new Map<number, Ficha>();
    for (const k of Object.keys(VARS) as Var[]) {
      const j = JSON.parse(await this.texto(`series?var_id=${VARS[k]}&format=json`)) as { rows?: Serie[] };
      if (!Array.isArray(j.rows)) throw new Error('El INA no devolvió estaciones');
      for (const s of j.rows) {
        const e = s.estacion;
        const [lon, lat] = e.geom?.coordinates ?? [NaN, NaN];
        // Los índices vienen en hora argentina sin zona. Sin datos hace días: fuera de servicio.
        const fin = Date.parse(`${s.date_range?.timeend?.slice(0, 19)}-03:00`);
        if (s.procedimiento.id !== 1 || !e.public || e.red?.id !== RED || !enZona(lon, lat) || !(now - fin < 3 * DIA)) continue;
        const f = out.get(e.id) ?? { id: e.id, nombre: nombreIna(e.nombre), lon, lat, alt: val(e.altitud, -100, 6000), series: {} };
        f.series[k] = s.id;
        out.set(e.id, f);
      }
    }
    if (!out.size) throw new Error('El INA no devolvió estaciones con datos');
    this.fichas = out;
    this.fichasAt = now;
  }

  async refresh(now = Date.now()): Promise<EstacionMeteo[]> {
    if (now - this.fichasAt > DIA) await this.catalogo(now).catch((e) => { if (!this.fichas.size) throw e; });
    const primera = now - this.obsAt > 6 * HORA;
    const largas: number[] = [];
    const resto: number[] = [];
    for (const f of this.fichas.values()) for (const [k, id] of Object.entries(f.series)) (k === 'mm' || k === 'temp' ? largas : resto).push(id);
    this.largas = new Set(largas);
    // La primera vez, 7 días de lluvia y temperatura (para los acumulados y rankings) y 32 h de lo demás (para comparar con ayer); después alcanza lo último.
    const jobs = [...partes(largas, 100).map((ids) => ({ ids, desde: now - (primera ? 170 : 6) * HORA })), ...partes(resto, 100).map((ids) => ({ ids, desde: now - (primera ? 32 : 5) * HORA }))];
    let bien = 0;
    let err = '';
    // De a 2, para no cargar al INA.
    for (let i = 0; i < jobs.length; i += 2)
      await Promise.all(
        jobs.slice(i, i + 2).map(async ({ ids, desde }) => {
          try {
            const nuevas = await this.pedir(ids, desde, now + HORA);
            for (const id of ids) this.obs.set(id, [...(this.obs.get(id) ?? []).filter((p) => p[0] < desde && now - p[0] < (this.largas.has(id) ? 170 : 32) * HORA), ...(nuevas.get(id) ?? [])]);
            bien++;
          } catch (e) {
            err = (e as Error).message;
          }
        }),
      );
    if (!bien) throw new Error(err || 'El INA no devolvió mediciones');
    if (bien === jobs.length) this.obsAt = now;
    return [...this.fichas.values()].map((f) => this.armar(f, now)).filter((e): e is EstacionMeteo => !!e && conDatos(e));
  }

  private async pedir(ids: number[], a: number, b: number): Promise<ObsIna> {
    return leerCsv(await this.texto(`observaciones?series_id=${ids.join(',')}&timestart=${new Date(a).toISOString()}&timeend=${new Date(b).toISOString()}&format=csvless`));
  }

  private armar(f: Ficha, now: number): EstacionMeteo | null {
    const de = (k: Var) => (this.obs.get(f.series[k] ?? -1) ?? []).filter((p) => p[0] <= now + 10 * 60_000 && LIMPIO[k](p[1]) !== null);
    const t = Math.max(...(Object.keys(VARS) as Var[]).map((k) => de(k).at(-1)?.[0] ?? 0));
    if (!t) return null;
    const v = (k: Var) => {
      const p = de(k).at(-1);
      return p && t - p[0] <= 90 * 60_000 ? LIMPIO[k](p[1]) : null;
    };
    const mm = de('mm');
    const ult = mm.at(-1)?.[0] ?? 0;
    const suma = (h: number, fin: number) => r1(mm.filter((p) => p[0] > fin - h * HORA && p[0] <= fin).reduce((a, p) => a + p[1], 0));
    const vi = v('viento');
    return {
      id: `ina-${f.id}`, red: 'INA', de: 'la Red Hidrológica Nacional', pais: 'AR', nombre: f.nombre, lon: f.lon, lat: f.lat, alt: f.alt,
      t: new Date(t).toISOString(),
      temp: v('temp'), rocio: null, st: null, hum: v('hum'),
      viento: vi === null ? null : Math.round(vi), dir: vi ? v('dir') : null, rafaga: null,
      presion: v('presion'), presionEn: 'est',
      lluvia: mm.length && t - ult <= 90 * 60_000 ? { mm: suma(1, ult), que: 'hora' } : null,
      lluvia24: mm.length ? suma(24, now) : null,
      cielo: null,
    };
  }

  /** Temperatura y lluvia que hay en memoria, sin pedir nada. */
  recientes(id: string): PuntoHist[] {
    const f = this.fichas.get(Number(id.slice(4)));
    const m = new Map<number, PuntoHist>();
    for (const [k, col] of [['temp', 1], ['mm', 5]] as const)
      for (const [t, x] of this.obs.get(f?.series[k] ?? -1) ?? []) {
        const p = m.get(t) ?? [t, null, null, null, null, null, null];
        (p as (number | null)[])[col] = LIMPIO[k](x);
        m.set(t, p);
      }
    return [...m.values()].sort((a, b) => a[0] - b[0]);
  }

  tiene(id: string) {
    return this.fichas.has(Number(id.slice(4)));
  }

  /** Lecturas entre dos fechas; de más de 31 días, solo temperatura, viento y lluvia (el INA tarda). */
  async historial(id: string, dias: number, now = Date.now()): Promise<PuntoHist[]> {
    const f = this.fichas.get(Number(id.slice(4)));
    if (!f) return [];
    const vars: Var[] = dias > 31 ? ['temp', 'viento', 'mm'] : ['temp', 'hum', 'viento', 'mm', 'presion'];
    const tramo = 92 * DIA;
    const jobs: { k: Var; ids: number[]; a: number; b: number }[] = [];
    for (const k of vars) {
      const s = f.series[k];
      if (s) for (let b = now + HORA; b > now - dias * DIA; b -= tramo) jobs.push({ k, ids: [s], a: Math.max(now - dias * DIA, b - tramo), b });
    }
    const filas = new Map<number, PuntoHist>();
    const col: Record<Var, number> = { temp: 1, hum: 2, viento: 3, dir: 0, mm: 5, presion: 6 };
    for (let i = 0; i < jobs.length; i += 4)
      await Promise.all(
        jobs.slice(i, i + 4).map(async (j) => {
          for (const xs of (await this.pedir(j.ids, j.a, j.b)).values())
            for (const [t, x] of xs) {
              const p = filas.get(t) ?? [t, null, null, null, null, null, null];
              (p as (number | null)[])[col[j.k]] = LIMPIO[j.k](x);
              filas.set(t, p);
            }
        }),
      );
    return [...filas.values()].sort((a, b) => a[0] - b[0]);
  }
}

const partes = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
