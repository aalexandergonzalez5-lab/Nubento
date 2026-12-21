/** Estaciones meteorológicas oficiales de la región. Cada fuente va por su lado: si una falla, las otras siguen. */
import { VENCE_MS, type EstacionMeteo, type EstacionesResponse, type FuenteEstaciones } from '../../../shared/estaciones.ts';
import { conDatos, type Bajar } from './comun.ts';
import { METAR_LISTA, METAR_URL, leerMetar, leerNombres } from './metar.ts';
import { SMN_LISTA, SMN_TIEMPO, leerLista, leerTiempo, textoDelZip, type FichaSmn } from './smn.ts';
import { DMH_EMAS, INUMET_EMAS, leerEmasPy, leerInumet } from './vecinas.ts';
import type { Wunderground } from './wu.ts';

const MIN = 60_000;
const DIA = 24 * 60 * MIN;
type K = 'smn' | 'metar' | 'dmh' | 'inumet';

const utf8 = (b: Uint8Array) => new TextDecoder().decode(b);

/** Distancia aproximada (km); alcanza para saber si dos estaciones son la misma. */
const km = (a: EstacionMeteo, b: EstacionMeteo) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

/**
 * Junta las redes sin repetir:
 * - Aeropuerto con estación del SMN: queda la del SMN, con la lectura más nueva de las dos (el METAR suele salir antes).
 * - Aeropuerto a menos de 3 km de una de INUMET o la DMH con dato de las últimas 2 h: queda la del país.
 */
export function juntar(p: Record<K, EstacionMeteo[]>, now: number): EstacionMeteo[] {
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
  return [...[...smn.values()], ...pais, ...metar].filter(vigente);
}

export class Estaciones {
  private bajar: Bajar;
  private porFuente: Record<K, EstacionMeteo[]> = { smn: [], metar: [], dmh: [], inumet: [] };
  readonly fuentes: Record<K, FuenteEstaciones>;
  readonly wu: Wunderground | null;
  private listaSmn: { at: number; m: Map<string, FichaSmn> } | null = null;
  private nombres: { at: number; m: Map<string, string> } | null = null;

  constructor(bajar: Bajar, wu: Wunderground | null = null) {
    this.bajar = bajar;
    this.wu = wu;
    const f = (id: K, label: string, url: string): FuenteEstaciones => ({ id, label, url, ok: false, lastSuccess: null, error: null, items: 0 });
    this.fuentes = {
      smn: f('smn', 'Argentina · Servicio Meteorológico Nacional (SMN), datos abiertos', 'https://www.smn.gob.ar/descarga-de-datos'),
      metar: f('metar', 'Aeropuertos de la región (METAR), por la NOAA', 'https://aviationweather.gov/data/metar/'),
      dmh: f('dmh', 'Paraguay · Dirección de Meteorología e Hidrología (DMH)', 'https://www.meteorologia.gov.py/emas/'),
      inumet: f('inumet', 'Uruguay · INUMET, con estaciones del INIA', INUMET_EMAS),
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
    } catch (e) {
      f.ok = false;
      f.error = (e as Error).message;
    }
  }

  refresh(k: K): Promise<void> {
    return this.una(k, async () => {
      if (k === 'dmh') return leerEmasPy(utf8(await this.bajar(DMH_EMAS)));
      if (k === 'inumet') return leerInumet(utf8(await this.bajar(INUMET_EMAS)));
      if (k === 'smn') {
        if (!this.listaSmn || Date.now() - this.listaSmn.at > 7 * DIA) this.listaSmn = { at: Date.now(), m: leerLista(textoDelZip(await this.bajar(SMN_LISTA))) };
        return leerTiempo(textoDelZip(await this.bajar(SMN_TIEMPO)), this.listaSmn.m);
      }
      // Los nombres son un agregado: sin ellos se muestra el código del aeropuerto.
      if (!this.nombres || Date.now() - this.nombres.at > 7 * DIA)
        await this.bajar(METAR_LISTA)
          .then((z) => (this.nombres = { at: Date.now(), m: leerNombres(z) }))
          .catch(() => {});
      return leerMetar(await this.bajar(METAR_URL), this.nombres?.m ?? new Map());
    });
  }

  start() {
    const cada: Record<K, number> = { smn: 15 * MIN, metar: 10 * MIN, dmh: 10 * MIN, inumet: 20 * MIN };
    for (const k of Object.keys(cada) as K[]) {
      const tick = async () => {
        await this.refresh(k);
        // Si falló se vuelve a probar antes, sin insistir de más.
        setTimeout(tick, this.fuentes[k].ok ? cada[k] : 5 * MIN).unref();
      };
      void tick();
    }
  }

  response(now = Date.now()): EstacionesResponse | null {
    const fs = Object.values(this.fuentes);
    if (!fs.some((f) => f.lastSuccess)) return null;
    const generado = fs.map((f) => f.lastSuccess ?? '').sort().at(-1)!;
    return { generado, estaciones: juntar(this.porFuente, now), fuentes: fs, wu: this.wu !== null };
  }
}
