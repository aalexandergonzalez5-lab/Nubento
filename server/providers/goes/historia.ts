/**
 * Las últimas 24 h de nubes y tormentas, en el disco del servidor: el infrarrojo de cada imagen (comprimido, ~0,7 MB) y lo
 * que se calculó de ella en su momento, con los rayos y los modelos de esa hora (después ya no se podría rehacer igual).
 * Qué imágenes se guardan: shared/historia.ts. En memoria queda solo la lista y las últimas que se miraron.
 */
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { deflate, inflateSync } from 'node:zlib';
import { SAT_GRID } from '../../../shared/satelite.ts';
import type { OtResponse } from '../../../shared/topes.ts';
import type { SatStormsResponse } from '../../../shared/tormentas-sat.ts';
import type { TrazaResponse } from '../../../shared/peligros.ts';
import { sirve } from '../../../shared/historia.ts';

const deflateP = promisify(deflate);
const ABIERTAS = 6;

export interface Calculado {
  tormentas: SatStormsResponse;
  topes: OtResponse;
  traza: TrazaResponse;
}

export class HistoriaSat {
  private dir: string;
  /** Hora de cada imagen guardada. */
  private horas = new Map<string, number>();
  private abiertas = new Map<string, Uint8Array>();
  private calc = new Map<string, Buffer>();
  readonly lista: Promise<void>;

  constructor(dir: string) {
    this.dir = dir;
    this.lista = this.cargar().catch(() => undefined);
  }

  private async cargar() {
    await mkdir(this.dir, { recursive: true });
    const ahora = Date.now();
    for (const f of await readdir(this.dir)) {
      const m = /^(\d{11})-(\d{13})\.(ir|calc)$/.exec(f);
      if (!m) continue;
      const t = Number(m[2]);
      if (!sirve(t, ahora)) await unlink(join(this.dir, f)).catch(() => undefined);
      else if (m[3] === 'ir') this.horas.set(m[1], t);
      else this.calc.set(m[1], await readFile(join(this.dir, f)));
    }
  }

  private async escribir(nombre: string, z: Buffer) {
    const f = join(this.dir, nombre);
    await writeFile(`${f}.tmp`, z);
    await rename(`${f}.tmp`, f);
  }

  tiene = (id: string) => this.horas.has(id);
  hora = (id: string) => this.horas.get(id) ?? null;
  /** Imágenes guardadas, de la más vieja a la más nueva. */
  imagenes = (): [string, number][] => [...this.horas].sort((a, b) => a[1] - b[1]);

  async guardar(id: string, t: number, ir: Uint8Array, ahora = Date.now()) {
    if (this.horas.has(id) || !sirve(t, ahora)) return;
    await this.escribir(`${id}-${t}.ir`, (await deflateP(ir, { level: 6 })) as Buffer);
    this.horas.set(id, t);
  }

  ir(id: string): Uint8Array | null {
    const hit = this.abiertas.get(id), t = this.horas.get(id);
    if (t === undefined) return null;
    let g = hit;
    if (!g) {
      try {
        g = new Uint8Array(inflateSync(readFileSync(join(this.dir, `${id}-${t}.ir`))));
        if (g.length !== SAT_GRID.W * SAT_GRID.H) throw new Error('tamaño');
      } catch {
        // Archivo cortado o borrado: se olvida (si todavía sirve, se vuelve a bajar).
        this.horas.delete(id);
        return null;
      }
    }
    this.abiertas.delete(id);
    this.abiertas.set(id, g);
    while (this.abiertas.size > ABIERTAS) this.abiertas.delete(this.abiertas.keys().next().value!);
    return g;
  }

  tieneCalculo = (id: string) => this.calc.has(id);
  async guardarCalculo(id: string, t: number, c: Calculado) {
    const z = (await deflateP(Buffer.from(JSON.stringify(c)), { level: 6 })) as Buffer;
    this.calc.set(id, z);
    await this.escribir(`${id}-${t}.calc`, z);
  }
  calculo(id: string): Calculado | null {
    const z = this.calc.get(id);
    return z ? (JSON.parse(inflateSync(z).toString('utf8')) as Calculado) : null;
  }

  async podar(ahora = Date.now()) {
    for (const [id, t] of [...this.horas]) {
      if (sirve(t, ahora)) continue;
      this.horas.delete(id);
      this.abiertas.delete(id);
      this.calc.delete(id);
      for (const x of ['ir', 'calc']) await unlink(join(this.dir, `${id}-${t}.${x}`)).catch(() => undefined);
    }
  }
}
