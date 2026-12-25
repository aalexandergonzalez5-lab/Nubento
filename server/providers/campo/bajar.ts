/**
 * Lo que hace falta para seguir el campo y el peligro de incendio: temperatura, humedad, viento y lluvia cerca del suelo.
 * Del ECMWF también los meses anteriores: la copia de Google Cloud guarda todas las corridas.
 */
import { decodeGrib2 } from '../gfs/grib2.ts';
import type { Net } from '../modelos/fuentes.ts';
import { N, nearestIndex, regionLimit, sampleIndex, sampleRegular } from '../modelos/region.ts';
import { humedadDe } from '../../../shared/estaciones.ts';

const NONE = -32768, DAY = 86400_000;
export const LISTA = ['te', 'hu', 'u', 'v', 'mm'] as const;
export type Clave = (typeof LISTA)[number];
/** Todo × 10: °C, %, m/s y mm caídos en ese paso. */
export interface Paso { h: number; dt: number; c: Record<Clave, Int16Array> }
export const entero = (f: ArrayLike<number>, k = 10) => Int16Array.from({ length: N }, (_, i) => (Number.isFinite(f[i]) ? Math.max(-32767, Math.min(32767, Math.round(f[i] * k))) : NONE));
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const ymd = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;

export async function deA<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

type Campos = Map<string, Float32Array>;
const EC = 'https://storage.googleapis.com/ecmwf-open-data';
const urlEc = (run: Date, h: number, ext: string) => `${EC}/${ymd(run)}/${pad(run.getUTCHours())}z/ifs/0p25/oper/${ymd(run)}${pad(run.getUTCHours())}0000-${h}h-oper-fc.${ext}`;
export async function camposEc(net: Net, run: Date, h: number, que: string[]): Promise<Campos> {
  const idx = await net.text(urlEc(run, h, 'index'));
  if (!idx) throw new Error(`ECMWF: falta el paso ${h} h de ${ymd(run)}`);
  const xs = idx.trim().split('\n').map((l) => JSON.parse(l) as { param: string; levtype: string; _offset: number; _length: number }), got: Campos = new Map();
  await deA(que, 3, async (p) => {
    const e = xs.find((x) => x.param === p && x.levtype === 'sfc');
    if (!e) throw new Error(`ECMWF: falta ${p}`);
    got.set(p, sampleRegular(decodeGrib2(await net.bytes(urlEc(run, h, 'grib2'), [e._offset, e._offset + e._length - 1]), regionLimit)));
  });
  return got;
}
const humedad = (t: Float32Array, d: Float32Array) => t.map((x, i) => humedadDe(x - 273.15, d[i] - 273.15));

export type IdCampo = 'ecmwf' | 'gfs' | 'icon';
const cada3 = (a: number, z: number) => Array.from({ length: Math.floor((z - a) / 3) + 1 }, (_, k) => a + k * 3);
/** Pasos: cada 3 h mientras el modelo lo da y después cada 6. El ICON va cada 6 desde el tercer día: cada campo es un archivo de todo el mundo. */
export const PASOS: Record<IdCampo, number[]> = {
  ecmwf: [...cada3(3, 144), 150, 156, 162, 168],
  gfs: cada3(3, 168),
  icon: [...cada3(3, 72), 78, 84, 90, 96, 102, 108, 114, 120],
};
export const NOMBRE: Record<IdCampo, string> = { ecmwf: 'ECMWF', gfs: 'GFS', icon: 'ICON' };

/** Un paso con la lluvia acumulada desde el comienzo de la corrida. */
type Leer = (run: Date, h: number) => Promise<Record<Clave, Float32Array>>;
export function lector(id: IdCampo, net: Net): Leer {
  if (id === 'ecmwf')
    return async (run, h) => {
      const g = await camposEc(net, run, h, ['2t', '2d', '10u', '10v', 'tp']);
      return { te: g.get('2t')!.map((x) => x - 273.15), hu: humedad(g.get('2t')!, g.get('2d')!), u: g.get('10u')!, v: g.get('10v')!, mm: g.get('tp')!.map((x) => x * 1000) };
    };
  if (id === 'gfs')
    return async (run, h) => {
      const hh = pad(run.getUTCHours()), url = `https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.${ymd(run)}/${hh}/atmos/gfs.t${hh}z.pgrb2.0p50.f${pad(h, 3)}`, idx = await net.text(`${url}.idx`);
      if (!idx) throw new Error(`GFS: falta el paso ${h} h`);
      const xs = idx.trim().split('\n').map((l) => l.split(':')), got: Campos = new Map();
      const jobs = [['te', 'TMP:2 m above ground:'], ['hu', 'RH:2 m above ground:'], ['u', 'UGRD:10 m above ground:'], ['v', 'VGRD:10 m above ground:'], ['mm', h % 24 ? `APCP:surface:0-${h} hour acc` : `APCP:surface:0-${h / 24} day acc`]];
      await deA(jobs, 3, async ([k, clave]) => {
        const q = xs.findIndex((p) => `${p[3]}:${p[4]}:${p[5]}`.startsWith(clave));
        if (q < 0) throw new Error(`GFS: falta ${clave}`);
        got.set(k, sampleRegular(decodeGrib2(await net.bytes(url, [Number(xs[q][1]), xs[q + 1] ? Number(xs[q + 1][1]) - 1 : Number(xs[q][1]) + 5_000_000]))));
      });
      return { te: got.get('te')!.map((x) => x - 273.15), hu: got.get('hu')!, u: got.get('u')!, v: got.get('v')!, mm: got.get('mm')! };
    };
  let grid: Promise<Int32Array> | null = null;
  return async (run, h) => {
    const f = async (v: string, q = h) => decodeGrib2(await net.bytes(`https://opendata.dwd.de/weather/nwp/v1/m/icon/p/${v}/r/${run.toISOString().slice(0, 13)}%3A00/s/PT${pad(q, 3)}H00M.grib2`)).values;
    const idx = await (grid ??= Promise.all([f('CLAT', 0), f('CLON', 0)]).then(([a, b]) => nearestIndex(a, b))), got: Campos = new Map();
    await deA(['T_2M', 'TD_2M', 'U_10M', 'V_10M', 'TOT_PREC'], 2, async (v) => void got.set(v, sampleIndex(await f(v), idx)));
    return { te: got.get('T_2M')!.map((x) => x - 273.15), hu: humedad(got.get('T_2M')!, got.get('TD_2M')!), u: got.get('U_10M')!, v: got.get('V_10M')!, mm: got.get('TOT_PREC')! };
  };
}
/** La última corrida de las 00 UTC que ya está completa: con una por día alcanza. */
export async function ultimaCorrida(id: IdCampo, net: Net, now: number): Promise<Date | null> {
  for (let k = 0; k < 3; k++) {
    const run = new Date(Math.floor(now / DAY) * DAY - k * DAY), h = PASOS[id].at(-1)!;
    const u = id === 'ecmwf' ? urlEc(run, h, 'index') : id === 'gfs' ? `https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.${ymd(run)}/00/atmos/gfs.t00z.pgrb2.0p50.f${h}.idx` : `https://opendata.dwd.de/weather/nwp/v1/m/icon/p/TOT_PREC/r/${run.toISOString().slice(0, 13)}%3A00/s/`;
    const t = await net.text(u).catch(() => null);
    if (t && (id !== 'icon' || t.includes(`PT${pad(h, 3)}H00M`))) return run;
  }
  return null;
}
export async function bajarCorrida(id: IdCampo, net: Net, run: Date): Promise<Paso[]> {
  const lee = lector(id, net), hs = PASOS[id], crudo = new Map<number, Record<Clave, Float32Array>>();
  await deA(hs, 3, async (h) => void crudo.set(h, await lee(run, h)));
  return hs.map((h, k) => {
    const c = crudo.get(h)!, antes = k ? crudo.get(hs[k - 1])!.mm : null;
    return { h, dt: h - (k ? hs[k - 1] : 0), c: { te: entero(c.te), hu: entero(c.hu), u: entero(c.u), v: entero(c.v), mm: entero(c.mm.map((x, i) => Math.max(0, x - (antes ? antes[i] : 0)))) } };
  });
}

/** Un día que ya pasó, con la corrida de esa misma mañana. Todo × 10. */
export interface DiaCrudo { dia: string; tn: Int16Array; tx: Int16Array; /** Mediodía solar. */ te: Int16Array; hu: Int16Array; vi: Int16Array; /** Hasta las 15 h, y desde ahí hasta las 21. */ mm: Int16Array; mmTarde: Int16Array }
export async function bajarDia(net: Net, dia: string): Promise<DiaCrudo> {
  const run = new Date(`${dia}T00:00:00Z`);
  // Hora de Argentina: 6 de la mañana, 12, 15 y 21. El mediodía solar cae entre las 12 y las 15.
  const [a, m, t, n] = await Promise.all([camposEc(net, run, 9, ['2t']), camposEc(net, run, 15, ['2t', '2d', '10u', '10v']), camposEc(net, run, 18, ['2t', '2d', '10u', '10v', 'tp']), camposEc(net, run, 24, ['tp'])]);
  const g = (x: Campos, k: string) => x.get(k)!, medio = (x: Float32Array, y: Float32Array) => x.map((q, i) => (q + y[i]) / 2);
  const vi = (x: Campos) => g(x, '10u').map((u, i) => Math.hypot(u, g(x, '10v')[i]) * 3.6), tm = g(m, '2t'), tt = g(t, '2t'), lluvia = g(t, 'tp');
  return {
    dia, tn: entero(g(a, '2t').map((x) => x - 273.15)), tx: entero(tt.map((x, i) => Math.max(x, tm[i]) - 273.15)),
    te: entero(medio(tm, tt).map((x) => x - 273.15)), hu: entero(medio(humedad(tm, g(m, '2d')), humedad(tt, g(t, '2d')))), vi: entero(medio(vi(m), vi(t))),
    mm: entero(lluvia.map((x) => x * 1000)), mmTarde: entero(g(n, 'tp').map((x, i) => Math.max(0, (x - lluvia[i]) * 1000))),
  };
}
