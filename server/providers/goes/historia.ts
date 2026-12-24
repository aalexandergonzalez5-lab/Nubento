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
import { BARRIDO_MS, derecho } from '../../../shared/paralaje.ts';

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
  /** Guardadas antes de poner cada nube en su lugar (archivos .ir, con la hora del disco): se pasan solas a .nub. */
  private torcidas = new Map<string, string>();
  private abiertas = new Map<string, Uint8Array>();
  private calc = new Map<string, Buffer>();
  readonly lista: Promise<void>;

  constructor(dir: string) {
    this.dir = dir;
    this.lista = this.cargar().catch(() => undefined);
    void this.lista.then(() => this.enderezar()).catch(() => undefined);
  }

  private async cargar() {
    await mkdir(this.dir, { recursive: true });
    const ahora = Date.now();
    for (const f of await readdir(this.dir)) {
      const m = /^(\d{11})-(\d{13})\.(ir|nub|calc)$/.exec(f);
      if (!m) continue;
      const t = Number(m[2]);
      if (!sirve(t, ahora)) await unlink(join(this.dir, f)).catch(() => undefined);
      else if (m[3] === 'nub') this.horas.set(m[1], t);
      else if (m[3] === 'ir') this.torcidas.set(m[1], f);
      else this.calc.set(m[1], await readFile(join(this.dir, f)));
    }
    for (const [id, f] of this.torcidas) if (!this.horas.has(id)) this.horas.set(id, Number(f.slice(12, 25)) + BARRIDO_MS);
      else (this.torcidas.delete(id), await unlink(join(this.dir, f)).catch(() => undefined));
  }

  private async enderezar() {
    for (const [id, f] of this.torcidas) {
      // De a una y con pausa: son ~0,2 s cada una.
      await new Promise((r) => setTimeout(r, 150));
      if (this.ir(id)) await this.escribir(`${id}-${this.horas.get(id)}.nub`, (await deflateP(this.ir(id)!, { level: 6 })) as Buffer);
      this.torcidas.delete(id);
      await unlink(join(this.dir, f)).catch(() => undefined);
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
    await this.escribir(`${id}-${t}.nub`, (await deflateP(ir, { level: 6 })) as Buffer);
    this.horas.set(id, t);
  }

  ir(id: string): Uint8Array | null {
    const hit = this.abiertas.get(id), t = this.horas.get(id);
    if (t === undefined) return null;
    let g = hit;
    if (!g) {
      try {
        const vieja = this.torcidas.get(id);
        g = new Uint8Array(inflateSync(readFileSync(join(this.dir, vieja ?? `${id}-${t}.nub`))));
        if (g.length !== SAT_GRID.W * SAT_GRID.H) throw new Error('tamaño');
        if (vieja) g = derecho(g);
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
      for (const x of ['nub', 'calc']) await unlink(join(this.dir, `${id}-${t}.${x}`)).catch(() => undefined);
    }
  }
}
