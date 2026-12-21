/**
 * Estaciones particulares de Weather Underground (PWS), con la clave del dueño del sitio (NUBENTO_WU_KEY, solo en el
 * servidor). El cupo es de 1500 consultas por día y 30 por minuto (respuesta del equipo de WU en su foro), así que no se
 * baja todo: se pide solo lo que alguien está mirando de cerca, por cuadros, y se guarda un rato.
 */
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { enZona, type DiaHist, type EstacionMeteo, type PuntoHist } from '../../../shared/estaciones.ts';
import { conDatos, grados, hpa, hum, temp, val } from './comun.ts';

/** Devuelve el código y el JSON. No incluye la dirección en los errores: lleva la clave. */
export type PedirWu = (url: string) => Promise<{ status: number; body: unknown }>;
export const pedirWuHttp: PedirWu = async (url) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    return { status: r.status, body: r.status === 200 ? await r.json() : null };
  } catch {
    throw new Error('Weather Underground no respondió');
  }
};

const MIN = 60_000;
/** Un poco por debajo del cupo publicado. */
const POR_DIA = 1400;
const POR_MIN = 25;
/** Consultas que se pueden gastar de golpe; después se recuperan de a poco, para que alcance todo el día. */
const RAFAGA = 300;
/** De eso, lo que el mapa no puede tocar: queda para las estadísticas que alguien abre (una consulta cada una). */
const RESERVA = 150;
const RESERVA_MIN = 5;
const POR_CUADRO = 8;
const LECTURA_MS = 20 * MIN;
/** Qué estaciones hay en cada cuadro casi no cambia. */
const LISTA_MS = 7 * 24 * 60 * MIN;
const HIST_MS = { 7: 30 * MIN, 30: 6 * 60 * MIN } as const;
const PASO = 0.2;
const API = 'https://api.weather.com';

interface Cerca {
  location?: { stationId?: string[]; qcStatus?: number[]; latitude?: number[]; longitude?: number[] };
}
interface Obs {
  observations?: {
    stationID: string;
    obsTimeUtc: string;
    neighborhood?: string;
    lat: number;
    lon: number;
    winddir: number | null;
    humidity: number | null;
    qcStatus: number;
    metric?: Record<string, number | null>;
  }[];
}

export function leerObs(j: unknown): EstacionMeteo | null {
  const o = (j as Obs)?.observations?.[0];
  // qcStatus 0: su control de calidad la marcó como dudosa.
  if (!o || o.qcStatus === 0 || !o.metric || !enZona(o.lon, o.lat) || Number.isNaN(Date.parse(o.obsTimeUtc))) return null;
  const m = o.metric;
  const v = val(m.windSpeed, 0, 300);
  const raf = val(m.windGust, 1, 350);
  const mm = val(m.precipTotal, 0, 1000);
  const e: EstacionMeteo = {
    id: `wu-${o.stationID}`,
    red: 'WU',
    pais: null,
    nombre: (o.neighborhood || o.stationID).trim().slice(0, 60),
    lon: o.lon,
    lat: o.lat,
    alt: val(m.elev, -400, 6000),
    t: new Date(o.obsTimeUtc).toISOString(),
    temp: temp(m.temp),
    rocio: temp(m.dewpt),
    st: null,
    hum: hum(o.humidity),
    viento: v === null ? null : Math.round(v),
    dir: v ? grados(o.winddir) : null,
    rafaga: raf === null ? null : Math.round(raf),
    presion: hpa(m.pressure),
    // Depende de cómo la configuró cada dueño (hay estaciones altas que mandan la presión sin corregir).
    presionEn: null,
    lluvia: mm === null ? null : { mm, que: 'dia' },
    lluviaAhora: val(m.precipRate, 0, 500),
    cielo: null,
  };
  return conDatos(e) ? e : null;
}

interface Resumen {
  epoch: number;
  obsTimeLocal: string;
  humidityAvg: number | null;
  qcStatus: number;
  metric?: Record<string, number | null>;
}

/** Historial por hora o por día. `finos`: máxima, mínima y ráfaga de cada hora (en `d`, los ms). */
export function leerHistorialWu(j: unknown): { puntos: PuntoHist[]; dias: DiaHist[]; finos: DiaHist[] } {
  const xs = Object.values((j ?? {}) as Record<string, unknown>).find((x): x is Resumen[] => Array.isArray(x)) ?? [];
  const puntos: PuntoHist[] = [];
  const dias: DiaHist[] = [];
  const finos: DiaHist[] = [];
  let prev: { d: string; mm: number } | null = null;
  const red = (x: number | null) => (x === null ? null : Math.round(x));
  for (const o of [...xs].sort((a, b) => a.epoch - b.epoch)) {
    const m = o.metric;
    if (!m || o.qcStatus === 0 || !Number.isFinite(o.epoch)) continue;
    const t = o.epoch * 1000;
    const d = String(o.obsTimeLocal).slice(0, 10);
    const total = val(m.precipTotal, 0, 1000);
    // La lluvia viene sumada desde la medianoche: lo de cada hora es la diferencia.
    const mm = total === null ? null : prev && prev.d === d && total >= prev.mm ? Math.round((total - prev.mm) * 10) / 10 : prev && prev.d === d ? 0 : total;
    if (total !== null) prev = { d, mm: total };
    const x: DiaHist = { d, max: temp(m.tempHigh), min: temp(m.tempLow), viento: red(val(m.windspeedHigh, 0, 300)), rafaga: red(val(m.windgustHigh, 0, 350)), mm: total };
    dias.push(x);
    finos.push({ ...x, d: String(t) });
    const pm = [hpa(m.pressureMax), hpa(m.pressureMin)];
    puntos.push([t, temp(m.tempAvg), hum(o.humidityAvg), red(val(m.windspeedAvg, 0, 300)), x.rafaga, mm, pm[0] !== null && pm[1] !== null ? Math.round((pm[0] + pm[1]) * 5) / 10 : null]);
  }
  return { puntos, dias, finos };
}

export class Wunderground {
  private clave: string;
  private pedir: PedirWu;
  private ahora: () => number;
  private fichas = RAFAGA;
  private alDia: number;
  private minuto: number[] = [];
  private frenada = 0;
  private listas = new Map<string, { at: number; ids: string[] }>();
  private lecturas = new Map<string, { at: number; e: EstacionMeteo | null }>();
  private historiales = new Map<string, { at: number; v: ReturnType<typeof leerHistorialWu> }>();
  private ruta: string | null;
  private guardando = false;
  private enCurso = new Map<string, Promise<{ estaciones: EstacionMeteo[]; cupo: boolean }>>();
  error: string | null = null;
  lastSuccess: string | null = null;

  /** `ruta`: archivo con lo que queda del cupo, para que reiniciar el servidor no lo cuente de nuevo. */
  constructor(clave: string, pedir: PedirWu = pedirWuHttp, ahora: () => number = Date.now, ruta: string | null = null) {
    this.clave = clave;
    this.pedir = pedir;
    this.ahora = ahora;
    this.alDia = ahora();
    this.ruta = ruta;
    if (!ruta) return;
    try {
      const x = JSON.parse(readFileSync(ruta, 'utf8')) as { fichas: number; alDia: number };
      if (Number.isFinite(x.fichas) && x.alDia <= this.alDia) [this.fichas, this.alDia] = [Math.min(RAFAGA, x.fichas), x.alDia];
    } catch {
      // Primera vez.
    }
  }

  private anotar() {
    if (!this.ruta || this.guardando) return;
    this.guardando = true;
    setTimeout(() => {
      this.guardando = false;
      void writeFile(this.ruta!, JSON.stringify({ fichas: this.fichas, alDia: this.alDia })).catch(() => {});
    }, 3000).unref();
  }

  /** Lo último de las particulares, para el contador de fuentes. */
  get items() {
    return [...this.lecturas.values()].filter((x) => x.e).length;
  }

  private hayCupo(mapa: boolean): boolean {
    const n = this.ahora();
    this.fichas = Math.min(RAFAGA, this.fichas + ((n - this.alDia) * (POR_DIA - RAFAGA)) / 86_400_000);
    this.alDia = n;
    this.minuto = this.minuto.filter((x) => n - x < MIN);
    return n >= this.frenada && this.fichas >= 1 + (mapa ? RESERVA : 0) && this.minuto.length < POR_MIN - (mapa ? RESERVA_MIN : 0);
  }

  /** null: sin cupo. `mapa`: no usa lo reservado para las estadísticas. */
  private async api(ruta: string, mapa = true): Promise<{ body: unknown } | null> {
    if (!this.hayCupo(mapa)) return null;
    this.fichas--;
    this.anotar();
    this.minuto.push(this.ahora());
    const r = await this.pedir(`${API}${ruta}&format=json&apiKey=${encodeURIComponent(this.clave)}`);
    if (r.status === 401 || r.status === 403 || r.status === 429) {
      // Clave rechazada o cupo agotado: no se insiste por una hora.
      this.frenada = this.ahora() + 60 * MIN;
      this.error = r.status === 429 ? 'Weather Underground avisó que se llegó al cupo' : 'Weather Underground rechazó la clave';
      return null;
    }
    if (r.status >= 500) throw new Error(`Weather Underground respondió ${r.status}`);
    this.error = null;
    this.lastSuccess = new Date(this.ahora()).toISOString();
    return r; // 204 y 404: no hay estaciones o no transmitió en la última hora
  }

  /** Particulares del cuadro de ~20 km donde cae el punto. */
  cerca(lon: number, lat: number): Promise<{ estaciones: EstacionMeteo[]; cupo: boolean }> {
    if (!enZona(lon, lat)) return Promise.resolve({ estaciones: [], cupo: false });
    const c = (x: number) => (Math.round(x / PASO) * PASO).toFixed(1);
    const k = `${c(lat)},${c(lon)}`;
    const ya = this.enCurso.get(k);
    if (ya) return ya;
    const p = this.cuadro(k).finally(() => this.enCurso.delete(k));
    this.enCurso.set(k, p);
    return p;
  }

  private async cuadro(k: string) {
    const n = this.ahora();
    let cupo = false;
    let l = this.listas.get(k);
    if (!l || n - l.at > LISTA_MS) {
      const r = await this.api(`/v3/location/near?geocode=${k}&product=pws`);
      if (r) {
        const x = (r.body as Cerca | null)?.location;
        const ids = (x?.stationId ?? []).map((id, i) => ({ id, qc: x?.qcStatus?.[i] ?? -1 })).filter((s) => s.qc !== 0 && /^[A-Za-z0-9]{3,20}$/.test(s.id));
        // Primero las que pasaron su control de calidad; dentro de cada grupo, por cercanía (como vienen).
        l = { at: n, ids: [...ids.filter((s) => s.qc === 1), ...ids.filter((s) => s.qc !== 1)].slice(0, POR_CUADRO).map((s) => s.id) };
        this.listas.set(k, l);
      } else cupo = true;
    }
    const estaciones: EstacionMeteo[] = [];
    await Promise.all(
      (l?.ids ?? []).map(async (id) => {
        let v = this.lecturas.get(id);
        if (!v || n - v.at > LECTURA_MS) {
          const r = await this.api(`/v2/pws/observations/current?stationId=${id}&units=m&numericPrecision=decimal`).catch((e: Error) => {
            this.error = e.message;
            return null;
          });
          if (r) this.lecturas.set(id, (v = { at: n, e: leerObs(r.body) }));
          else cupo = true;
        }
        if (v?.e) estaciones.push(v.e);
      }),
    );
    this.limpiar(n);
    return { estaciones, cupo };
  }

  /** Última lectura de una estación ya mostrada (no se consultan otras). */
  una(id: string): EstacionMeteo | null {
    return this.lecturas.get(id.slice(3))?.e ?? null;
  }

  /** 7 días por hora o 30 días por día: una consulta. */
  async historial(id: string, dias: 7 | 30, now: number) {
    const k = `${id}:${dias}`;
    const c = this.historiales.get(k);
    if (c && now - c.at < HIST_MS[dias]) return c.v;
    const f = (t: number) => new Date(t - 3 * 3600_000).toISOString().slice(0, 10).replaceAll('-', '');
    const base = `stationId=${id}&units=m&numericPrecision=decimal`;
    const r = await this.api(dias === 7 ? `/v2/pws/observations/hourly/7day?${base}` : `/v2/pws/history/daily?${base}&startDate=${f(now - 30 * 86_400_000)}&endDate=${f(now)}`, false);
    if (!r) {
      if (c) return c.v;
      throw new Error(this.error ?? 'Weather Underground permite pocas consultas por día y por ahora no quedan. Probá en unos minutos, o mirala en su página con el enlace de arriba');
    }
    const v = leerHistorialWu(r.body);
    this.historiales.set(k, { at: now, v });
    return v;
  }

  private limpiar(n: number) {
    for (const [k, v] of this.listas) if (n - v.at > LISTA_MS) this.listas.delete(k);
    for (const [k, v] of this.historiales) if (n - v.at > HIST_MS[30]) this.historiales.delete(k);
    for (const [k, v] of this.lecturas) if (n - v.at > 3 * 60 * MIN) this.lecturas.delete(k);
  }
}

