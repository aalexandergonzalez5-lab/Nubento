/**
 * El recorrido por calles y rutas: OSRM sobre OpenStreetMap, en el servidor público de FOSSGIS (gratis, uso razonable).
 * Se le manda solo la localidad de salida y la de llegada, nunca la ubicación de la persona. Pocos pedidos, con caché, y
 * si pide frenar no se insiste.
 */
export interface Paso {
  /** [lon, lat] */
  pts: [number, number][];
  m: number;
  s: number;
  ref: string;
  nombre: string;
}
export interface Recorrido {
  m: number;
  s: number;
  pasos: Paso[];
}
const URL_ = 'https://routing.openstreetmap.de/routed-car/route/v1/driving';
const UA = 'Nubento/0.1 (+https://nubento.online; pocos pedidos, con cache)';
const POR_MINUTO = 20;
/** Las condiciones del servicio piden un pedido por segundo como mucho. */
const ENTRE_MS = 1100;

/** Línea comprimida de Google (precisión 5), que es lo que manda OSRM. */
export function decodificar(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lon = 0;
  const leer = () => {
    let r = 0, d = 0, b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      r |= (b & 31) << d;
      d += 5;
    } while (b >= 32 && i < s.length);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  while (i < s.length) {
    lat += leer();
    lon += leer();
    out.push([lon / 1e5, lat / 1e5]);
  }
  return out;
}

interface Osrm {
  code: string;
  routes?: { distance: number; duration: number; legs: { steps: { geometry: string; distance: number; duration: number; ref?: string; name?: string }[] }[] }[];
}
export class ErrorRuta extends Error {}

export class Rutas {
  private hechas = new Map<string, { at: number; r: Recorrido[] }>();
  private enCurso = new Map<string, Promise<Recorrido[]>>();
  private minuto = 0;
  private n = 0;
  private pausa = 0;
  private turno = 0;
  private esperar: (ms: number) => Promise<void>;
  private pedir: typeof fetch;
  private now: () => number;
  constructor(pedir: typeof fetch, now: () => number = Date.now, esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
    this.esperar = esperar;
    this.pedir = pedir;
    this.now = now;
  }

  async entre(a: { lon: number; lat: number }, b: { lon: number; lat: number }): Promise<Recorrido[]> {
    const c = (p: { lon: number; lat: number }) => `${p.lon.toFixed(3)},${p.lat.toFixed(3)}`;
    const k = `${c(a)};${c(b)}`;
    const ya = this.hechas.get(k);
    if (ya && this.now() - ya.at < 7 * 86_400_000) return ya.r;
    const va = this.enCurso.get(k);
    if (va) return va;
    const p = this.bajar(k).finally(() => this.enCurso.delete(k));
    this.enCurso.set(k, p);
    return p;
  }

  private async bajar(k: string): Promise<Recorrido[]> {
    if (this.now() < this.pausa) throw new ErrorRuta('El servicio de rutas pidió una pausa. Probá de nuevo en unos minutos.');
    const m = Math.floor(this.now() / 60_000);
    if (m !== this.minuto) [this.minuto, this.n] = [m, 0];
    if (++this.n > POR_MINUTO) throw new ErrorRuta('Hay muchos pedidos de rutas en este momento. Probá en un minuto.');
    const falta = this.turno - this.now();
    this.turno = Math.max(this.now(), this.turno) + ENTRE_MS;
    if (falta > 0) await this.esperar(falta);
    // Mientras esperaba, otro pedido pudo recibir un «frenen».
    if (this.now() < this.pausa) throw new ErrorRuta('El servicio de rutas pidió una pausa. Probá de nuevo en unos minutos.');
    let r: Response;
    try {
      r = await this.pedir(`${URL_}/${k}?alternatives=true&steps=true&overview=false&geometries=polyline`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new ErrorRuta('No me pude conectar con el servicio de rutas. Probá en un rato.');
    }
    if (r.status === 429 || r.status === 403 || r.status >= 500) {
      const s = Number(r.headers.get('retry-after'));
      this.pausa = this.now() + Math.max(r.status >= 500 ? 60_000 : 10 * 60_000, Number.isFinite(s) ? s * 1000 : 0);
      throw new ErrorRuta('El servicio de rutas no está respondiendo. Probá en unos minutos.');
    }
    const j = (await r.json().catch(() => null)) as Osrm | null;
    if (j?.code !== 'Ok' || !j.routes?.length) throw new ErrorRuta('No encontré un camino por ruta entre esos dos lugares.');
    const out = j.routes.slice(0, 3).map((x) => ({
      m: x.distance,
      s: x.duration,
      pasos: x.legs.flatMap((l) => l.steps).map((p) => ({ pts: decodificar(p.geometry), m: p.distance, s: p.duration, ref: p.ref ?? '', nombre: p.name ?? '' })),
    }));
    if (this.hechas.size >= 150) this.hechas.delete(this.hechas.keys().next().value!);
    this.hechas.set(k, { at: this.now(), r: out });
    return out;
  }
}
