/** Altura de los ríos: junta INA (Argentina), DMH (Paraguay) y SGB (Brasil). Si una fuente falla, las otras siguen. */
import type { CurvaRio, DiasCurva, EstacionRio, FuenteRios, RiosResponse } from '../../../shared/rios.ts';
import { esActual } from '../../../shared/rios.ts';
import type { Fetcher } from '../smn/index.ts';
import { DMH_URL, leerDmh } from './dmh.ts';
import { Ina } from './ina.ts';
import { Nino } from './nino.ts';
import { SGB_URL, boletinUrl, leerBoletin, leerMapaSgb } from './sgb.ts';

const UA = 'Nubento/0.1 (altura de rios; cache propia, pocos pedidos)';
export const riosFetcher: Fetcher = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${new URL(url).hostname}`);
  return r.text();
};

const MIN = 60_000;
const CURVA_MS = 10 * MIN;

export class Rios {
  private fetcher: Fetcher;
  private ina: Ina;
  readonly nino: Nino;
  private porFuente: Record<'ina' | 'dmh' | 'sgb', EstacionRio[]> = { ina: [], dmh: [], sgb: [] };
  readonly fuentes: Record<'ina' | 'dmh' | 'sgb', FuenteRios>;
  private curvas = new Map<string, { at: number; p: Promise<CurvaRio | null> }>();

  constructor(fetcher: Fetcher = riosFetcher) {
    this.fetcher = fetcher;
    this.ina = new Ina(fetcher);
    this.nino = new Nino(fetcher, (id, desde, now) => this.ina.desde(id, desde, now));
    const f = (id: string, label: string, url: string): FuenteRios => ({ id, label, url, ok: false, lastSuccess: null, error: null, items: 0 });
    this.fuentes = {
      ina: f('ina', 'Argentina · Instituto Nacional del Agua (INA), con las escalas de Prefectura Naval y la Red Hidrológica Nacional', 'https://www.ina.gob.ar/alerta/'),
      dmh: f('dmh', 'Paraguay · Dirección de Meteorología e Hidrología (DMH)', DMH_URL),
      sgb: f('sgb', 'Brasil (sur) · Serviço Geológico do Brasil (SGB)', 'https://sace.sgb.gov.br/'),
    };
  }

  private async una(k: 'ina' | 'dmh' | 'sgb', run: () => Promise<EstacionRio[]>) {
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

  async refreshIna() {
    await this.una('ina', async () => {
      await this.ina.refresh();
      return this.ina.estaciones();
    });
  }
  async refreshDmh() {
    await this.una('dmh', async () => leerDmh(await this.fetcher(DMH_URL), Date.now()));
  }
  async refreshSgb() {
    await this.una('sgb', async () => leerMapaSgb(await this.fetcher(SGB_URL)));
  }

  /** Con sondeo continuo: INA cada 30 min, DMH cada hora (una lectura por día), SGB cada 20 min. */
  start() {
    const loop = (fn: () => Promise<void>, ms: number) => {
      const tick = async () => {
        await fn();
        setTimeout(tick, ms).unref();
      };
      return tick();
    };
    void loop(() => this.refreshIna(), 30 * MIN);
    void loop(() => this.refreshDmh(), 60 * MIN);
    void loop(() => this.refreshSgb(), 20 * MIN);
  }

  estaciones(now = Date.now()): EstacionRio[] {
    // Una fuente caída hace rato no puede seguir diciendo "alerta": se sacan las mediciones viejas y, en Brasil (que no
    // trae hora), todo lo de una lectura de hace más de 6 h.
    const sgbOk = this.fuentes.sgb.lastSuccess && now - Date.parse(this.fuentes.sgb.lastSuccess) < 6 * 60 * MIN;
    return [...this.porFuente.ina, ...this.porFuente.dmh, ...(sgbOk ? this.porFuente.sgb : [])].map((e) => (esActual(e, now) ? e : { ...e, estado: null }));
  }

  /** `lluvia`: pluviómetros con lo que cayó en 72 h. */
  response(lluvia: { lon: number; lat: number; mm: number }[] = []): RiosResponse | null {
    if (!Object.values(this.fuentes).some((f) => f.lastSuccess)) return null;
    const generado = Object.values(this.fuentes).map((f) => f.lastSuccess ?? '').sort().at(-1)!;
    return { generado, estaciones: this.estaciones().map((e) => {
      const mm = e.lat === null || e.lon === null ? [] : lluvia.filter((p) => Math.hypot(p.lat - e.lat!, (p.lon - e.lon!) * Math.cos((p.lat * Math.PI) / 180)) * 111.2 <= 50).map((p) => p.mm);
      return mm.length ? { ...e, mm72: Math.max(...mm) } : e;
    }), fuentes: Object.values(this.fuentes) };
  }

  curva(id: string, dias: DiasCurva = 10): Promise<CurvaRio | null> {
    const now = Date.now(), k = `${id}:${dias}`;
    const hit = this.curvas.get(k);
    if (hit && now - hit.at < CURVA_MS) return hit.p;
    for (const [k, v] of this.curvas) if (now - v.at > CURVA_MS) this.curvas.delete(k);
    // Solo estaciones que están en la lista: nadie puede usar esto para pedir otra cosa.
    if (!Object.values(this.porFuente).some((xs) => xs.some((e) => e.id === id))) return Promise.resolve(null);
    const url = boletinUrl(id);
    const p = id.startsWith('ina-') ? this.ina.curva(id, now, dias) : url ? this.fetcher(url).then((h) => leerBoletin(h, id, Date.now())) : Promise.resolve(null);
    p.catch(() => this.curvas.delete(k));
    this.curvas.set(k, { at: now, p });
    return p;
  }
}
