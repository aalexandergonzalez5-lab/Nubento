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
import { CLAVES_AMBIENTE, CLAVES_CERO, CLAVES_VIENTO, type ClaveViento } from './fuentes.ts';
import { CLAVES_HORA, type DayGrid, type Hora } from './index.ts';

type FieldKey = Exclude<keyof DayGrid, 'date' | 'steps' | 'cubre' | 'horas' | 'vientos'>;
/** Campo → cuántas unidades por entero (valor guardado = round(valor × escala)). */
const SCALE: Record<FieldKey, number> = {
  cape: 1, ship: 100, shear: 10, gust: 10, fzl: 0.1, lr75: 100, shear01: 10, pwat: 10, shearStorm: 10, windex: 10,
  tmax: 10, tmin: 10, peak: 1, accStart: 10, accEnd: 10, mm0: 10, mm1: 10, mm2: 10, mm3: 10, te0: 10, te1: 10, te2: 10, te3: 10,
  ca0: 1, ca1: 1, ca2: 1, ca3: 1, capeStorm: 1, rota: 100, shipDia: 100, rotaDia: 100, ro0: 100, ro1: 100, ro2: 100, ro3: 100,
};
const SCALE_HORA: Record<(typeof CLAVES_HORA)[number], number> = { te: 10, hu: 10, pr: 10, u: 10, v: 10, nu: 10, ra: 10, mm: 10 };
const SCALE_VIENTO: Record<ClaveViento, number> = { mu: 10, mv: 10, cu: 10, cv: 10, v5: 10, h3: 1, wi: 10, sh: 100, ro: 100, lr: 100, fz: 1 };
const KEYS = Object.keys(SCALE) as FieldKey[];
const NONE = -32768;
const VERSION = 2;

export interface SavedRun {
  run: Date;
  days: DayGrid[];
}

export function encodeRun(r: SavedRun): Buffer {
  const head = { v: VERSION, n: N, run: r.run.toISOString(), days: r.days.map((d) => ({ date: d.date, steps: d.steps, has: KEYS.filter((k) => d[k]), horas: d.horas?.map((h) => [h.t, h.dt]), vientos: d.vientos?.map((h) => h.t), ambiente: !!d.vientos?.every((h) => h.c.sh), cero: !!d.vientos?.every((h) => h.c.fz) })) };
  const parts: Buffer[] = [];
  const poner = (a: Float32Array | Uint8Array, s: number) => {
    const q = new Int16Array(N);
    for (let i = 0; i < N; i++) {
      const v = a[i];
      q[i] = Number.isFinite(v) ? Math.max(-32767, Math.min(32767, Math.round(v * s))) : NONE;
    }
    // Diferencia con la casilla anterior (los campos son suaves: comprime mucho mejor). Int16 da la vuelta solo,
    // así que se recupera exacto sumando.
    const dq = new Int16Array(N);
    for (let i = 0; i < N; i++) dq[i] = q[i] - (i ? q[i - 1] : 0);
    parts.push(Buffer.from(dq.buffer));
  };
  for (const d of r.days) for (const k of KEYS) if (d[k]) poner(d[k], SCALE[k]);
  // Al final: una versión anterior lee los días igual y no se entera.
  for (const d of r.days) for (const h of d.horas ?? []) for (const k of CLAVES_HORA) poner(h.c[k], SCALE_HORA[k]);
  for (const d of r.days) for (const h of d.vientos ?? []) for (const k of CLAVES_VIENTO) poner(h.c[k], SCALE_VIENTO[k]);
  for (const [i, d] of r.days.entries()) if (head.days[i].ambiente) for (const h of d.vientos ?? []) for (const k of CLAVES_AMBIENTE) poner(h.c[k], SCALE_VIENTO[k]);
  for (const [i, d] of r.days.entries()) if (head.days[i].cero) for (const h of d.vientos ?? []) for (const k of CLAVES_CERO) poner(h.c[k], SCALE_VIENTO[k]);
  const h = Buffer.from(JSON.stringify(head));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(h.length);
  return brotliCompressSync(Buffer.concat([len, h, ...parts]), { params: { [zc.BROTLI_PARAM_QUALITY]: 9 } });
}

export function decodeRun(b: Buffer): SavedRun | null {
  const raw = brotliDecompressSync(b);
  const hl = raw.readUInt32LE(0);
  const head = JSON.parse(raw.subarray(4, 4 + hl).toString()) as { v: number; n: number; run: string; days: { date: string; steps: number; has: string[]; horas?: [number, number][]; vientos?: number[]; ambiente?: boolean; cero?: boolean }[] };
  // Otra versión o la grilla cambió: no sirve, se recalcula.
  if (head.v !== VERSION || head.n !== N) return null;
  let off = 4 + hl;
  const sacar = (s: number, a: Float32Array | Uint8Array) => {
    const q = new Int16Array(raw.buffer.slice(raw.byteOffset + off, raw.byteOffset + off + N * 2));
    off += N * 2;
    for (let i = 1; i < N; i++) q[i] = q[i] + q[i - 1];
    for (let i = 0; i < N; i++) a[i] = q[i] === NONE ? NaN : q[i] / s;
    return a;
  };
  const days = head.days.map((dh) => {
    const d = { date: dh.date, steps: dh.steps } as DayGrid;
    for (const k of KEYS) (d as unknown as Record<string, null>)[k] = null;
    // En el orden en que se guardaron. Un campo que ya no existe se saltea: el resto de la corrida sirve igual.
    for (const h of dh.has) {
      const k = h as FieldKey;
      if (!(k in SCALE)) {
        off += N * 2;
        continue;
      }
      (d as unknown as Record<string, unknown>)[k] = sacar(SCALE[k], k === 'peak' ? new Uint8Array(N) : new Float32Array(N));
    }
    return d;
  });
  head.days.forEach((dh, i) => {
    if (dh.horas) days[i].horas = dh.horas.map(([t, dt]): Hora => ({ t, dt, c: Object.fromEntries(CLAVES_HORA.map((k) => [k, sacar(SCALE_HORA[k], new Float32Array(N))])) as Hora['c'] }));
  });
  head.days.forEach((dh, i) => {
    if (dh.vientos) days[i].vientos = dh.vientos.map((t) => ({ t, c: Object.fromEntries(CLAVES_VIENTO.map((k) => [k, sacar(SCALE_VIENTO[k], new Float32Array(N))])) as Record<ClaveViento, Float32Array> }));
  });
  head.days.forEach((dh, i) => {
    if (dh.ambiente) for (const h of days[i].vientos ?? []) for (const k of CLAVES_AMBIENTE) h.c[k] = sacar(SCALE_VIENTO[k], new Float32Array(N)) as Float32Array;
  });
  head.days.forEach((dh, i) => {
    if (dh.cero) for (const h of days[i].vientos ?? []) for (const k of CLAVES_CERO) h.c[k] = sacar(SCALE_VIENTO[k], new Float32Array(N)) as Float32Array;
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
