/** El recorte para las tormentas en 3D (shared/relieve.ts): la última hora y media de nubes, núcleos y rayos alrededor de un punto. */
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { BLANCO, LL_H, LL_W, PERFIL, PERFIL_H, PERFIL_W, type Mapa3D, type RayoForma, type Rayos3D } from '../shared/mapa3d.ts';
import { RELIEVE_MIN, type RelieveResponse } from '../shared/relieve.ts';
import { NUBES_GRID } from './providers/goes/abi.ts';
import type { CampoNubes } from './providers/goes/nubes.ts';
import { SAT_GRID } from '../shared/satelite.ts';
import type { Nucleo } from '../shared/seguir.ts';

const KM = 111.32, RAD = Math.PI / 180, MIN = 60_000;
/** El centro se redondea: así dos personas mirando la misma tormenta usan el mismo recorte, y no queda la ubicación de nadie. */
const CADA = 0.2;
const GUARDA = 12;
/** Tope de rayos que se mandan: con más se saltean parejo. */
const RAYOS = 6000, RAYOS_MAPA = 14_000;
const comprimir = promisify(gzip);

export interface RelieveDeps {
  imagenes: () => { id: string; t: number }[];
  ir: (id: string) => Uint8Array | null;
  nucleos: (id: string, t: number) => Promise<Nucleo[] | null>;
  perfil: (lon: number, lat: number) => { hTrop: number; tTrop: number; h20: number } | null;
  nubes: () => CampoNubes | null;
  rayos: (desde: number, hasta: number) => { lon: number; lat: number; t: number }[] | null;
  /** Lluvia estimada de esa hora, celda por celda como las nubes, y qué cae (lugar en TIPOS). null: no hay. */
  lluvia?: (t: number) => { g: Uint8Array; tipo: Uint8Array | null } | null;
  /** Rayos de un rato con su recorrido. */
  formas?: (desde: number, hasta: number) => RayoForma[];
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
      p = this.armar(lon, lat, km, fs.filter((f) => u.t - f.t <= RELIEVE_MIN * MIN + 30_000).slice(cielo ? -1 : 0), nub && recorte(nub, lon, lat, km), cielo);
      p.catch(() => this.hechos.delete(k));
      this.hechos.set(k, p);
      while (this.hechos.size > GUARDA) this.hechos.delete(this.hechos.keys().next().value!);
    }
    return p;
  }

  private async armar(lon: number, lat: number, km: number, fs: { id: string; t: number }[], nubes: RelieveResponse['nubes'], cielo: boolean): Promise<RelieveResponse | null> {
    const G = SAT_GRID, dx = km / (KM * Math.cos(lat * RAD)), dy = km / KM;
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
        n: ns.filter((n) => Math.abs(n.lon - lon) < dx && Math.abs(n.lat - lat) < dy).map((n) => [n.lon, n.lat, Math.round(n.r ?? 14), Math.round(n.perMin * 10) / 10]),
      });
    }
    if (!cuadros.length) return null;
    const desde = cuadros.length > 1 ? cuadros[0].t : cuadros[0].t - 5 * MIN, xs: number[] = [];
    // Minuto a minuto: si de uno falta el dato, los demás se ven igual.
    for (let t = desde; t < cuadros.at(-1)!.t + 11 * MIN; t += MIN)
      for (const x of this.d.rayos(t, t + MIN - 1) ?? []) if (Math.abs(x.lon - lon) < dx && Math.abs(x.lat - lat) < dy) xs.push(Math.round((x.lon - lon) * 100), Math.round((x.lat - lat) * 100), Math.round((x.t - desde) / 1000));
    const n = xs.length / 3, salto = Math.max(1, n / RAYOS), rayos: number[] = [];
    for (let k = 0; k < n; k += salto) rayos.push(...xs.slice(Math.floor(k) * 3, Math.floor(k) * 3 + 3));
    return { lon: r3(lon), lat: r3(lat), km, w: r3(G.w + (i0 + 0.5) * G.step + 1e-9), nn: r3(G.n - (j0 + 0.5) * G.step), step: G.step, W, H, perfil: { hTrop: perfil.hTrop, tTrop: perfil.tTrop, h20: perfil.h20 }, par: [0, 0], nubes, cuadros, desde, rayos, ...(cielo ? { lluvia: this.recorteLluvia(cuadros.at(-1)!.t, i0, j0, W, H) } : {}) };
  }

  private recorteLluvia(t: number, i0: number, j0: number, W: number, H: number): RelieveResponse['lluvia'] {
    const l = this.d.lluvia?.(t);
    if (!l) return null;
    const mm = new Uint8Array(W * H), nieve = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (j0 + j) * SAT_GRID.W + i0 + i, o = j * W + i; mm[o] = l.g[k]; if (l.g[k] > 1 && l.tipo) nieve[o] = BLANCO[l.tipo[k]] ?? 0; }
    return { mm: Buffer.from(mm).toString('base64'), nieve: Buffer.from(nieve).toString('base64') };
  }
  /** La lluvia de una imagen para el mapa entero: el código más alto de cada cuatro celdas (un chaparrón chico no se pierde) y lo blanco. */
  async lluvia(id: string): Promise<Buffer | null> {
    const f = this.recientes().find((x) => x.id === id), l = f && this.d.lluvia?.(f.t);
    if (!l) return null;
    const n = LL_W * LL_H, o = new Uint8Array(n * 2), W = SAT_GRID.W;
    for (let y = 0; y < LL_H; y++) for (let x = 0; x < LL_W; x++) {
      let m = 0, k = 0;
      for (const q of [0, 1, W, W + 1]) { const c = 2 * (y * W + x) + q; if (l.g[c] > m) (m = l.g[c]), (k = c); }
      o[y * LL_W + x] = m;
      if (m > 1 && l.tipo) o[n + y * LL_W + x] = BLANCO[l.tipo[k]] ?? 0;
    }
    return (await comprimir(o)) as Buffer;
  }
  /** Los rayos de los cinco minutos anteriores a una imagen, con su recorrido. */
  rayos3d(t: number): Rayos3D | null {
    if (!this.d.formas || !this.recientes().some((x) => x.t === t)) return null;
    const desde = t - 5 * MIN, c = (v: number) => Math.round(v * 100);
    return { desde, hasta: t, rayos: this.d.formas(desde, t).map((r) => [Math.round((r.t - desde) / 100), ...(r.p.length ? r.p : [r.lon, r.lat]).map(c)]) };
  }

  // ---------- toda la zona, para volar por el mapa (shared/mapa3d.ts) ----------
  /** Imágenes ya comprimidas: las mismas para todos. La que se pide entera es solo la última. */
  private zips = new Map<string, Promise<Buffer | null>>();
  private guardar(k: string, hacer: () => Promise<Buffer | null>): Promise<Buffer | null> {
    let p = this.zips.get(k);
    if (!p) {
      p = hacer();
      void p.then((b) => b ?? this.zips.delete(k), () => this.zips.delete(k));
      this.zips.set(k, p);
      while (this.zips.size > 16) this.zips.delete(this.zips.keys().next().value!);
    }
    return p;
  }
  private recientes() {
    const fs = this.d.imagenes(), u = fs.at(-1);
    return u ? fs.filter((f) => u.t - f.t <= RELIEVE_MIN * MIN + 30_000) : [];
  }

  /** Qué hay para bajar: horas, núcleos, rayos y el perfil de cada lugar. */
  mapa(): Promise<Buffer | null> {
    const fs = this.recientes(), nub = this.d.nubes();
    if (!fs.length) return Promise.resolve(null);
    return this.guardar(`m${fs.at(-1)!.id},${nub?.t ?? ''},${Math.floor(Date.now() / MIN)}`, async () => {
      const G = SAT_GRID, perfil: number[] = [], r2 = (v: number) => Math.round(v * 100) / 100;
      for (let j = 0; j < PERFIL_H; j++)
        for (let i = 0; i < PERFIL_W; i++) {
          const p = this.d.perfil(Math.min(G.e, G.w + i * PERFIL), G.n - j * PERFIL);
          if (!p || !Object.values(p).every(Number.isFinite)) return null;
          perfil.push(Math.round(p.hTrop), Math.round(p.tTrop * 10) / 10, Math.round(p.h20));
        }
      const cuadros: Mapa3D['cuadros'] = [];
      for (const f of fs) {
        await new Promise((r) => setImmediate(r));
        cuadros.push({ id: f.id, t: f.t, n: ((await this.d.nucleos(f.id, f.t)) ?? []).map((n) => [r2(n.lon), r2(n.lat), Math.round(n.r ?? 14), Math.round(n.perMin * 10) / 10]) });
      }
      const desde = cuadros[0].t - 5 * MIN, xs: number[] = [];
      for (let t = desde; t < cuadros.at(-1)!.t + 11 * MIN; t += MIN)
        for (const x of this.d.rayos(t, t + MIN - 1) ?? []) if (x.lon > G.w && x.lon < G.e && x.lat > G.s && x.lat < G.n) xs.push(Math.round(x.lon * 100), Math.round(x.lat * 100), Math.round((x.t - desde) / 1000));
      const n = xs.length / 3, salto = Math.max(1, n / RAYOS_MAPA), rayos: number[] = [];
      for (let k = 0; k < n; k += salto) rayos.push(...xs.slice(Math.floor(k) * 3, Math.floor(k) * 3 + 3));
      // Este va sin comprimir: el servidor comprime todo lo que es JSON.
      return Buffer.from(JSON.stringify({ cuadros, perfil, nubes: nub?.t ?? null, desde, rayos } satisfies Mapa3D));
    });
  }
  /** Una imagen infrarroja completa (paso 1) o a la mitad (paso 2: el promedio de cada cuatro). */
  imagen(id: string, paso: 1 | 2): Promise<Buffer | null> {
    if (!this.recientes().some((f) => f.id === id)) return Promise.resolve(null);
    return this.guardar(`i${paso}${id}`, async () => {
      const ir = this.d.ir(id), { W, H } = SAT_GRID;
      if (!ir) return null;
      if (paso === 1) return comprimir(ir);
      const w = W >> 1, h = H >> 1, o = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = 2 * (y * W + x), a = ir[k], b = ir[k + 1], c = ir[k + W], d = ir[k + W + 1]; o[y * w + x] = a && b && c && d ? (a + b + c + d + 2) >> 2 : 0; }
      return comprimir(o);
    });
  }
  /** Altura y espesor medidos de la última imagen, uno atrás del otro. */
  medidas(t: number): Promise<Buffer | null> {
    const c = this.d.nubes();
    return c?.t === t ? this.guardar(`n${t}`, () => comprimir(Buffer.concat([c.alto, c.tau]))) : Promise.resolve(null);
  }
}
