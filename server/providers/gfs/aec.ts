/**
 * Decodificador de la compresión CCSDS 121.0-B-3 («Adaptive Entropy Coding», AEC): la que usan ECMWF y el DWD (ICON)
 * en sus GRIB2 (plantilla de empaquetado 5.42). Versión simple, de todo el bloque de una vez.
 *
 * Adaptado del decodificador de referencia libaec (src/decode.c), de Mathis Rosenhauer, Moritz Hanke, Joerg Behrens
 * y Luis Kornblueh, publicado con licencia BSD de 2 cláusulas: https://github.com/MathisRosenhauer/libaec
 * Licencia completa en docs/licencias/libaec-BSD-2.txt. Se validó contra ecCodes de ECMWF (server/test/aec.test.ts).
 */

export const AEC_DATA_SIGNED = 1;
export const AEC_DATA_PREPROCESS = 8;
export const AEC_RESTRICTED = 16;
export const AEC_PAD_RSI = 32;

/** Cuando los bloques cero llegan a esto, siguen hasta el fin del segmento (o de 64 bloques). */
const ROS = 5;

/** Tabla de la extensión de segundo orden (pares de valores chicos codificados juntos). */
const SE: number[] = (() => {
  const t: number[] = [];
  let k = 0;
  for (let i = 0; i < 13; i++) {
    const ms = k;
    for (let j = 0; j <= i; j++, k++) {
      t[2 * k] = i;
      t[2 * k + 1] = ms;
    }
  }
  return t;
})();

export interface AecParams {
  bitsPerSample: number;
  blockSize: number;
  /** Bloques por intervalo de referencia (RSI). */
  rsi: number;
  flags: number;
}

/** Devuelve `n` muestras sin signo. */
export function aecDecode(buf: Uint8Array, n: number, p: AecParams): Uint32Array {
  const bps = p.bitsPerSample;
  if (bps < 1 || bps > 30) throw new Error(`AEC: ${bps} bits por muestra no soportado`);
  if (p.flags & AEC_DATA_SIGNED) throw new Error('AEC: datos con signo no soportados');
  if (!p.blockSize || p.blockSize & 1 || p.blockSize > 256 || !p.rsi || p.rsi > 4096) throw new Error('AEC: parámetros inválidos');
  const idLen = bps > 16 ? 5 : bps > 8 ? 4 : p.flags & AEC_RESTRICTED ? (bps <= 2 ? 1 : 2) : 3;
  const idMax = (1 << idLen) - 1;
  const pp = (p.flags & AEC_DATA_PREPROCESS) !== 0;
  const xmax = 2 ** bps - 1;
  const med = Math.floor(xmax / 2) + 1;
  const B = p.blockSize;
  const rsiSize = p.rsi * B;
  const totalBits = buf.length * 8;

  // ---- lectura de bits (de más a menos significativo) ----
  let pos = 0;
  const read = (k: number): number => {
    let v = 0;
    while (k > 0) {
      const byte = pos >> 3;
      if (byte >= buf.length) {
        pos += k;
        return v * 2 ** k;
      }
      const off = pos & 7;
      const take = Math.min(8 - off, k);
      const bits = (buf[byte] >> (8 - off - take)) & ((1 << take) - 1);
      v = v * (1 << take) + bits;
      pos += take;
      k -= take;
    }
    return v;
  };
  /** Secuencia fundamental: cuántos ceros hasta el primer 1. */
  const readFs = (): number => {
    let fs = 0;
    for (;;) {
      const byte = pos >> 3;
      if (byte >= buf.length) throw new Error('AEC: datos cortados');
      const off = pos & 7;
      const rest = (buf[byte] << off) & 0xff;
      if (rest) {
        const lead = Math.clz32(rest) - 24;
        fs += lead;
        pos += lead + 1;
        return fs;
      }
      fs += 8 - off;
      pos += 8 - off;
    }
  };

  const out = new Uint32Array(n);
  let done = 0;
  const seg = new Uint32Array(rsiSize);

  /** Pasa un segmento decodificado a la salida, deshaciendo el preprocesado (predicción por diferencias). */
  const flush = (len: number) => {
    if (!len) return;
    if (!pp) {
      for (let i = 0; i < len && done < n; i++) out[done++] = seg[i];
      return;
    }
    let data = seg[0];
    if (done < n) out[done++] = data;
    for (let i = 1; i < len && done < n; i++) {
      const d = seg[i];
      const half = (d >>> 1) + (d & 1);
      const mask = data & med ? xmax : 0;
      if (half <= (mask ^ data)) data += d & 1 ? -((d >>> 1) + 1) : d >>> 1;
      else data = mask ^ d;
      out[done++] = data;
    }
  };

  while (done < n && pos < totalBits) {
    let used = 0;
    let ref = pp ? 1 : 0;
    while (used < rsiSize && done + used < n && pos < totalBits) {
      const enc = B - ref;
      const id = read(idLen);
      if (id === 0) {
        const se = read(1);
        if (ref) seg[used++] = read(bps);
        if (se === 1) {
          // Extensión de segundo orden.
          let i = ref;
          while (i < B) {
            const m = readFs();
            if (m > 90) throw new Error('AEC: datos inválidos');
            const d1 = m - SE[2 * m + 1];
            if ((i & 1) === 0) {
              seg[used++] = SE[2 * m] - d1;
              i++;
            }
            seg[used++] = d1;
            i++;
          }
        } else {
          // Bloques cero.
          let zb = readFs() + 1;
          if (zb === ROS) {
            const b = Math.floor(used / B);
            zb = Math.min(p.rsi - b, 64 - (b % 64));
          } else if (zb > ROS) zb--;
          const zs = zb * B - ref;
          if (used + zs > rsiSize) throw new Error('AEC: datos inválidos');
          seg.fill(0, used, used + zs);
          used += zs;
        }
      } else if (id === idMax) {
        for (let i = 0; i < B; i++) seg[used++] = read(bps);
      } else {
        const k = id - 1;
        if (ref) seg[used++] = read(bps);
        const start = used;
        for (let i = 0; i < enc; i++) seg[used++] = readFs() * 2 ** k;
        if (k) for (let i = 0; i < enc; i++) seg[start + i] += read(k);
      }
      ref = 0;
    }
    flush(used);
    if (p.flags & AEC_PAD_RSI) pos = (pos + 7) & ~7;
  }
  if (done < n) throw new Error('AEC: faltan muestras');
  return out;
}
