/** Las nubes de toda la zona para volar en 3D: primero la última imagen; la historia, solo si se la pide. */
import { LL_H, LL_W, type Mapa3D, type Nombrada } from '../../shared/mapa3d.ts';
import { MOV_H, MOV_PASO, MOV_U, MOV_W } from '../../shared/movimiento.ts';
import { SAT_REGION } from '../../shared/satelite.ts';
import { liviano } from '../map/fluidez.ts';
import type { Hecho, Pedido } from './region.worker.ts';

export interface CuadroRegion { t: number; W: number; H: number; d: Uint8Array; n: Mapa3D['cuadros'][number]['n']; topes: number[]; /** Lluvia estimada: código y cuánto tiene de nieve. */ ll: { W: number; H: number; d: Uint8Array } | null }
export class Region {
  m!: Mapa3D;
  cuadros: CuadroRegion[] = [];
  nombres: Nombrada[] = [];
  /** Grados que se corren las nubes por imagen (este, norte), de norte a sur. */
  mov: Float32Array | null = null;
  private w = new Worker(new URL('./region.worker.ts', import.meta.url), { type: 'module' });
  private n = 0;
  private esperan = new Map<number, { ok: (r: Hecho) => void; no: (e: Error) => void }>();
  private conHistoria: Promise<void> | null = null;

  constructor() {
    this.w.onmessage = ({ data }: MessageEvent<{ n: number; r?: Hecho; error?: string }>) => {
      const e = this.esperan.get(data.n);
      this.esperan.delete(data.n);
      if (data.r) e?.ok(data.r);
      else e?.no(new Error(data.error));
    };
    this.w.onerror = (x) => { for (const e of this.esperan.values()) e.no(new Error(x.message)); this.esperan.clear(); };
  }
  private async uno(c: Mapa3D['cuadros'][number], paso: 1 | 2, medido: boolean): Promise<CuadroRegion> {
    const r = await new Promise<Hecho>((ok, no) => {
      const n = ++this.n;
      this.esperan.set(n, { ok, no });
      this.w.postMessage({ n, id: c.id, paso, perfil: this.m.perfil, nucleos: c.n, nubes: medido ? this.m.nubes : null } satisfies Pedido);
    });
    if (medido) this.nombres = r.nombres;
    return { t: c.t, W: r.W, H: r.H, d: r.datos, n: c.n, topes: r.topes, ll: r.ll && { W: LL_W, H: LL_H, d: r.ll } };
  }
  async abrir(): Promise<void> {
    const f = await fetch('/api/satelite/mapa3d');
    if (!f.ok) throw new Error('El satélite todavía no mandó la imagen. Probá en un rato.');
    this.m = (await f.json()) as Mapa3D;
    this.cuadros = [await this.uno(this.m.cuadros.at(-1)!, liviano() ? 2 : 1, true).catch(() => { throw new Error('No se pudo bajar la imagen del satélite. Probá en un rato.'); })];
  }
  get tieneHistoria() {
    return this.cuadros.length > 1;
  }
  /** La última hora y media, a la mitad del detalle. `avance`: de 0 a 1. */
  historia(avance: (k: number) => void): Promise<void> {
    return (this.conHistoria ??= this.bajarHistoria(avance).catch((e) => { this.conHistoria = null; throw e; }));
  }
  private async bajarHistoria(avance: (k: number) => void) {
    // En equipos modestos, una imagen de cada dos.
    const todas = this.m.cuadros.slice(0, -1), cs = todas.filter((_, k) => !liviano() || (todas.length - k) % 2 === 0), out: CuadroRegion[] = [];
    let hechos = 0;
    const movs = this.traerMov(todas.concat(this.m.cuadros.at(-1)!));
    for (const x of await Promise.all(cs.map((c) => this.uno(c, 2, false).catch(() => null).then((r) => (avance(++hechos / cs.length), r))))) if (x) out.push(x);
    if (!out.length) throw new Error('No se pudieron bajar las imágenes anteriores. Probá de nuevo.');
    const salto = todas.length / Math.max(1, cs.length);
    this.mov = (await movs)?.map((v) => v * salto) ?? null;
    this.cuadros = [...out, this.cuadros.at(-1)!];
  }
  private async traerMov(cs: { t: number }[]): Promise<Float32Array | null> {
    const xs = (await Promise.all([1, 3, 5].map(async (k) => {
      const a = cs.at(-k - 1), b = cs.at(-k);
      if (!a || !b) return null;
      const r = await fetch(`/api/satelite/movimiento?a=${a.t}&b=${b.t}`).catch(() => null);
      return r?.ok ? new Int8Array(await r.arrayBuffer()) : null;
    }))).filter((x): x is Int8Array<ArrayBuffer> => x?.length === MOV_W * MOV_H * 2);
    return xs.length ? Float32Array.from({ length: MOV_W * MOV_H * 2 }, (_, i) => (xs.reduce((s, x) => s + x[i], 0) / xs.length) * MOV_U) : null;
  }
  /** Celda de la lluvia que cae en un lugar, y la más fuerte a menos de `km`: código y cuánto tiene de nieve. */
  lluviaEn(q: CuadroRegion, lon: number, lat: number, km = 0): [number, number] {
    if (!q.ll) return [0, 0];
    const st = (SAT_REGION.e - SAT_REGION.w) / LL_W, i0 = Math.floor((lon - SAT_REGION.w) / st), j0 = Math.floor((SAT_REGION.n - lat) / st), n = Math.round(km / (111.32 * st));
    let c = 0, b = 0;
    for (let j = Math.max(0, j0 - n); j <= Math.min(LL_H - 1, j0 + n); j++) for (let i = Math.max(0, i0 - n); i <= Math.min(LL_W - 1, i0 + n); i++) { const k = (j * LL_W + i) * 2; if (q.ll.d[k] > c) (c = q.ll.d[k]), (b = q.ll.d[k + 1]); }
    return [c, b];
  }
  /** Lo que se corre una nube por imagen en ese lugar (grados). */
  movEn(lon: number, lat: number): [number, number] {
    if (!this.mov) return [0, 0];
    const i = Math.max(0, Math.min(MOV_W - 1, Math.floor((lon - SAT_REGION.w) / MOV_PASO))), j = Math.max(0, Math.min(MOV_H - 1, Math.floor((SAT_REGION.n - lat) / MOV_PASO))), k = (j * MOV_W + i) * 2;
    return [this.mov[k], this.mov[k + 1]];
  }
  cerrar() {
    this.w.terminate();
  }
}
