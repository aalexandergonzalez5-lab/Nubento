/**
 * Guardado de una corrida ya resumida (DayGrid por día) para que sobreviva a que Render duerma o reinicie el
 * servidor: al despertar se lee en un segundo en vez de recalcular 15–20 minutos con el CPU chico.
 *
 * Formato: cada campo se redondea a un entero de 16 bits con una escala fija (CAPE a 1 J/kg, cortante a 0,1 m/s,
 * temperatura a 0,1 °C…; sin dato = −32768), se guarda la diferencia con la casilla anterior, se pegan todos detrás de una cabecera JSON y se comprime con brotli.
 * Se guarda como archivo binario (en GitHub, server/github-file.ts): menos de 1 MB por modelo.
 */
import { brotliCompressSync, brotliDecompressSync, constants as zc } from 'node:zlib';
import type { TextFile } from '../../github-file.ts';
import { N } from './region.ts';
import type { DayGrid } from './index.ts';

type FieldKey = Exclude<keyof DayGrid, 'date' | 'steps' | 'cubre'>;
/** Campo → cuántas unidades por entero (valor guardado = round(valor × escala)). */
const SCALE: Record<FieldKey, number> = {
  cape: 1, ship: 100, shear: 10, gust: 10, fzl: 0.1, lr75: 100, shear01: 10, pwat: 10, shearStorm: 10, windex: 10,
  tmax: 10, tmin: 10, peak: 1, accStart: 10, accEnd: 10, mm0: 10, mm1: 10, mm2: 10, mm3: 10, te0: 10, te1: 10, te2: 10, te3: 10,
  ca0: 1, ca1: 1, ca2: 1, ca3: 1, capeStorm: 1, stp: 100, shipDia: 100, stpDia: 100,
};
const KEYS = Object.keys(SCALE) as FieldKey[];
const NONE = -32768;
const VERSION = 2;

export interface SavedRun {
  run: Date;
  days: DayGrid[];
}

export function encodeRun(r: SavedRun): Buffer {
  const head = { v: VERSION, n: N, run: r.run.toISOString(), days: r.days.map((d) => ({ date: d.date, steps: d.steps, has: KEYS.filter((k) => d[k]) })) };
  const parts: Buffer[] = [];
  for (const d of r.days)
    for (const k of KEYS) {
      const a = d[k];
      if (!a) continue;
      const q = new Int16Array(N);
      const s = SCALE[k];
      for (let i = 0; i < N; i++) {
        const v = a[i];
        q[i] = Number.isFinite(v) ? Math.max(-32767, Math.min(32767, Math.round(v * s))) : NONE;
      }
      // Diferencia con la casilla anterior (los campos son suaves: comprime mucho mejor). Int16 da la vuelta solo,
      // así que se recupera exacto sumando.
      const dq = new Int16Array(N);
      for (let i = 0; i < N; i++) dq[i] = q[i] - (i ? q[i - 1] : 0);
      parts.push(Buffer.from(dq.buffer));
    }
  const h = Buffer.from(JSON.stringify(head));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(h.length);
  return brotliCompressSync(Buffer.concat([len, h, ...parts]), { params: { [zc.BROTLI_PARAM_QUALITY]: 9 } });
}

export function decodeRun(b: Buffer): SavedRun | null {
  const raw = brotliDecompressSync(b);
  const hl = raw.readUInt32LE(0);
  const head = JSON.parse(raw.subarray(4, 4 + hl).toString()) as { v: number; n: number; run: string; days: { date: string; steps: number; has: FieldKey[] }[] };
  // Otra versión o la grilla cambió: no sirve, se recalcula.
  if (head.v !== VERSION || head.n !== N) return null;
  let off = 4 + hl;
  const days = head.days.map((dh) => {
    const d = { date: dh.date, steps: dh.steps } as DayGrid;
    for (const k of KEYS) {
      if (!dh.has.includes(k)) {
        (d as unknown as Record<string, null>)[k] = null;
        continue;
      }
      const q = new Int16Array(raw.buffer.slice(raw.byteOffset + off, raw.byteOffset + off + N * 2));
      off += N * 2;
      for (let i = 1; i < N; i++) q[i] = q[i] + q[i - 1];
      const s = SCALE[k];
      const a = k === 'peak' ? new Uint8Array(N) : new Float32Array(N);
      for (let i = 0; i < N; i++) a[i] = q[i] === NONE ? NaN : q[i] / s;
      (d as unknown as Record<string, unknown>)[k] = a;
    }
    return d;
  });
  return { run: new Date(head.run), days };
}

/** Guardado de cada modelo en su archivo. */
export function runFile(file: TextFile) {
  return {
    async load(): Promise<SavedRun | null> {
      const b = await file.readBytes();
      return b ? decodeRun(b) : null;
    },
    async save(r: SavedRun, mensaje: string) {
      await file.writeBytes(encodeRun(r), mensaje);
    },
  };
}
