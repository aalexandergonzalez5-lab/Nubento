/** Sigue una tormenta por todas las imágenes guardadas (24 h): el servidor ya las tiene, así el celular no baja una por una. */
import { seguir, type Nucleo, type Seguida } from '../shared/seguir.ts';
import { porNucleo, type SatStorm, type SatStormsResponse } from '../shared/tormentas-sat.ts';

const RAD = Math.PI / 180;
/** Una imagen de más de esto ya no cambia: sus núcleos quedan a mano. */
const FIJA_MS = 50 * 60_000;
/** Lo tocado tiene que estar a esto o menos de un núcleo. */
const TOQUE_KM = 40;

export function nucleoDe(s: SatStorm): Nucleo {
  const m = s.motion, p = s.pel;
  return {
    lon: s.lon, lat: s.lat, de: s.de ?? s.id, minC: s.minC, perMin: s.perMin,
    v: m ? [Math.round(m.kmh * Math.sin(m.heading * RAD)), Math.round(m.kmh * Math.cos(m.heading * RAD))] : null,
    ...(s.r ? { r: s.r } : {}), ...(s.ot && !s.ot.hace ? { ot: true as const } : {}), ...(s.jump ? { salto: true as const } : {}),
    ...(p ? { p: [p.granizo.c, p.rafagas.c, p.intensa?.c ?? 0, p.supercelda.c] as Nucleo['p'] } : {}),
  };
}

export class Seguidor {
  private fijas = new Map<string, Nucleo[]>();
  private imagenes: () => [string, number][];
  private tormentas: (id: string) => SatStormsResponse | null;

  /** `imagenes`: las que hay, de la más vieja a la más nueva. */
  constructor(imagenes: () => [string, number][], tormentas: (id: string) => SatStormsResponse | null) {
    this.imagenes = imagenes;
    this.tormentas = tormentas;
  }

  /** Los núcleos de una imagen (null: no se guardaron). */
  async nucleos(id: string, t: number): Promise<Nucleo[] | null> {
    const hit = this.fijas.get(id);
    if (hit) return hit;
    // Abrir cada una lleva unos milisegundos: entre una y otra se atiende a los demás.
    await new Promise((r) => setImmediate(r));
    const r = this.tormentas(id);
    if (!r?.flashesFrom) return null;
    const xs = porNucleo(r.storms).map(nucleoDe);
    if (Date.now() - t > FIJA_MS) this.fijas.set(id, xs);
    return xs;
  }

  async de(id: string, lon: number, lat: number): Promise<Seguida | null> {
    const xs = this.imagenes(), i0 = xs.findIndex((x) => x[0] === id), ids = new Set(xs.map((x) => x[0]));
    for (const k of this.fijas.keys()) if (!ids.has(k)) this.fijas.delete(k);
    if (i0 < 0) return null;
    const km = (n: Nucleo) => Math.hypot((n.lon - lon) * 111.32 * Math.cos(lat * RAD), (n.lat - lat) * 111.32);
    const n = [...((await this.nucleos(...xs[i0])) ?? [])].sort((a, b) => km(a) - km(b))[0];
    if (!n || km(n) > TOQUE_KM) return null;
    return seguir(xs.map((x) => x[1]), i0, n, (i) => this.nucleos(...xs[i]));
  }
}
