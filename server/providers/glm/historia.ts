/**
 * Los rayos de las últimas 24 h, minuto por minuto, en el disco del servidor (un archivo por hora). Un minuto entra recién
 * cuando llegaron todos sus archivos: si falta uno, ese minuto queda sin dato, no en cero.
 *
 * Formato (el mismo en el disco y al navegador), en enteros de 16 bits: [minuto de la hora, cuántos, y por cada rayo:
 * longitud × 100, latitud × 100, centésimas de segundo desde el inicio del minuto]. 0,01° (~1 km) sobra: el sensor ve
 * cuadros de ~8–14 km.
 */
import { appendFile, mkdir, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { Flash } from './parse.ts';

const MIN = 60_000;
const HORAS = 25;
/** Tope por minuto (cabe en el entero de 16 bits; muy por encima de lo que se vio en la región). */
const TOPE = 30_000;

export class HistoriaRayos {
  private dir: string;
  private mins = new Map<number, Int16Array>();
  readonly lista: Promise<void>;

  constructor(dir: string) {
    this.dir = dir;
    this.lista = this.cargar().catch(() => undefined);
  }

  private async cargar() {
    await mkdir(this.dir, { recursive: true });
    const corte = Math.floor(Date.now() / 3_600_000) - HORAS;
    for (const f of await readdir(this.dir)) {
      const h = Number(/^(\d{6})\.ray$/.exec(f)?.[1]);
      if (!h) continue;
      if (h < corte) {
        await unlink(join(this.dir, f)).catch(() => undefined);
        continue;
      }
      const b = await readFile(join(this.dir, f)), a = new Int16Array(new Uint8Array(b).buffer, 0, b.length >> 1);
      for (let i = 0; i + 1 < a.length; ) {
        const fin = i + 2 + a[i + 1] * 3;
        // Se cortó la luz a mitad de una escritura: lo que sigue no se entiende.
        if (a[i] < 0 || a[i] > 59 || a[i + 1] < 0 || fin > a.length) break;
        this.mins.set(h * 60 + a[i], a.slice(i + 2, fin));
        i = fin;
      }
    }
  }

  tiene = (min: number) => this.mins.has(min);

  async guardar(min: number, xs: Flash[]) {
    const n = Math.min(TOPE, xs.length), a = new Int16Array(2 + n * 3);
    a[0] = min % 60;
    a[1] = n;
    for (let i = 0; i < n; i++) {
      a[2 + i * 3] = Math.round(xs[i].lon * 100);
      a[3 + i * 3] = Math.round(xs[i].lat * 100);
      a[4 + i * 3] = Math.max(0, Math.min(5999, Math.floor((xs[i].t - min * MIN) / 10)));
    }
    this.mins.set(min, a.slice(2));
    await appendFile(join(this.dir, `${Math.floor(min / 60)}.ray`), Buffer.from(a.buffer));
  }

  /** Rayos entre dos horas, o null si falta algún minuto. */
  entre(desde: number, hasta: number): Flash[] | null {
    const out: Flash[] = [];
    for (let m = Math.floor(desde / MIN); m * MIN < hasta; m++) {
      const a = this.mins.get(m);
      if (!a) return null;
      for (let i = 0; i < a.length; i += 3) {
        const t = m * MIN + a[i + 2] * 10;
        if (t >= desde && t <= hasta) out.push({ lon: a[i] / 100, lat: a[i + 1] / 100, t, energyFj: 0 });
      }
    }
    return out;
  }

  /** Una hora entera (número de hora desde 1970) en el formato de arriba. */
  hora(h: number): Uint8Array {
    const ms = Array.from({ length: 60 }, (_, i) => h * 60 + i).filter((m) => this.mins.has(m));
    const out = new Int16Array(ms.reduce((s, m) => s + 2 + this.mins.get(m)!.length, 0));
    let k = 0;
    for (const m of ms) {
      const a = this.mins.get(m)!;
      out[k] = m % 60;
      out[k + 1] = a.length / 3;
      out.set(a, k + 2);
      k += 2 + a.length;
    }
    return new Uint8Array(out.buffer);
  }

  async podar(ahora = Date.now()) {
    const corte = Math.floor(ahora / 3_600_000) - HORAS, viejas = new Set<number>();
    for (const m of [...this.mins.keys()]) if (m < corte * 60) (viejas.add(Math.floor(m / 60)), this.mins.delete(m));
    for (const h of viejas) await unlink(join(this.dir, `${h}.ray`)).catch(() => undefined);
  }
}
