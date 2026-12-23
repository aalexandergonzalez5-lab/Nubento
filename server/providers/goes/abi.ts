/**
 * Lectura del canal 13 del ABI de GOES-19 (producto CMIPF, disco completo, NetCDF4 = HDF5) y paso a la grilla de
 * Argentina de shared/satelite.ts. Se lee solo el rectángulo del disco que cubre la zona (h5wasm descomprime solo
 * esos bloques: ~40 ms).
 *
 * Navegación: proyección geoestacionaria del archivo (variable goes_imager_projection, ángulos x/y en radianes),
 * con las fórmulas de la Guía de Usuario de Productos de GOES‑R (PUG, vol. 5, sección 4.2.8): de latitud y longitud
 * al ángulo de barrido (x, y) del satélite.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SAT_GRID, VIS_GRID, satCode, visCode, type GridSpec } from '../../../shared/satelite.ts';
import { RR_GRID, rrCode } from '../../../shared/lluvia.ts';
import { E, NO, O, S } from '../../../shared/grilla.ts';
import { cosZenith } from '../../../shared/sol.ts';

export interface GeoProj {
  /** Altura del satélite sobre el centro de la Tierra (m): perspective_point_height + semi_major_axis. */
  H: number;
  req: number;
  rpol: number;
  /** Longitud del punto subsatelital (grados). */
  lon0: number;
}

/** Ángulos de barrido (x, y) en radianes de un punto, o null si desde el satélite no se ve. */
export function scanAngles(p: GeoProj, lat: number, lon: number): [number, number] | null {
  const phi = (lat * Math.PI) / 180;
  const lam = ((lon - p.lon0) * Math.PI) / 180;
  const e2 = (p.req * p.req - p.rpol * p.rpol) / (p.req * p.req);
  const phic = Math.atan(((p.rpol * p.rpol) / (p.req * p.req)) * Math.tan(phi));
  const rc = p.rpol / Math.sqrt(1 - e2 * Math.cos(phic) ** 2);
  const sx = p.H - rc * Math.cos(phic) * Math.cos(lam);
  const sy = -rc * Math.cos(phic) * Math.sin(lam);
  const sz = rc * Math.sin(phic);
  // Del otro lado de la Tierra.
  if (p.H * (p.H - sx) < sy * sy + ((p.req * p.req) / (p.rpol * p.rpol)) * sz * sz) return null;
  return [Math.asin(-sy / Math.hypot(sx, sy, sz)), Math.atan(sz / sx)];
}

export interface Axis {
  scale: number;
  offset: number;
  n: number;
}

/**
 * Para cada celda de la grilla, el índice (fila·n + columna) del píxel del disco más cercano, o −1. Depende solo
 * de la proyección, los ejes y la grilla: se calcula una vez.
 */
export function gridIndex(p: GeoProj, xa: Axis, ya: Axis, g: GridSpec): Int32Array {
  const out = new Int32Array(g.W * g.H).fill(-1);
  for (let j = 0; j < g.H; j++) {
    const lat = g.n - (j + 0.5) * g.step;
    for (let i = 0; i < g.W; i++) {
      const a = scanAngles(p, lat, g.w + (i + 0.5) * g.step);
      if (!a) continue;
      const c = Math.round((a[0] - xa.offset) / xa.scale);
      const r = Math.round((a[1] - ya.offset) / ya.scale);
      if (c >= 0 && c < xa.n && r >= 0 && r < ya.n) out[j * g.W + i] = r * xa.n + c;
    }
  }
  return out;
}

type H5 = { File: new (path: string, mode: string) => H5File; FS: { writeFile(p: string, d: Uint8Array): void; unlink(p: string): void } };
interface H5Dataset {
  shape: number[];
  attrs: Record<string, { value: unknown }>;
  slice(ranges: [number, number][]): ArrayLike<number>;
}
interface H5File {
  get(name: string): H5Dataset | null;
  close(): void;
}

let h5p: Promise<H5> | null = null;
function h5(): Promise<H5> {
  h5p ??= import('h5wasm/node').then(async (m) => {
    const mod = await m.default.ready;
    return { File: m.default.File as unknown as H5['File'], FS: mod.FS as H5['FS'] };
  });
  return h5p;
}

const num = (v: unknown, d: number) => {
  const x = v && typeof v === 'object' && 'length' in (v as ArrayLike<number>) ? (v as ArrayLike<number>)[0] : v;
  return typeof x === 'number' && Number.isFinite(x) ? x : d;
};

/** Índices por proyección, ejes y grilla (son siempre los mismos para el disco completo). */
const indexCache = new Map<string, Int32Array>();
let seq = 0;

/**
 * Índice grilla → píxel del disco. Calcularlo cuesta ~1 s de CPU (5,5 millones de puntos del visible): se guarda en
 * memoria y en un archivo temporal, así un proceso nuevo no lo recalcula.
 */
function cachedIndex(p: GeoProj, xa: Axis, ya: Axis, g: GridSpec): Int32Array {
  const key = JSON.stringify([p, xa, ya, g]);
  let idx = indexCache.get(key);
  if (idx) return idx;
  const file = join(tmpdir(), `nubento-abi-idx-${createHash('sha1').update(key).digest('hex').slice(0, 16)}.bin`);
  try {
    const b = readFileSync(file);
    if (b.length === g.W * g.H * 4) idx = new Int32Array(b.buffer, b.byteOffset, g.W * g.H);
  } catch {
    /* no está todavía */
  }
  if (!idx) {
    idx = gridIndex(p, xa, ya, g);
    try {
      writeFileSync(file, idx);
    } catch {
      /* sin disco: se recalcula la próxima vez */
    }
  }
  // El del visible (28 MB) no se guarda en memoria: se lee del archivo en cada imagen (cada 10 min), que es rápido.
  if (idx.byteLength > 16 * 1024 * 1024) return idx;
  if (indexCache.size > 3) indexCache.delete(indexCache.keys().next().value!);
  indexCache.set(key, idx);
  return idx;
}

/**
 * Lee la variable CMI de un archivo del ABI (temperatura en K o reflectancia) en las celdas de la grilla `g`
 * (NaN sin dato). Solo se descomprime el rectángulo del disco que cubre la grilla.
 */
export async function readCmi(src: Uint8Array | string, g: GridSpec): Promise<Float32Array> {
  return (await readVars(src, g, ['CMI']))[0];
}

/** Como readCmi, para varias variables del mismo archivo (p. ej. CAPE, LI y su control de calidad del DSI). */
export async function readVars(src: Uint8Array | string, g: GridSpec, names: string[]): Promise<Float32Array[]> {
  const outs = names.map(() => new Float32Array(g.W * g.H).fill(NaN));
  await readInto(src, g, names, (vi, i, v) => (outs[vi][i] = v));
  return outs;
}

/**
 * Lee las variables y entrega cada valor válido a `put` (variable, celda de la grilla, valor), sin armar una grilla
 * de números intermedia: el visible ocupa 7 millones de celdas y esa grilla eran 28 MB más en el lector (con la
 * zona ampliada, el lector y el servidor juntos pasaban los 512 MB del servidor).
 */
async function readInto(src: Uint8Array | string, g: GridSpec, names: string[], put: (vi: number, i: number, v: number) => void): Promise<void> {
  const { File, FS } = await h5();
  // Un archivo ya en disco se abre directo (h5wasm lee del disco solo los bloques que hacen falta).
  const own = typeof src !== 'string';
  const path = own ? join(tmpdir(), `nubento-abi-${process.pid}-${++seq}.nc`) : src;
  if (own) FS.writeFile(path, src);
  let f: H5File | null = null;
  try {
    f = new File(path, 'r');
    const proj = f.get('goes_imager_projection');
    const xv = f.get('x'), yv = f.get('y');
    const vars = names.map((n) => f!.get(n));
    if (!proj || !xv || !yv || vars.some((v) => !v)) throw new Error('faltan variables en el archivo');
    const pa = proj.attrs;
    const p: GeoProj = {
      H: num(pa.perspective_point_height?.value, NaN) + num(pa.semi_major_axis?.value, NaN),
      req: num(pa.semi_major_axis?.value, NaN),
      rpol: num(pa.semi_minor_axis?.value, NaN),
      lon0: num(pa.longitude_of_projection_origin?.value, NaN),
    };
    if (![p.H, p.req, p.rpol, p.lon0].every(Number.isFinite)) throw new Error('proyección incompleta');
    const xa: Axis = { scale: num(xv.attrs.scale_factor?.value, NaN), offset: num(xv.attrs.add_offset?.value, NaN), n: xv.shape[0] };
    const ya: Axis = { scale: num(yv.attrs.scale_factor?.value, NaN), offset: num(yv.attrs.add_offset?.value, NaN), n: yv.shape[0] };
    const idx = cachedIndex(p, xa, ya, g);
    // Rectángulo del disco que hace falta.
    let r0 = Infinity, r1 = -1, c0 = Infinity, c1 = -1;
    for (const k of idx) {
      if (k < 0) continue;
      const r = Math.floor(k / xa.n), c = k - r * xa.n;
      if (r < r0) r0 = r;
      if (r > r1) r1 = r;
      if (c < c0) c0 = c;
      if (c > c1) c1 = c;
    }
    if (r1 < 0) return;
    const cw = c1 + 1 - c0;
    vars.forEach((cmi, vi) => {
      const ca = cmi!.attrs;
      const scale = num(ca.scale_factor?.value, 1), offset = num(ca.add_offset?.value, 0), fill = num(ca._FillValue?.value, -1);
      const unsigned = ca._Unsigned?.value === 'true';
      // De a franjas de filas: así la memoria del lector no crece con todo el rectángulo de una vez.
      const STRIP = 256;
      for (let s0 = r0; s0 <= r1; s0 += STRIP) {
        const s1 = Math.min(r1 + 1, s0 + STRIP);
        const raw = cmi!.slice([[s0, s1], [c0, c1 + 1]]);
        for (let i = 0; i < idx.length; i++) {
          const k = idx[i];
          if (k < 0) continue;
          const r = Math.floor(k / xa.n);
          if (r < s0 || r >= s1) continue;
          let v = raw[(r - s0) * cw + (k - r * xa.n - c0)];
          if (v === fill) continue;
          if (unsigned && v < 0) v += 65536;
          put(vi, i, v * scale + offset);
        }
      }
    });
  } finally {
    f?.close();
    if (own)
      try {
        FS.unlink(path);
      } catch {
        /* ya no está */
      }
  }
}

/** Canal 13 (o 9, vapor de agua): temperatura de brillo en un byte (satCode), en la grilla SAT_GRID. */
export async function parseC13(buf: Uint8Array | string): Promise<Uint8Array> {
  const out = new Uint8Array(SAT_GRID.W * SAT_GRID.H).fill(satCode(NaN));
  await readInto(buf, SAT_GRID, ['CMI'], (_, i, v) => (out[i] = satCode(v)));
  return out;
}

/**
 * Canal 1 (visible): reflectancia en un byte (visCode), en la grilla VIS_GRID, dividida por el coseno del ángulo
 * del sol (el archivo trae albedo × cos θ: sin esto, a la tarde todo se ve oscuro). De noche (sol a menos de ~3°
 * sobre el horizonte), 0.
 */
export async function parseC01(buf: Uint8Array | string, t: number): Promise<Uint8Array> {
  const g = VIS_GRID;
  const out = new Uint8Array(g.W * g.H);
  await readInto(buf, g, ['CMI'], (_, k, v) => {
    if (Number.isNaN(v)) return;
    const j = Math.floor(k / g.W), i = k - j * g.W;
    const cz = cosZenith(g.n - (j + 0.5) * g.step, g.w + (i + 0.5) * g.step, t);
    if (cz >= 0.05) out[k] = visCode(v / Math.max(cz, 0.25));
  });
  return out;
}

/** Grilla de los índices de estabilidad: 0,1° (~10 km, como el producto DSI). */
export const DSI_GRID: GridSpec = { ...SAT_GRID, step: 0.1, W: Math.round((SAT_GRID.e - SAT_GRID.w) / 0.1), H: Math.round((SAT_GRID.n - SAT_GRID.s) / 0.1) };

/**
 * Índices de estabilidad del ABI (producto DSIF de NOAA, solo cielo despejado): CAPE (J/kg) y LI (K) en DSI_GRID,
 * NaN donde no hay dato o el control de calidad lo marca inválido (se aceptan «bueno» y «degradado» por ángulo).
 * Devuelve los dos arreglos uno detrás del otro, como bytes (para mandarlos entre procesos).
 */
export async function parseDsi(src: Uint8Array | string): Promise<Uint8Array> {
  const [cape, li, q] = await readVars(src, DSI_GRID, ['CAPE', 'LI', 'DQF_Overall']);
  const n = cape.length;
  const out = new Float32Array(2 * n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (!(q[i] === 0 || q[i] === 2 || q[i] === 3)) continue;
    out[i] = cape[i];
    out[n + i] = li[i];
  }
  return new Uint8Array(out.buffer);
}

/**
 * Lluvia estimada (RRQPE, compuesto global de NOAA de 0,02°): códigos de rrCode en RR_GRID. La grilla del archivo va de
 * 70° N hacia el sur y de −180° hacia el este (comprobado contra el infrarrojo de la misma hora); se recorta la región.
 */
export async function parseRain(path: string): Promise<Uint8Array> {
  const { File } = await h5();
  const f = new File(path, 'r');
  try {
    const rr = f.get('RRQPE'), q = f.get('DQF'), g = RR_GRID;
    if (!rr || !q) throw new Error('faltan variables en el archivo');
    const r0 = Math.round((70 - g.n) / g.step), c0 = Math.round((g.w + 180) / g.step);
    if (rr.shape[0] < r0 + g.H || rr.shape[1] !== Math.round(360 / g.step)) throw new Error('grilla de lluvia inesperada');
    const scale = num(rr.attrs.scale_factor?.value, NaN), offset = num(rr.attrs.add_offset?.value, 0), fill = num(rr.attrs._FillValue?.value, -9990);
    const box: [number, number][] = [[r0, r0 + g.H], [c0, c0 + g.W]];
    const v = rr.slice(box), d = q.slice(box);
    const out = new Uint8Array(g.W * g.H);
    // Bit 1 del control de calidad: dato malo. El 2 (ángulo muy inclinado) se acepta.
    for (let i = 0; i < out.length; i++) out[i] = v[i] === fill || v[i] < 0 || d[i] < 0 || d[i] & 1 ? 0 : rrCode(v[i] * scale + offset);
    return out;
  } finally {
    f.close();
  }
}

/**
 * Vientos medidos siguiendo nubes y humedad (DMW): lon, lat, m/s, de dónde viene (°) y presión (hPa) de cada uno, solo los
 * que NOAA marca como buenos y dentro de la grilla de la carta. De noche o de día algún canal viene vacío.
 */
export async function parseVientos(path: string): Promise<Uint8Array> {
  const { File } = await h5();
  const f = new File(path, 'r');
  try {
    const [lon, lat, ms, dir, hpa, q] = ['lon', 'lat', 'wind_speed', 'wind_direction', 'pressure', 'DQF'].map((k) => {
      const d = f.get(k);
      if (!d) throw new Error(`falta ${k} en el archivo de vientos`);
      return d.shape[0] ? d.slice([[0, d.shape[0]]]) : [];
    });
    const out: number[] = [];
    for (let i = 0; i < q.length; i++) {
      if (q[i] !== 0 || lon[i] < O || lon[i] > E || lat[i] < S || lat[i] > NO || !(ms[i] >= 0 && ms[i] < 150 && dir[i] >= 0 && dir[i] <= 360 && hpa[i] > 50 && hpa[i] < 1100)) continue;
      out.push(lon[i], lat[i], ms[i], dir[i], hpa[i]);
    }
    return new Uint8Array(Float32Array.from(out).buffer);
  } finally {
    f.close();
  }
}
