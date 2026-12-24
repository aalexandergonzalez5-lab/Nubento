/** El recorte para las tormentas en 3D (shared/relieve.ts): la última hora y media de nubes, núcleos y rayos alrededor de un punto. */
import { RELIEVE_MIN, type RelieveResponse } from '../shared/relieve.ts';
import { NUBES_GRID } from './providers/goes/abi.ts';
import type { CampoNubes } from './providers/goes/nubes.ts';
import { SAT_GRID } from '../shared/satelite.ts';
import type { Nucleo } from '../shared/seguir.ts';
import { paralaje } from './providers/lluvia/calculo.ts';

const KM = 111.32, RAD = Math.PI / 180, MIN = 60_000;
/** El centro se redondea: así dos personas mirando la misma tormenta usan el mismo recorte, y no queda la ubicación de nadie. */
const CADA = 0.2;
const GUARDA = 12;
/** Alto de un núcleo (km) para ponerlo en su lugar verdadero: en la imagen está corrido, los rayos no. */
const TOPE = 12;
/** Tope de rayos que se mandan: con más se saltean parejo. */
const RAYOS = 6000;

export interface RelieveDeps {
  imagenes: () => { id: string; t: number }[];
  ir: (id: string) => Uint8Array | null;
  nucleos: (id: string, t: number) => Promise<Nucleo[] | null>;
  perfil: (lon: number, lat: number) => { hTrop: number; tTrop: number; h20: number } | null;
  nubes: () => CampoNubes | null;
  rayos: (desde: number, hasta: number) => { lon: number; lat: number; t: number }[] | null;
}

function recorte(c: CampoNubes, lon: number, lat: number, km: number): RelieveResponse['nubes'] {
  const G = NUBES_GRID, dx = km / (KM * Math.cos(lat * RAD)), dy = km / KM;
  const i0 = Math.max(0, Math.floor((lon - dx - G.w) / G.step) - 3), i1 = Math.min(G.W - 1, Math.ceil((lon + dx - G.w) / G.step) + 3), j0 = Math.max(0, Math.floor((G.n - lat - dy) / G.step) - 3), j1 = Math.min(G.H - 1, Math.ceil((G.n - lat + dy) / G.step) + 3);
  const W = i1 - i0 + 1, H = j1 - j0 + 1, cortar = (a: Uint8Array) => { const o = new Uint8Array(W * H); for (let j = 0; j < H; j++) o.set(a.subarray((j0 + j) * G.W + i0, (j0 + j) * G.W + i1 + 1), j * W); return Buffer.from(o).toString('base64'); };
  return { t: c.t, w: Math.round((G.w + (i0 + 0.5) * G.step) * 1000) / 1000, nn: Math.round((G.n - (j0 + 0.5) * G.step) * 1000) / 1000, step: G.step, W, H, alto: cortar(c.alto), tau: cortar(c.tau) };
}

export class Relieve {
  private d: RelieveDeps;
  private hechos = new Map<string, Promise<RelieveResponse | null>>();

  constructor(d: RelieveDeps) {
    this.d = d;
  }

  de(lon0: number, lat0: number, km: number, cielo = false): Promise<RelieveResponse | null> {
    const lon = Math.round(lon0 / CADA) * CADA, lat = Math.round(lat0 / CADA) * CADA, fs = this.d.imagenes(), u = fs.at(-1);
    if (!u) return Promise.resolve(null);
    // Cada minuto puede haber rayos nuevos.
    const nub = this.d.nubes(), k = `${cielo}${nub?.t ?? ''},${lon.toFixed(1)},${lat.toFixed(1)},${km},${u.id},${Math.floor(Date.now() / MIN)}`;
    let p = this.hechos.get(k);
    if (!p) {
      p = this.armar(lon, lat, km, fs.filter((f) => u.t - f.t <= RELIEVE_MIN * MIN + 30_000).slice(cielo ? -1 : 0), nub && recorte(nub, lon, lat, km));
      p.catch(() => this.hechos.delete(k));
      this.hechos.set(k, p);
      while (this.hechos.size > GUARDA) this.hechos.delete(this.hechos.keys().next().value!);
    }
    return p;
  }

  private async armar(lon: number, lat: number, km: number, fs: { id: string; t: number }[], nubes: RelieveResponse['nubes']): Promise<RelieveResponse | null> {
    const G = SAT_GRID, dx = km / (KM * Math.cos(lat * RAD)), dy = km / KM, par = paralaje(lon, lat);
    // Un poco más de margen: los topes altos se ven corridos.
    const i0 = Math.max(0, Math.floor((lon - dx - G.w) / G.step) - 6), i1 = Math.min(G.W - 1, Math.ceil((lon + dx - G.w) / G.step) + 6);
    const j0 = Math.max(0, Math.floor((G.n - lat - dy) / G.step) - 6), j1 = Math.min(G.H - 1, Math.ceil((G.n - lat + dy) / G.step) + 6);
    const perfil = this.d.perfil(lon, lat), W = i1 - i0 + 1, H = j1 - j0 + 1;
    if (!perfil || !Object.values(perfil).every(Number.isFinite) || W < 40 || H < 40) return null;
    const cuadros: RelieveResponse['cuadros'] = [], r3 = (v: number) => Math.round(v * 1000) / 1000;
    for (const f of fs) {
      // Abrir una imagen guardada lleva unos milisegundos: entre una y otra se atiende a los demás.
      await new Promise((r) => setImmediate(r));
      const ir = this.d.ir(f.id);
      if (!ir) continue;
      const c = new Uint8Array(W * H);
      for (let j = 0; j < H; j++) c.set(ir.subarray((j0 + j) * G.W + i0, (j0 + j) * G.W + i1 + 1), j * W);
      const ns = (await this.d.nucleos(f.id, f.t)) ?? [];
      cuadros.push({
        t: f.t, ir: Buffer.from(c).toString('base64'),
        n: ns.filter((n) => Math.abs(n.lon - lon) < dx && Math.abs(n.lat - lat) < dy).map((n) => [r3(n.lon - par[0] * TOPE), r3(n.lat - par[1] * TOPE), Math.round(n.r ?? 14), Math.round(n.perMin * 10) / 10]),
      });
    }
    if (!cuadros.length) return null;
    const desde = cuadros.length > 1 ? cuadros[0].t : cuadros[0].t - 5 * MIN, xs: number[] = [];
    // Minuto a minuto: si de uno falta el dato, los demás se ven igual.
    for (let t = desde; t < cuadros.at(-1)!.t + 11 * MIN; t += MIN)
      for (const x of this.d.rayos(t, t + MIN - 1) ?? []) if (Math.abs(x.lon - lon) < dx && Math.abs(x.lat - lat) < dy) xs.push(Math.round((x.lon - lon) * 100), Math.round((x.lat - lat) * 100), Math.round((x.t - desde) / 1000));
    const n = xs.length / 3, salto = Math.max(1, n / RAYOS), rayos: number[] = [];
    for (let k = 0; k < n; k += salto) rayos.push(...xs.slice(Math.floor(k) * 3, Math.floor(k) * 3 + 3));
    return { lon: r3(lon), lat: r3(lat), km, w: r3(G.w + (i0 + 0.5) * G.step + 1e-9), nn: r3(G.n - (j0 + 0.5) * G.step), step: G.step, W, H, perfil: { hTrop: perfil.hTrop, tTrop: perfil.tTrop, h20: perfil.h20 }, par, nubes, cuadros, desde, rayos };
  }
}
