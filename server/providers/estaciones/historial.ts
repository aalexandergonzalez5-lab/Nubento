/** Historial de una estación: junta lo que publica su fuente con lo que fue guardando Nubento (registro.ts). */
import { humedadDe, type DiaHist, type EstacionMeteo, type Extremo, type HistorialEstacion, type Periodo, type PuntoHist } from '../../../shared/estaciones.ts';
import { KT, hpa, temp, val, type Bajar } from './comun.ts';
import type { InaMeteo } from './ina.ts';
import { diaDe, porDia, type Registro } from './registro.ts';
import type { Wunderground } from './wu.ts';

const MIN = 60_000;
const DIA = 24 * 60 * MIN;
/** La NOAA entrega hasta 400 informes por pedido: ~15 días de un aeropuerto que informa cada hora. */
export const metarUrl = (oaci: string, horas: number) => `https://aviationweather.gov/api/data/metar?ids=${oaci}&hours=${horas}&format=json`;

export function leerMetarJson(txt: string): PuntoHist[] {
  if (!txt.trim()) return [];
  const xs = JSON.parse(txt) as Record<string, unknown>[];
  if (!Array.isArray(xs)) return [];
  const out = new Map<number, PuntoHist>();
  for (const o of xs) {
    const t = Number(o.obsTime) * 1000;
    if (!Number.isFinite(t) || t <= 0) continue;
    const te = temp(o.temp);
    const td = temp(o.dewp);
    const v = val(o.wspd, 0, 150);
    const g = val(o.wgst, 1, 200);
    out.set(t, [t, te, te !== null && td !== null ? humedadDe(te, td) : null, v === null ? null : Math.round(v * KT), g === null ? null : Math.round(g * KT), null, hpa(o.altim)]);
  }
  return [...out.values()].sort((a, b) => a[0] - b[0]);
}

/** Lecturas de dos fuentes de la misma estación; si coinciden (±10 min) se completan con lo que trae cada una. */
export function mezclar(a: PuntoHist[], b: PuntoHist[]): PuntoHist[] {
  const xs = [...a, ...b].sort((p, q) => p[0] - q[0]);
  const out: PuntoHist[] = [];
  for (const p of xs) {
    const u = out.at(-1);
    if (u && p[0] - u[0] < 10 * MIN) for (let i = 1; i < 7; i++) (u as (number | null)[])[i] ??= p[i];
    else out.push([...p]);
  }
  return out;
}

const OFICIAL: Record<string, string> = {
  SMN: 'SMN, datos abiertos',
  METAR: 'informes METAR, por la NOAA',
  DMH: 'DMH de Paraguay',
  INUMET: 'INUMET',
  INA: 'Red Hidrológica Nacional, por el INA',
};

export interface PartesHistorial {
  bajar: Bajar;
  registro: Registro;
  ina: InaMeteo;
  wu: Wunderground | null;
  /** Extremas diarias del SMN (365 días). */
  smn365(id: string): Promise<[string, number | null, number | null][]>;
}

export class Historial {
  private p: PartesHistorial;
  private cache = new Map<string, { at: number; v: HistorialEstacion }>();
  private enCurso = new Map<string, Promise<HistorialEstacion>>();
  constructor(p: PartesHistorial) {
    this.p = p;
  }

  get(e: EstacionMeteo, dias: Periodo, now = Date.now()): Promise<HistorialEstacion> {
    const k = `${e.id}:${dias}`;
    const c = this.cache.get(k);
    if (c && now - c.at < (dias > 30 ? 6 * 60 : 10) * MIN) return Promise.resolve(c.v);
    let r = this.enCurso.get(k);
    if (!r) {
      r = this.armar(e, dias, now)
        .then((v) => {
          this.cache.set(k, { at: now, v });
          if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value!);
          return v;
        })
        .finally(() => this.enCurso.delete(k));
      this.enCurso.set(k, r);
    }
    return r;
  }

  private async armar(e: EstacionMeteo, dias: Periodo, now: number): Promise<HistorialEstacion> {
    const hoy = diaDe(now);
    const desde = now - dias * DIA;
    const primerDia = diaDe(desde + DIA);
    const { registro, ina, wu, bajar } = this.p;
    let puntos: PuntoHist[] = [];
    let lista: DiaHist[] = [];
    let ext: DiaHist[] | null = null;
    let periodos: Periodo[] = [1, 7, 30, 365];
    let fuente = OFICIAL[e.id.startsWith('smn-') ? 'SMN' : e.red] ?? '';

    if (e.red === 'WU') {
      periodos = [1, 7, 30];
      fuente = 'Weather Underground (estación particular)';
      if (!wu) throw new Error('Weather Underground no está disponible');
      const h = await wu.historial(e.id.slice(3), dias > 7 ? 30 : 7, now);
      puntos = h.puntos;
      lista = h.dias;
      // Las extremas de adentro de cada hora: más finas que el promedio que se dibuja.
      ext = dias > 7 ? null : h.finos.filter((x) => Number(x.d) >= desde);
    } else if (e.id.startsWith('ina-')) {
      puntos = await ina.historial(e.id, dias, now);
      lista = porDia(puntos, hoy);
    } else {
      await registro.listo;
      const oaci = /^(?:smn|metar)-(\w{4})$/.exec(e.id)?.[1];
      let falla: Error | null = null;
      const metar = oaci
        ? await bajar(metarUrl(oaci, dias <= 7 ? 168 : 360)).then((b) => leerMetarJson(new TextDecoder().decode(b))).catch((x: Error) => ((falla = x), []))
        : [];
      puntos = mezclar(metar, registro.puntos(e.id, desde));
      if (!puntos.length && falla) throw falla;
      if (metar.length && e.id.startsWith('smn-')) fuente += ', e informes METAR por la NOAA';
      const m = new Map(registro.diasDe(e.id).map((x) => [x.d, x]));
      // El primer día del METAR puede venir cortado: si ya estaba guardado, vale el guardado.
      const cortado = puntos.length ? diaDe(puntos[0][0]) : '';
      for (const x of porDia(puntos, hoy)) if (x.d !== cortado || !m.has(x.d)) m.set(x.d, x);
      if (e.id.startsWith('smn-') && dias > 7)
        for (const [d, max, min] of await this.p.smn365(e.id).catch(() => [])) m.set(d, { ...(m.get(d) ?? { d, viento: null, rafaga: null, mm: null, max: null, min: null }), ...(max !== null ? { max } : {}), ...(min !== null ? { min } : {}) });
      lista = [...m.values()].sort((a, b) => a.d.localeCompare(b.d));
      // Un año solo si hay con qué: las extremas del SMN o lo guardado.
      if (!e.id.startsWith('smn-') && !(lista.length && lista[0].d < diaDe(now - 32 * DIA))) periodos = [1, 7, 30];
    }

    puntos = puntos.filter((p) => p[0] >= desde && p[0] <= now + 10 * MIN);
    lista = lista.filter((x) => x.d >= primerDia && x.d <= hoy && (x.max ?? x.min ?? x.viento ?? x.rafaga ?? x.mm) !== null);
    const largo = dias > 7;
    const conViento = largo ? lista.findIndex((x) => x.viento !== null || x.rafaga !== null) : 0;
    return {
      id: e.id,
      dias,
      puntos: largo ? [] : puntos,
      porDia: lista,
      extremos: largo ? extremosDias(lista) : ext ? { ...extremosDias(ext, true), mm: suma(puntos.map((p) => p[5])) } : extremosPuntos(puntos),
      desde: largo ? (lista[0] ? Date.parse(`${lista[0].d}T00:00:00-03:00`) : null) : (puntos[0]?.[0] ?? null),
      vientoDesde: conViento > 3 ? lista[conViento].d : null,
      periodos,
      fuente,
    };
  }
}

const suma = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) * 10) / 10 : null;
};
const gana = (xs: [number | null, number | string][], menor = false): Extremo =>
  xs.reduce<Extremo>((a, [v, t]) => (v !== null && (!a || (menor ? v < a[0] : v > a[0])) ? [v, t] : a), null);

/** `horas`: la clave de cada fila es una hora (ms) y no un día. */
function extremosDias(xs: DiaHist[], horas = false): HistorialEstacion['extremos'] {
  const de = (k: 'max' | 'min' | 'viento' | 'rafaga') => gana(xs.map((x) => [x[k], horas ? Number(x.d) : x.d]), k === 'min');
  return { max: de('max'), min: de('min'), viento: de('viento'), rafaga: de('rafaga'), mm: suma(xs.map((x) => x.mm)) };
}
function extremosPuntos(ps: PuntoHist[]): HistorialEstacion['extremos'] {
  const de = (i: number, menor = false) => gana(ps.map((p) => [p[i] as number | null, p[0]]), menor);
  return { max: de(1), min: de(1, true), viento: de(3), rafaga: de(4), mm: suma(ps.map((p) => p[5])) };
}
