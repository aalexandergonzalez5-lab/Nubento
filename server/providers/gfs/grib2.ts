/**
 * Lector mínimo de GRIB2 para los modelos que usa Nubento: grilla lat/lon regular (plantilla 3.0) o sin estructura
 * (3.101, la de triángulos del ICON: los puntos vienen en una lista aparte), y empaquetado simple (5.0), complejo con
 * diferencias espaciales (5.2 / 5.3, el del GFS) o CCSDS (5.42, el de ECMWF y el DWD; ver aec.ts).
 * Referencia: WMO Manual on Codes, vol. I.2, FM 92 GRIB edición 2.
 */

import { aecDecode } from './aec.ts';

export interface GribField {
  /** Puntos por fila (longitudes) y filas (latitudes). */
  ni: number;
  nj: number;
  /** Primer punto y paso, en grados. */
  la1: number;
  lo1: number;
  di: number;
  dj: number;
  /** Bit 2 del modo de barrido: 0 = las filas van de norte a sur. */
  northToSouth: boolean;
  values: Float32Array;
}

/** Entero con signo en «signo y magnitud» (así codifica GRIB2 los negativos). */
function signed(b: Uint8Array, o: number, n: number): number {
  let v = b[o] & 0x7f;
  for (let i = 1; i < n; i++) v = v * 256 + b[o + i];
  return b[o] & 0x80 ? -v : v;
}
const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const f32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0);

class Bits {
  private pos = 0;
  private b: Uint8Array;
  private start: number;
  constructor(b: Uint8Array, start: number) {
    this.b = b;
    this.start = start;
  }
  /** n bits (hasta 32), de a pedazos de un octeto. */
  read(n: number): number {
    const b = this.b;
    let v = 0;
    let p = this.pos;
    this.pos = p + n;
    while (n > 0) {
      const byte = b[this.start + (p >> 3)] ?? 0;
      const off = p & 7;
      const take = 8 - off < n ? 8 - off : n;
      v = v * (1 << take) + ((byte >> (8 - off - take)) & ((1 << take) - 1));
      p += take;
      n -= take;
    }
    return v;
  }
  /** Saltar al próximo octeto completo. */
  align() {
    this.pos = (this.pos + 7) & ~7;
  }
  get byte() {
    return this.start + (this.pos >> 3);
  }
}

/** Lee el primer mensaje GRIB2 de `buf` (un pedido por rango trae exactamente un mensaje). */
/**
 * `limit`: cuántos puntos hacen falta desde el principio (o una función que lo calcula con la grilla). Solo se usa
 * con CCSDS (5.42), donde decodificar es lo caro; lo que queda después sale NaN.
 */
export function decodeGrib2(buf: Uint8Array, limit?: number | ((g: Omit<GribField, 'values'>) => number)): GribField {
  if (buf.length < 16 || String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) !== 'GRIB' || buf[7] !== 2) throw new Error('no es GRIB2');
  let o = 16;
  let grid: Omit<GribField, 'values'> | null = null;
  let s5 = -1;
  let s7 = -1;
  let s7len = 0;
  let npts = 0;
  while (o + 5 <= buf.length) {
    if (buf[o] === 0x37 && buf[o + 1] === 0x37 && buf[o + 2] === 0x37 && buf[o + 3] === 0x37) break;
    const len = u32(buf, o);
    const sec = buf[o + 4];
    if (len < 5) throw new Error('sección GRIB2 rota');
    if (sec === 3) {
      const gt = u16(buf, o + 12);
      npts = u32(buf, o + 6);
      if (gt === 101) grid = { ni: npts, nj: 1, la1: NaN, lo1: NaN, di: NaN, dj: NaN, northToSouth: true };
      else if (gt !== 0) throw new Error('grilla no soportada');
      else grid = {
        ni: u32(buf, o + 30),
        nj: u32(buf, o + 34),
        la1: signed(buf, o + 46, 4) / 1e6,
        lo1: signed(buf, o + 50, 4) / 1e6,
        di: u32(buf, o + 63) / 1e6,
        dj: u32(buf, o + 67) / 1e6,
        northToSouth: (buf[o + 71] & 0x40) === 0,
      };
    } else if (sec === 5) s5 = o;
    else if (sec === 6) {
      if (buf[o + 5] !== 255) throw new Error('mapa de bits no soportado');
    } else if (sec === 7) {
      s7 = o + 5;
      s7len = len - 5;
    }
    o += len;
  }
  if (!grid || s5 < 0 || s7 < 0) throw new Error('mensaje GRIB2 incompleto');
  const tmpl = u16(buf, s5 + 9);
  const R = f32(buf, s5 + 11);
  const E = signed(buf, s5 + 15, 2);
  const D = signed(buf, s5 + 17, 2);
  const nbits = buf[s5 + 19];
  const scaleE = 2 ** E;
  const scaleD = 10 ** -D;
  const values = new Float32Array(npts);
  const mulK = scaleE * scaleD, addK = R * scaleD;
  const out = (i: number, x: number) => (values[i] = addK + x * mulK);

  if (tmpl === 0) {
    const bits = new Bits(buf, s7);
    for (let i = 0; i < npts; i++) out(i, nbits ? bits.read(nbits) : 0);
    return { ...grid, values };
  }
  if (tmpl === 42) {
    if (!nbits) {
      for (let i = 0; i < npts; i++) out(i, 0);
      return { ...grid, values };
    }
    // Con `limit` solo se decodifica el principio (lo que queda después no se usa: se marca NaN).
    const lim = typeof limit === 'function' ? limit(grid) : limit;
    const stop = lim === undefined ? npts : Math.max(0, Math.min(npts, lim));
    const raw = aecDecode(buf.subarray(s7, s7 + s7len), npts, { bitsPerSample: nbits, flags: buf[s5 + 21], blockSize: buf[s5 + 22], rsi: u16(buf, s5 + 23) }, stop);
    for (let i = 0; i < stop; i++) values[i] = addK + raw[i] * mulK;
    if (stop < npts) values.fill(NaN, stop);
    return { ...grid, values };
  }
  if (tmpl !== 2 && tmpl !== 3) throw new Error(`empaquetado ${tmpl} no soportado`);
  // Faltantes: 1, un solo código (todos los bits en uno); 2, también el anterior. Quedan en NaN y no entran en las diferencias.
  const falta = buf[s5 + 22];
  if (falta > 2) throw new Error('valores faltantes no soportados');
  const ng = u32(buf, s5 + 31);
  const widthRef = buf[s5 + 35];
  const widthBits = buf[s5 + 36];
  const lenRef = u32(buf, s5 + 37);
  const lenInc = buf[s5 + 41];
  const lastLen = u32(buf, s5 + 42);
  const lenBits = buf[s5 + 46];
  const order = tmpl === 3 ? buf[s5 + 47] : 0;
  const extra = tmpl === 3 ? buf[s5 + 48] : 0;

  let p = s7;
  const firsts: number[] = [];
  let minsd = 0;
  if (order > 0) {
    for (let k = 0; k < order; k++, p += extra) firsts.push(signed(buf, p, extra));
    minsd = signed(buf, p, extra);
    p += extra;
  }
  const bits = new Bits(buf, p);
  const refs = new Array<number>(ng);
  for (let g = 0; g < ng; g++) refs[g] = nbits ? bits.read(nbits) : 0;
  bits.align();
  const widths = new Array<number>(ng);
  for (let g = 0; g < ng; g++) widths[g] = widthRef + (widthBits ? bits.read(widthBits) : 0);
  bits.align();
  const lens = new Array<number>(ng);
  for (let g = 0; g < ng; g++) lens[g] = lenRef + (lenBits ? bits.read(lenBits) : 0) * lenInc;
  lens[ng - 1] = lastLen;
  bits.align();
  const raw = new Float64Array(npts), donde = falta ? new Int32Array(npts) : null;
  let i = 0, hay = 0;
  for (let g = 0; g < ng && i < npts; g++) {
    if (!donde) for (let k = 0; k < lens[g] && i < npts; k++) raw[i++] = refs[g] + (widths[g] ? bits.read(widths[g]) : 0);
    else {
      const w = widths[g], tope = 2 ** (w || nbits) - falta;
      for (let k = 0; k < lens[g] && i < npts; k++, i++) {
        const x = w ? bits.read(w) : refs[g];
        if (x < tope) { raw[hay] = w ? refs[g] + x : x; donde[hay++] = i; }
      }
    }
  }
  if (bits.byte > s7 + s7len + 1) throw new Error('datos GRIB2 cortados');
  if (i !== npts) throw new Error('cantidad de puntos GRIB2 inesperada');
  const nr = donde ? hay : npts;
  if (order === 1) {
    raw[0] = firsts[0];
    for (let k = 1; k < nr; k++) raw[k] += minsd + raw[k - 1];
  } else if (order === 2) {
    raw[0] = firsts[0];
    raw[1] = firsts[1];
    for (let k = 2; k < nr; k++) raw[k] += minsd + 2 * raw[k - 1] - raw[k - 2];
  }
  if (donde) values.fill(NaN);
  for (let k = 0; k < nr; k++) out(donde ? donde[k] : k, raw[k]);
  return { ...grid, values };
}
