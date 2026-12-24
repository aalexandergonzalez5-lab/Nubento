/**
 * Los megarrayos (100 km o más, largos.ts) de las últimas 24 h, para verlos en la barra de tiempo y en las animaciones. Un
 * archivo por hora y una línea por minuto, también si no hubo ninguno: un minuto sin línea es un minuto sin dato. A las
 * 25 h se borra solo.
 */
import { appendFile, mkdir, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { LongFlashMark } from '../../../shared/rayos.ts';

const MIN = 60_000, HORAS = 25;

export class HistoriaLargos {
  private dir: string;
  private mins = new Map<number, LongFlashMark[]>();
  readonly lista: Promise<void>;

  constructor(dir: string) {
    this.dir = dir;
    this.lista = this.cargar().catch(() => undefined);
  }

  private async cargar() {
    await mkdir(this.dir, { recursive: true });
    const corte = Math.floor(Date.now() / 3_600_000) - HORAS;
    for (const f of await readdir(this.dir)) {
      const h = Number(/^(\d{6})\.meg$/.exec(f)?.[1]);
      if (!h) continue;
      if (h < corte) {
        await unlink(join(this.dir, f)).catch(() => undefined);
        continue;
      }
      for (const l of (await readFile(join(this.dir, f), 'utf8')).split('\n')) {
        try {
          const x = JSON.parse(l) as { m: number; f: LongFlashMark[] };
          this.mins.set(x.m, x.f);
        } catch {
          // Renglón vacío o cortado a mitad de una escritura.
        }
      }
    }
  }

  tiene = (min: number) => this.mins.has(min);

  async guardar(min: number, xs: LongFlashMark[]) {
    this.mins.set(min, xs);
    // El salto va adelante: si la escritura anterior quedó cortada, no arruina esta.
    await appendFile(join(this.dir, `${Math.floor(min / 60)}.meg`), `\n${JSON.stringify({ m: min, f: xs })}`);
  }

  /** Los que empezaron entre dos horas (ms). */
  entre(desde: number, hasta: number): LongFlashMark[] {
    const out: LongFlashMark[] = [];
    for (let m = Math.floor(desde / MIN); m * MIN < hasta; m++) for (const f of this.mins.get(m) ?? []) {
      const t = Date.parse(f.t);
      if (t >= desde && t < hasta) out.push(f);
    }
    return out;
  }

  /** Hasta dónde se puede ir para atrás desde `t` sin que falte un minuto. */
  corrido(t: number): number {
    let m = Math.floor(t / MIN);
    while (this.mins.has(m - 1)) m--;
    return m * MIN;
  }

  async podar(ahora = Date.now()) {
    const corte = Math.floor(ahora / 3_600_000) - HORAS, viejas = new Set<number>();
    for (const m of [...this.mins.keys()]) if (m < corte * 60) (viejas.add(Math.floor(m / 60)), this.mins.delete(m));
    for (const h of viejas) await unlink(join(this.dir, `${h}.meg`)).catch(() => undefined);
  }
}
