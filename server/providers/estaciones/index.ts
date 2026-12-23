/** Estaciones meteorológicas oficiales de la región. Cada fuente va por su lado: si una falla, las otras siguen. */
import { VENCE_MS, type EstacionMeteo, type EstacionesResponse, type FuenteEstaciones } from '../../../shared/estaciones.ts';
import { conDatos, type Bajar } from './comun.ts';
import { Historial } from './historial.ts';
import { InaMeteo } from './ina.ts';
import { METAR_LISTA, METAR_URL, leerMetar, leerNombres } from './metar.ts';
import { Registro } from './registro.ts';
import { resumir } from './resumen.ts';
import { armarTops } from './tops.ts';
import type { PeriodoTop, TopsResponse } from '../../../shared/tops.ts';
import { SMN_365, SMN_HORARIO, SMN_LISTA, SMN_TIEMPO, leer365, leerHorario, leerLista, leerTiempo, textoDelZip, type FichaSmn } from './smn.ts';
import { DMH_EMAS, INUMET_EMAS, leerEmasPy, leerInumet } from './vecinas.ts';

const MIN = 60_000;
const DIA = 24 * 60 * MIN;
type K = 'smn' | 'metar' | 'dmh' | 'inumet' | 'ina';

const utf8 = (b: Uint8Array) => new TextDecoder().decode(b);

/** Distancia aproximada (km); alcanza para saber si dos estaciones son la misma. */
const km = (a: EstacionMeteo, b: EstacionMeteo) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

/**
 * Junta las redes sin repetir:
 * - Aeropuerto con estación del SMN: queda la del SMN, con la lectura más nueva de las dos (el METAR suele salir antes).
 * - Aeropuerto a menos de 3 km de una de INUMET o la DMH con dato de las últimas 2 h: queda la del país.
 * - Una de la Red Hidrológica a menos de 1 km de otra oficial con dato: queda la otra (tiene menos demora).
 */
export function juntar(p: Record<Exclude<K, 'ina'>, EstacionMeteo[]> & { ina?: EstacionMeteo[] }, now: number): EstacionMeteo[] {
  const vigente = (e: EstacionMeteo) => now - Date.parse(e.t) < VENCE_MS && Date.parse(e.t) - now < 30 * MIN && conDatos(e);
  const smn = new Map(p.smn.map((e) => [e.id.slice(4), e]));
  const pais = [...p.dmh, ...p.inumet].filter(vigente);
  const metar: EstacionMeteo[] = [];
  for (const m of p.metar) {
    const s = smn.get(m.id.slice(6));
    if (s) {
      if (vigente(m) && Date.parse(m.t) > Date.parse(s.t)) smn.set(m.id.slice(6), { ...m, id: s.id, nombre: s.nombre, lon: s.lon, lat: s.lat, alt: s.alt });
    } else if (!pais.some((e) => now - Date.parse(e.t) < 120 * MIN && km(e, m) < 3)) metar.push(m);
  }
  const base = [...[...smn.values()], ...pais, ...metar].filter(vigente);
  return [...base, ...(p.ina ?? []).filter((i) => vigente(i) && !base.some((e) => km(e, i) < 1))];
}

/**
 * Termómetros que no pueden estar bien: 15 °C más que la mediana de sus vecinas (a menos de 200 km, al menos 4), o 25 °C
 * menos, con lecturas de la misma hora (±2 h). Para abajo se tolera más: puede ser una estación de montaña o el aire frío de una tormenta. Criterio de Nubento.
 */
export function dudosas(es: EstacionMeteo[]): Set<string> {
  const xs = es.filter((e) => e.temp !== null);
  const out = new Set<string>();
  for (const e of xs) {
    const v = xs.filter((o) => o !== e && Math.abs(Date.parse(o.t) - Date.parse(e.t)) < 2 * 60 * MIN && Math.abs(o.lat - e.lat) < 1.8 && km(o, e) < 200).map((o) => o.temp!).sort((a, b) => a - b);
    if (v.length < 4) continue;
    const d = e.temp! - v[v.length >> 1];
    if (d > 15 || d < -25) out.add(e.id);
  }
  return out;
}

export class Estaciones {
  private malas = new Set<string>();
  private bajar: Bajar;
  private porFuente: Record<K, EstacionMeteo[]> = { smn: [], metar: [], dmh: [], inumet: [], ina: [] };
  readonly fuentes: Record<K, FuenteEstaciones>;
  private listaSmn: { at: number; m: Map<string, FichaSmn> } | null = null;
  private smn365: { at: number; m: ReturnType<typeof leer365> } | null = null;
  private horarioDe = '';
  private registro: Registro;
  private ina: InaMeteo;
  readonly historial: Historial;
  private nombres: { at: number; m: Map<string, string> } | null = null;

  private modelo: (lon: number, lat: number, t: number) => number | null;

  /** `modelo`: temperatura del modelo en un lugar y a una hora, para comparar. */
  constructor(bajar: Bajar, dir: string | null = null, modelo: (lon: number, lat: number, t: number) => number | null = () => null) {
    this.bajar = bajar;
    this.modelo = modelo;
    this.registro = new Registro(dir);
    this.ina = new InaMeteo(bajar);
    this.historial = new Historial({ bajar, registro: this.registro, ina: this.ina, smn365: (id) => this.extremas(id) });
    const f = (id: K, label: string, url: string): FuenteEstaciones => ({ id, label, url, ok: false, lastSuccess: null, error: null, items: 0 });
    this.fuentes = {
      smn: f('smn', 'Argentina · Servicio Meteorológico Nacional (SMN), datos abiertos', 'https://www.smn.gob.ar/descarga-de-datos'),
      metar: f('metar', 'Aeropuertos de la región (METAR), por la NOAA', 'https://aviationweather.gov/data/metar/'),
      dmh: f('dmh', 'Paraguay · Dirección de Meteorología e Hidrología (DMH)', 'https://www.meteorologia.gov.py/emas/'),
      inumet: f('inumet', 'Uruguay · INUMET, con estaciones del INIA', INUMET_EMAS),
      ina: f('ina', 'Argentina · Red Hidrológica Nacional, por el Instituto Nacional del Agua (INA)', 'https://www.ina.gob.ar/alerta/'),
    };
  }

  private async una(k: K, run: () => Promise<EstacionMeteo[]>) {
    const f = this.fuentes[k];
    try {
      this.porFuente[k] = await run();
      f.ok = true;
      f.error = null;
      f.items = this.porFuente[k].length;
      f.lastSuccess = new Date().toISOString();
      this.malas = dudosas(juntar(this.porFuente, Date.now()));
    } catch (e) {
      f.ok = false;
      f.error = (e as Error).message;
    }
  }

  refresh(k: K): Promise<void> {
    return this.una(k, async () => {
      if (k === 'dmh') return leerEmasPy(utf8(await this.bajar(DMH_EMAS)));
      if (k === 'inumet') return leerInumet(utf8(await this.bajar(INUMET_EMAS)));
      if (k === 'ina') return this.ina.refresh();
      if (k === 'smn') {
        const l = await this.lista();
        return leerTiempo(textoDelZip(await this.bajar(SMN_TIEMPO)), l);
      }
      // Los nombres son un agregado: sin ellos se muestra el código del aeropuerto.
      if (!this.nombres || Date.now() - this.nombres.at > 7 * DIA)
        await this.bajar(METAR_LISTA)
          .then((z) => (this.nombres = { at: Date.now(), m: leerNombres(z) }))
          .catch(() => {});
      return leerMetar(await this.bajar(METAR_URL), this.nombres?.m ?? new Map());
    });
  }

  private async lista() {
    if (!this.listaSmn || Date.now() - this.listaSmn.at > 7 * DIA) this.listaSmn = { at: Date.now(), m: leerLista(textoDelZip(await this.bajar(SMN_LISTA))) };
    return this.listaSmn.m;
  }

  /** Máximas y mínimas diarias del SMN de una estación (el archivo trae todas: se baja cuando alguien lo pide). */
  private async extremas(id: string) {
    return (await this.todas365()).get(id) ?? [];
  }
  private async todas365() {
    if (!this.smn365 || Date.now() - this.smn365.at > DIA / 2) this.smn365 = { at: Date.now(), m: leer365(textoDelZip(await this.bajar(SMN_365)), await this.lista()) };
    return this.smn365.m;
  }

  /** Lluvia medida en las últimas 24 h, de las estaciones oficiales que la publican. */
  pluvios(now = Date.now()): { lon: number; lat: number; mm: number }[] {
    return juntar(this.porFuente, now).flatMap((e) => (typeof e.lluvia24 === 'number' && now - Date.parse(e.t) < 4 * 3600_000 ? [{ lon: e.lon, lat: e.lat, mm: e.lluvia24 }] : []));
  }

  /** El archivo horario de ayer del SMN completa lo que se haya perdido (una vez por día, desde la mañana). */
  private async horario() {
    const ar = new Date(Date.now() - 3 * 60 * MIN);
    const hoy = ar.toISOString().slice(0, 10);
    if (this.horarioDe === hoy || (this.horarioDe && ar.getUTCHours() < 8)) return;
    for (const [id, ps] of leerHorario(textoDelZip(await this.bajar(SMN_HORARIO)), await this.lista())) for (const p of ps) this.registro.sumar(id, p);
    this.horarioDe = hoy;
  }

  /** Anota lo que se está mostrando; las de la Red Hidrológica no hace falta: el INA guarda todo. */
  async anotar(now = Date.now()) {
    await this.registro.listo;
    this.registro.anotar(juntar({ ...this.porFuente, ina: [] }, now));
    await this.horario().catch(() => {});
    await this.registro.guardar(now);
  }

  start() {
    setTimeout(() => {
      void this.anotar();
      setInterval(() => void this.anotar(), 10 * MIN).unref();
    }, MIN).unref();
    const cada: Record<K, number> = { smn: 15 * MIN, metar: 10 * MIN, dmh: 10 * MIN, inumet: 20 * MIN, ina: 30 * MIN };
    for (const k of Object.keys(cada) as K[]) {
      const tick = async () => {
        await this.refresh(k);
        // Si falló se vuelve a probar antes, sin insistir de más.
        setTimeout(tick, this.fuentes[k].ok ? cada[k] : 5 * MIN).unref();
      };
      void tick();
    }
  }

  /** Las que tienen dato vigente. Es también lo que miran las notificaciones. */
  oficiales(now = Date.now()): EstacionMeteo[] {
    const es = juntar(this.porFuente, now).map((e) => (this.malas.has(e.id) ? { ...e, temp: null, rocio: null, st: null } : e)).filter(conDatos);
    return es.map((e) => (e.lluvia24 !== undefined || e.lluvia?.que !== 'hora' ? e : { ...e, lluvia24: this.registro.lluvia24(e.id, now) }));
  }

  /** Temperaturas guardadas de una estación desde una hora. */
  temperaturas(id: string, desde: number): [number, number | null][] {
    return this.malas.has(id) ? [] : this.registro.puntos(id, desde).map((p) => [p[0], p[1]]);
  }

  /** También las que dejaron de informar hace poco: se llega a ellas desde un ranking. */
  buscar(id: string, now = Date.now()): EstacionMeteo | null {
    return this.oficiales(now).find((e) => e.id === id) ?? Object.values(this.porFuente).flat().find((e) => e.id === id && now - Date.parse(e.t) < 8 * DIA) ?? null;
  }

  /** Con extremas y acumulados. Se recalcula a lo sumo una vez por minuto. */
  private conResumen: { at: number; es: EstacionMeteo[] } | null = null;
  private paraMapa(now: number): EstacionMeteo[] {
    if (!this.conResumen || Math.abs(now - this.conResumen.at) > MIN)
      this.conResumen = { at: now, es: this.oficiales(now).map((e) => {
        const r = resumir(e.id.startsWith('ina-') ? this.ina.recientes(e.id) : this.registro.puntos(e.id, now - 8 * DIA), now);
        if (this.malas.has(e.id)) delete r.tmax, delete r.tmin, delete r.dt3, delete r.dt24;
        const m = e.temp !== null && e.alt !== null && e.alt < 900 ? this.modelo(e.lon, e.lat, Date.parse(e.t)) : null;
        return { ...e, r, ...(m === null ? {} : { mod: Math.round((e.temp! - m) * 10) / 10 }) };
      }) };
    return this.conResumen.es;
  }

  /** Rankings. Se rehacen cada 5 min y solo si alguien los pide. */
  private topsDe = new Map<PeriodoTop, { at: number; r: Promise<TopsResponse> }>();
  tops(p: PeriodoTop, now = Date.now()): Promise<TopsResponse> | null {
    if (!Object.values(this.fuentes).some((f) => f.lastSuccess)) return null;
    const c = this.topsDe.get(p);
    if (c && now - c.at < 5 * MIN) return c.r;
    const r = (async () => {
      await this.registro.listo;
      // Sin las extremas oficiales igual salen los períodos cortos, con lo medido hora por hora.
      const anual = p === 'ahora' || p === '24h' ? new Map() : await this.todas365().catch((e) => { if (p === '30d' || p === 'anio') throw e; return new Map(); });
      const vivas = this.paraMapa(now), ids = new Set(vivas.map((e) => e.id));
      // Una fuente atrasada no borra lo que ya midió: esas estaciones siguen valiendo para los días que pasaron.
      const otras = p === 'ahora' ? [] : Object.values(this.porFuente).flat().filter((e) => !ids.has(e.id) && now - Date.parse(e.t) < 8 * DIA && !vivas.some((v) => km(v, e) < 3));
      const xs = [...vivas, ...otras].map((e) => ({ e, ps: this.malas.has(e.id) ? [] : e.id.startsWith('ina-') ? this.ina.recientes(e.id) : this.registro.puntos(e.id, now - 8 * DIA) }));
      return armarTops(p, xs, anual, now);
    })();
    this.topsDe.set(p, { at: now, r });
    r.catch(() => this.topsDe.delete(p));
    return r;
  }

  response(now = Date.now()): EstacionesResponse | null {
    const fs = Object.values(this.fuentes);
    if (!fs.some((f) => f.lastSuccess)) return null;
    const generado = fs.map((f) => f.lastSuccess ?? '').sort().at(-1)!;
    return { generado, estaciones: this.paraMapa(now), fuentes: fs };
  }
}
