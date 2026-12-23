/** Mapas por nivel (shared/campos.ts): un archivo por hora del modelo, en el disco del servidor, con lo de las últimas 24 h. */
import { access, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { BYTES, ORDEN, PARTES, SIN, type Parte } from '../../../shared/campos.ts';
import { gradiente, N, suavizar } from './grilla.ts';

const comprimir = promisify(gzip);
/** Campos del modelo ya en la grilla, por nombre («u850», «2d»). */
export type Crudos = Record<string, Float32Array>;
const nombre = (t: number, run: number) => `${t / 3600_000}-${run / 3600_000}.bin`;

export function armar(c: Crudos): Uint8Array {
  const suelo = c.sp.map((x) => x / 100), out = new Int16Array(N * ORDEN.length);
  const [, dudy] = gradiente(c.u500), [dvdx] = gradiente(c.v500);
  const C = (x: number) => x - 273.15;
  /** Cada parte, con el nivel que tiene que quedar arriba del suelo (hPa) y cuánto se suaviza. */
  const de: Record<Parte, [Float32Array, number, number]> = {
    u10: [c['10u'], 0, 1], v10: [c['10v'], 0, 1], u925: [c.u925, 925, 1], v925: [c.v925, 925, 1], u850: [c.u850, 850, 1], v850: [c.v850, 850, 1],
    u700: [c.u700, 700, 1], v700: [c.v700, 700, 1], u500: [c.u500, 0, 1], v500: [c.v500, 0, 1], u250: [c.u250, 0, 1], v250: [c.v250, 0, 1],
    t850: [c.t850.map(C), 850, 1], t500: [c.t500.map(C), 0, 2], gh500: [c.gh500, 0, 4], rocio: [c['2d'].map(C), 0, 0], agua: [c.tcwv, 0, 0], cape: [c.mucape, 0, 1],
    // En el hemisferio sur las bajas giran con vorticidad negativa: se da vuelta para que «más» sea más giro.
    giro: [dvdx.map((x, i) => -(x - dudy[i]) * 1e5), 0, 4],
  };
  ORDEN.forEach((p, k) => {
    const [a, nivel, n] = de[p], s = n ? suavizar(a, n) : a, e = PARTES[p];
    // Con el suelo más arriba que el nivel (la cordillera) ese valor es un relleno del modelo, no aire.
    for (let i = 0; i < N; i++) out[k * N + i] = suelo[i] < nivel || !Number.isFinite(s[i]) ? SIN : Math.round(s[i] * e);
  });
  return new Uint8Array(out.buffer);
}

export const hayMapa = (dir: string, t: number, run: number) => access(join(dir, nombre(t, run))).then(() => true, () => false);
export async function guardarMapa(dir: string, t: number, run: number, b: Uint8Array) {
  const f = join(dir, nombre(t, run));
  await writeFile(`${f}.tmp`, b);
  await rename(`${f}.tmp`, f);
}

export class Mapas {
  readonly dir: string;
  /** Hora → la corrida más nueva que la tiene. */
  private hay = new Map<number, number>();
  private listos = new Map<string, Uint8Array>();
  constructor(dir: string) {
    this.dir = dir;
  }
  /** Mira qué hay en el disco y borra lo viejo (más de `desde`) y lo que otra corrida reemplazó. */
  async revisar(desde: number) {
    const hay = new Map<number, number>(), fs = (await readdir(this.dir).catch(() => [])).flatMap((f) => {
      const m = /^(\d+)-(\d+)\.bin$/.exec(f);
      return m ? [{ f, t: +m[1] * 3600_000, run: +m[2] * 3600_000 }] : [];
    });
    for (const x of fs) if (x.t >= desde && x.run > (hay.get(x.t) ?? 0)) hay.set(x.t, x.run);
    this.hay = hay;
    for (const x of fs) if (hay.get(x.t) !== x.run) await rm(join(this.dir, x.f), { force: true });
  }
  tiene = (t: number, run?: number) => (run === undefined ? this.hay.has(t) : this.hay.get(t) === run);

  /** Los valores de esas partes a esa hora, para hacer cuentas (NaN: sin dato); null si no están. */
  async valores(t: number, partes: Parte[]): Promise<Record<string, Float32Array> | null> {
    const run = this.hay.get(t), h = run ? await open(join(this.dir, nombre(t, run))).catch(() => null) : null;
    if (!h) return null;
    try {
      const out: Record<string, Float32Array> = {};
      for (const p of partes) {
        const b = new Int16Array(N);
        await h.read(new Uint8Array(b.buffer), 0, BYTES, ORDEN.indexOf(p) * BYTES);
        out[p] = Float32Array.from(b, (x) => (x === SIN ? NaN : x / PARTES[p]));
      }
      return out;
    } finally {
      await h.close();
    }
  }

  /** Esas partes de esa hora, seguidas y comprimidas con gzip; null si no están. */
  async leer(t: number, partes: Parte[]): Promise<Uint8Array | null> {
    const run = this.hay.get(t), k = `${t}|${run}|${partes}`;
    if (!run) return null;
    const ya = this.listos.get(k);
    if (ya) return ya;
    const h = await open(join(this.dir, nombre(t, run))).catch(() => null);
    if (!h) return null;
    try {
      const b = new Uint8Array(BYTES * partes.length);
      for (const [i, p] of partes.entries()) await h.read(b, i * BYTES, BYTES, ORDEN.indexOf(p) * BYTES);
      const z = await comprimir(b);
      this.listos.set(k, z);
      while (this.listos.size > 120) this.listos.delete(this.listos.keys().next().value!);
      return z;
    } finally {
      await h.close();
    }
  }
}
