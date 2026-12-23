/** Los campos del ECMWF que hacen falta (datos abiertos, CC BY 4.0, copia oficial en Google Cloud), paso por paso. */
import { contours } from 'd3-contour';
import { decodeGrib2 } from '../gfs/grib2.ts';
import type { Net } from '../modelos/fuentes.ts';
import { HORA_MS, type CartaHora, type CartaLineas } from '../../../shared/sinoptica.ts';
import { cartaHora, entre, lineasDe, persistentes, twDe, type Campos } from './carta.ts';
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
/** Todas las horas de `desde` a `hasta` (horas de la corrida, múltiplos de 3). */
export async function calcular(net: Net, run: Date, desde: number, hasta: number): Promise<Carta[]> {
  const out: Carta[] = [];
  const una = (h: number, c: Campos) => out.push({ hora: cartaHora(run.getTime() + h * HORA_MS, c), lineas: lineasDe(c, poligonos) });
  let a = await bajarPaso(net, run, desde);
  una(desde, a);
  for (let h = desde + 3; h <= hasta; h += 3) {
    const b = await bajarPaso(net, run, h);
    for (const k of [1, 2, 3]) una(h - 3 + k, k === 3 ? b : entre(a, b, k / 3));
    a = b;
  }
  const hs = persistentes(out.map((x) => x.hora));
  return out.map((x, i) => ({ ...x, hora: hs[i] }));
}
