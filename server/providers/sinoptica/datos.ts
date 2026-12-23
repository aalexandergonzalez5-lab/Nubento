/** Los campos del ECMWF que hacen falta (datos abiertos, CC BY 4.0, copia oficial en Google Cloud), paso por paso. */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { contours } from 'd3-contour';
import { decodeGrib2 } from '../gfs/grib2.ts';
import type { Net } from '../modelos/fuentes.ts';
import { HORA_MS, type CartaHora, type CartaLineas, type Frente } from '../../../shared/sinoptica.ts';
import { cartaHora, entre, lineasDe, persistentes, twDe, type Campos } from './carta.ts';
import { guiar, type Guia } from './oficial.ts';
import { limite, NI, NJ, tomar } from './grilla.ts';

const url = (run: Date, h: number, ext: string) => {
  const d = run.toISOString().slice(0, 10).replaceAll('-', ''), hh = run.toISOString().slice(11, 13);
  return `https://storage.googleapis.com/ecmwf-open-data/${d}/${hh}z/ifs/0p25/oper/${d}${hh}0000-${h}h-oper-fc.${ext}`;
};
const QUE = [['msl'], ['sp'], ['t', 850], ['q', 850], ['u', 850], ['v', 850], ['u', 250], ['v', 250]] as const;

/** ¿La corrida ya tiene ese paso? */
export const existe = async (net: Net, run: Date, h: number) => (await net.text(url(run, h, 'index'))) !== null;

export async function bajarPaso(net: Net, run: Date, h: number): Promise<Campos> {
  const idx = await net.text(url(run, h, 'index'));
  if (!idx) throw new Error(`ECMWF: falta el paso ${h} h`);
  const es = idx.trim().split('\n').map((l) => JSON.parse(l) as { param: string; levtype: string; levelist?: string; _offset: number; _length: number });
  const [msl, sp, t, q, u, v, uj, vj] = await Promise.all(
    QUE.map(async ([p, n]) => {
      const e = es.find((x) => x.param === p && (n ? x.levtype === 'pl' && Number(x.levelist) === n : x.levtype === 'sfc'));
      if (!e) throw new Error(`ECMWF: falta ${p}${n ?? ''}`);
      return tomar(decodeGrib2(await net.bytes(url(run, h, 'grib2'), [e._offset, e._offset + e._length - 1]), limite));
    }),
  );
  return { mar: msl.map((x) => x / 100), suelo: sp.map((x) => x / 100), tw: twDe(t, q), u, v, chorro: uj.map((x, i) => Math.hypot(x, vj[i])) };
}

const poligonos = (a: Float32Array, v: number) =>
  contours()
    .size([NI, NJ])
    .contour(a as unknown as number[], v)
    .coordinates.flatMap((p) => p.map((r) => r.map(([x, y]): [number, number] => [x - 0.5, y - 0.5])));

export interface Carta {
  hora: CartaHora;
  lineas: CartaLineas;
}
/** Lo que guía los frentes: boletines, los que ya venían moviéndose, y dónde guardar los campos para no bajarlos dos veces. */
export interface Extra {
  guias?: Guia[];
  previos?: Frente[];
  carpeta?: string | null;
}
/** Un paso guardado de la corrida, o bajado y guardado. */
async function paso(net: Net, run: Date, h: number, carpeta?: string | null): Promise<Campos> {
  if (!carpeta) return bajarPaso(net, run, h);
  const f = join(carpeta, `${run.toISOString().slice(0, 13)}-${h}.bin`);
  try {
    return deserialize(await readFile(f)) as Campos;
  } catch {
    const c = await bajarPaso(net, run, h);
    await writeFile(f, serialize(c)).catch(() => {});
    return c;
  }
}

/** Todas las horas de `desde` a `hasta` (horas de la corrida, múltiplos de 3). */
export async function calcular(net: Net, run: Date, desde: number, hasta: number, x: Extra = {}): Promise<Carta[]> {
  const out: Carta[] = [], pasos: Campos[] = [];
  if (x.carpeta) {
    await mkdir(x.carpeta, { recursive: true });
    // Solo sirve la última corrida.
    for (const f of await readdir(x.carpeta)) if (!f.startsWith(run.toISOString().slice(0, 13))) await rm(join(x.carpeta, f), { force: true });
  }
  const una = (h: number, c: Campos) => out.push({ hora: cartaHora(run.getTime() + h * HORA_MS, c), lineas: lineasDe(c, poligonos) });
  let a = await paso(net, run, desde, x.carpeta);
  pasos.push(a);
  una(desde, a);
  for (let h = desde + 3; h <= hasta; h += 3) {
    const b = await paso(net, run, h, x.carpeta);
    pasos.push(b);
    for (const k of [1, 2, 3]) una(h - 3 + k, k === 3 ? b : entre(a, b, k / 3));
    a = b;
  }
  let ult: [number, Campos] | null = null;
  const campos = (i: number): Campos => {
    if (ult?.[0] !== i) ult = [i, i % 3 ? entre(pasos[Math.floor(i / 3)], pasos[Math.floor(i / 3) + 1], (i % 3) / 3) : pasos[i / 3]];
    return ult[1];
  };
  const hs = guiar(persistentes(out.map((x) => x.hora)), campos, x.guias ?? [], x.previos);
  return out.map((x, i) => ({ ...x, hora: hs[i] }));
}
