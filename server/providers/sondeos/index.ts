/**
 * Sondeos medidos de la zona. Lo del día: los partes TEMP que cada servicio (SMN, DMC, DMH, Brasil) manda a la red de la
 * OMM y el NWS de EE.UU. republica (tgftp.nws.noaa.gov, dominio público). Los días anteriores y lo que falte: IGRA, el
 * archivo de la NOAA, con control de calidad. Detalle y por qué no se usa Wyoming: docs/sondeos.md.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { cuentas } from '../../../shared/sondeo-calc.ts';
import { ESTACIONES_SONDEO, type Nivel, type PerfilResponse, type ResumenSondeo, type Sondeo, type SondeosResponse } from '../../../shared/sondeos.ts';
import { abrirZip, leerIgra } from './igra.ts';
import { juntar, leerTemp } from './temp.ts';

export type BajarSondeos = (url: string) => Promise<Buffer>;
export const bajarSondeos: BajarSondeos = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': 'Nubento/0.1 (sondeos; cache propia, pocos pedidos)' }, signal: AbortSignal.timeout(45_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${new URL(url).hostname}`);
  return Buffer.from(await r.arrayBuffer());
};

export const GTS_URL = 'https://tgftp.nws.noaa.gov/data/raw/';
export const IGRA_URL = 'https://www.ncei.noaa.gov/pub/data/igra/data/data-y2d/';
const HORA = 3600_000, DIA = 24 * HORA;
export const DIAS = 10;
const CODIGO = { AR: 'ARM', CL: 'CIM', PY: 'PAM', BR: 'BRM' } as const;
const MESES = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

interface Guardado {
  t: number;
  largada: number | null;
  A?: Nivel[];
  B?: Nivel[];
  igra?: Sondeo;
}
/** Boletines de la zona en el listado del directorio, con la fecha en que cambiaron. */
export function leerListado(html: string): { f: string; at: number }[] {
  return [...html.matchAll(/href="(u[sk](?:ag|bz|ch|py|vc|zn|zr|be)\w*\.s\w{3}\.\.txt)"[\s\S]{0,120}?(\d\d)-(\w{3})-(\d{4}) (\d\d):(\d\d)/g)].map((m) => ({ f: m[1], at: Date.UTC(Number(m[4]), MESES.indexOf(m[3]), Number(m[2]), Number(m[5]), Number(m[6])) }));
}

export class Sondeos {
  private bajar: BajarSondeos;
  private archivo: string | null;
  private datos = new Map<string, Map<number, Guardado>>(ESTACIONES_SONDEO.map((e) => [e.id, new Map()]));
  private vistos = new Map<string, number>();
  private resumenes = new WeakMap<Guardado, { n: number; r: ResumenSondeo }>();
  private igraAt = 0;
  readonly fuentes = {
    gts: { id: 'sondeos-gts', label: 'Sondeos de hoy · partes TEMP de cada servicio, por el NWS (NOAA)', url: GTS_URL, ok: false, lastSuccess: null as string | null, error: null as string | null, items: 0 },
    igra: { id: 'sondeos-igra', label: 'Sondeos anteriores · archivo IGRA (NOAA/NCEI)', url: 'https://www.ncei.noaa.gov/products/weather-balloon/integrated-global-radiosonde-archive', ok: false, lastSuccess: null as string | null, error: null as string | null, items: 0 },
  };

  constructor(bajar: BajarSondeos = bajarSondeos, archivo: string | null = null) {
    this.bajar = bajar;
    this.archivo = archivo;
  }

  private de(id: string, t: number): Guardado | null {
    const m = this.datos.get(id);
    if (!m) return null;
    let g = m.get(t);
    if (!g) m.set(t, (g = { t, largada: null }));
    return g;
  }

  /** Mira qué boletines cambiaron y baja solo esos. */
  async refreshGts(now = Date.now()) {
    const F = this.fuentes.gts;
    try {
      let n = 0, mal: Error | null = null;
      for (const d of ['us', 'uk']) {
        const lista = leerListado((await this.bajar(`${GTS_URL}${d}/`)).toString('latin1'));
        if (!lista.length) throw new Error('El listado de boletines vino vacío');
        for (const { f, at } of lista) {
          if (now - at > DIAS * DIA || this.vistos.get(f) === at) continue;
          try {
            for (const p of leerTemp((await this.bajar(`${GTS_URL}${d}/${f}`)).toString('latin1'), now)) {
              // Un parte viejo que quedó en el servidor no puede pasar por uno de este mes.
              if (Math.abs(p.t - at) > 2 * DIA || now - p.t > DIAS * DIA) continue;
              const g = this.de(p.id, p.t);
              if (!g) continue;
              g[p.parte] = p.niveles;
              g.largada = p.largada ?? g.largada;
              n++;
            }
            this.vistos.set(f, at);
          } catch (e) {
            mal = e as Error; // se reintenta en la próxima vuelta
          }
        }
      }
      F.ok = !mal;
      F.error = mal?.message ?? null;
      F.lastSuccess = new Date(now).toISOString();
      if (n) await this.guardar(now);
    } catch (e) {
      F.ok = false;
      F.error = (e as Error).message;
    }
    F.items = this.lista(now).filter((e) => e.sondeos.length).length;
  }

  async refreshIgra(now = Date.now(), pausa = 1000) {
    const F = this.fuentes.igra;
    let ok = 0;
    for (const e of ESTACIONES_SONDEO) {
      const y = new Date(now).getUTCFullYear(), u = (a: number) => `${IGRA_URL}${CODIGO[e.pais]}000${e.id}-data-beg${a}.txt.zip`;
      try {
        // Los primeros días de enero todavía está el archivo del año anterior.
        const z = await this.bajar(u(y)).catch((x: Error) => (/HTTP 404/.test(x.message) ? this.bajar(u(y - 1)) : Promise.reject(x)));
        for (const s of leerIgra(abrirZip(z), now - DIAS * DIA)) {
          const g = this.de(e.id, Date.parse(s.t))!;
          g.igra = { ...s, niveles: juntar(s.niveles) };
        }
        ok++;
      } catch (x) {
        F.error = (x as Error).message;
      }
      if (pausa) await new Promise((r) => setTimeout(r, pausa));
    }
    F.ok = ok > ESTACIONES_SONDEO.length / 2;
    F.items = ok;
    if (F.ok) {
      F.error = null;
      F.lastSuccess = new Date(now).toISOString();
      this.igraAt = now;
      await this.guardar(now);
    }
  }

  private async guardar(now: number) {
    for (const m of this.datos.values()) for (const t of m.keys()) if (now - t > DIAS * DIA) m.delete(t);
    if (!this.archivo) return;
    try {
      await mkdir(dirname(this.archivo), { recursive: true });
      await writeFile(`${this.archivo}.tmp`, JSON.stringify({ igraAt: this.igraAt, datos: [...this.datos].map(([id, m]) => [id, [...m.values()]]) }));
      await rename(`${this.archivo}.tmp`, this.archivo);
    } catch (e) {
      console.log(`sondeos: no se pudo guardar (${(e as Error).message})`);
    }
  }
  async cargar() {
    if (!this.archivo) return;
    try {
      const j = JSON.parse(await readFile(this.archivo, 'utf8')) as { igraAt: number; datos: [string, Guardado[]][] };
      for (const [id, gs] of j.datos) for (const g of gs) this.datos.get(id)?.set(g.t, g);
      this.igraAt = j.igraAt;
      // Lo guardado es de una bajada que salió bien: si no se dice, hasta la próxima (12 h) la fuente figura con error.
      const n = [...this.datos.values()].filter((m) => [...m.values()].some((g) => g.igra)).length;
      if (n) Object.assign(this.fuentes.igra, { ok: true, items: n, lastSuccess: new Date(this.igraAt).toISOString() });
    } catch {
      /* primera vez */
    }
  }

  /** Los partes se fijan cada 10 min (se sueltan globos a las 9 y a las 21); el archivo, dos veces por día. */
  async start() {
    await this.cargar();
    const loop = async () => {
      await this.refreshGts();
      setTimeout(loop, 10 * 60_000).unref();
    };
    void loop();
    const igra = async () => {
      if (Date.now() - this.igraAt > 12 * HORA) await this.refreshIgra();
      setTimeout(igra, HORA).unref();
    };
    setTimeout(igra, 20_000).unref();
  }

  private sondeo(g: Guardado): Sondeo | null {
    const temps = (ns: Nivel[]) => ns.filter((n) => n.t !== null).length;
    const gts = juntar(g.A ?? [], g.B ?? []);
    // IGRA ya pasó un control de calidad: se prefiere, salvo que tenga bastante menos.
    const usa = g.igra && temps(g.igra.niveles) >= temps(gts) * 0.8 ? g.igra : null;
    const niveles = usa?.niveles ?? gts;
    if (temps(niveles) < 8) return null;
    return { t: new Date(g.t).toISOString(), largada: g.largada !== null ? new Date(g.largada).toISOString() : (g.igra?.largada ?? null), fuente: usa ? 'IGRA' : 'GTS', niveles };
  }

  private resumen(g: Guardado): ResumenSondeo | null {
    const n = (g.A?.length ?? 0) + (g.B?.length ?? 0) * 1000 + (g.igra?.niveles.length ?? 0) * 1e6, hit = this.resumenes.get(g);
    if (hit?.n === n) return hit.r;
    const s = this.sondeo(g);
    if (!s) return null;
    const c = cuentas(s.niveles);
    if (!c.perfil.length) return null;
    const r = { t: s.t, cape: c.mez && Math.round(c.mez.cape), techo: c.perfil.at(-1)!.p };
    this.resumenes.set(g, { n, r });
    return r;
  }
  private lista(now: number): SondeosResponse['estaciones'] {
    return ESTACIONES_SONDEO.map((e) => ({ ...e, sondeos: [...this.datos.get(e.id)!.values()].filter((g) => now - g.t <= DIAS * DIA).sort((a, b) => b.t - a.t).flatMap((g) => this.resumen(g) ?? []) }));
  }
  response(now = Date.now()): SondeosResponse | null {
    const estaciones = this.lista(now);
    // Recién prendido, todavía no se pidió: no es un error, no se muestra.
    const f = Object.values(this.fuentes).filter((x) => x.ok || x.error);
    if (!f.some((x) => x.lastSuccess) && !estaciones.some((e) => e.sondeos.length)) return null;
    return { generado: this.fuentes.gts.lastSuccess ?? new Date(now).toISOString(), estaciones, fuentes: f };
  }
  perfil(id: string, t: string | null): PerfilResponse | null {
    const e = ESTACIONES_SONDEO.find((x) => x.id === id), m = this.datos.get(id);
    if (!e || !m) return null;
    const gs = [...m.values()].sort((a, b) => b.t - a.t);
    for (const g of t ? gs.filter((x) => x.t === Date.parse(t)) : gs) {
      const s = this.sondeo(g);
      if (s) return { estacion: e, sondeo: s };
    }
    return null;
  }
}
