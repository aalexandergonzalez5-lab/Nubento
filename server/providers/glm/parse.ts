/**
 * Lectura de los archivos GLM L2 LCFA (NetCDF4 = HDF5) del satélite GOES-19 con h5wasm (HDF5 compilado a
 * WebAssembly; software del NIST, ver docs/fuentes-glm.md). Solo se leen las variables de "flash" (un rayo).
 *
 * h5wasm no aplica scale_factor/add_offset ni _Unsigned: se hace acá, como indica la convención CF del archivo.
 */

import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Flash {
  lon: number;
  lat: number;
  /** Momento del primer evento del rayo (ms desde 1970). */
  t: number;
  /** Energía óptica (femtojoules). */
  energyFj: number;
}

/** Zona que interesa: Argentina, Chile, Uruguay, Paraguay y el sur de Brasil (el resto del disco no se guarda). */
export const REGION = { w: -76, s: -56, e: -47, n: -18 } as const;

type H5 = { File: new (path: string, mode: string) => H5File; FS: { writeFile(p: string, d: Uint8Array): void; unlink(p: string): void } };
interface H5Dataset {
  value: ArrayLike<number>;
  attrs: Record<string, { value: unknown }>;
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

/** Valores físicos de una variable empaquetada (enteros con escala), con su _FillValue como NaN. */
export function unpack(raw: ArrayLike<number>, attrs: Record<string, { value: unknown }>): Float64Array {
  const scale = num(attrs.scale_factor?.value, 1);
  const offset = num(attrs.add_offset?.value, 0);
  const fill = attrs._FillValue ? num(attrs._FillValue.value, NaN) : NaN;
  const unsigned = attrs._Unsigned?.value === 'true';
  const out = new Float64Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    let v = raw[i];
    if (v === fill) {
      out[i] = NaN;
      continue;
    }
    if (unsigned && v < 0) v += 65536;
    out[i] = v * scale + offset;
  }
  return out;
}

/** "seconds since 2026-12-17 01:59:40.000" → ms (UTC). */
export function epochOf(units: unknown): number {
  const m = /since\s+(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)/.exec(String(units ?? ''));
  return m ? Date.parse(`${m[1]}T${m[2]}Z`) : NaN;
}

let seq = 0;

/** Rayos de buena calidad dentro de REGION. */
export async function parseGlm(buf: Uint8Array): Promise<Flash[]> {
  const { File, FS } = await h5();
  // El build de Node de h5wasm escribe en el disco real: va a la carpeta temporal del sistema, no a la raíz
  // (en un hosting el proceso no corre como administrador y no puede escribir en "/").
  const path = join(tmpdir(), `nubento-glm-${process.pid}-${++seq}.nc`);
  FS.writeFile(path, buf);
  const f = new File(path, 'r');
  try {
    const get = (k: string) => {
      const d = f.get(k);
      if (!d) throw new Error(`Falta la variable ${k}`);
      return d;
    };
    const lat = get('flash_lat').value;
    const lon = get('flash_lon').value;
    const td = get('flash_time_offset_of_first_event');
    const ed = get('flash_energy');
    const qd = get('flash_quality_flag');
    const t = unpack(td.value, td.attrs);
    const e = unpack(ed.value, ed.attrs);
    const q = qd.value;
    const t0 = epochOf(td.attrs.units?.value);
    if (!Number.isFinite(t0)) throw new Error('Unidad de tiempo desconocida');
    const out: Flash[] = [];
    for (let i = 0; i < lat.length; i++) {
      const x = lon[i], y = lat[i];
      // Solo calidad buena (0); fuera de la región no interesa.
      if (q[i] !== 0 || x < REGION.w || x > REGION.e || y < REGION.s || y > REGION.n || !Number.isFinite(t[i])) continue;
      out.push({ lon: x, lat: y, t: t0 + t[i] * 1000, energyFj: Number.isFinite(e[i]) ? e[i] * 1e15 : 0 });
    }
    return out;
  } finally {
    f.close();
    try {
      FS.unlink(path);
    } catch {
      /* ya no está */
    }
  }
}
