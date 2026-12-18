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

/**
 * Devuelve `n` muestras sin signo. Con `limit` se deja de decodificar después de esa cantidad de muestras (el resto
 * queda en 0): sirve cuando solo hace falta el principio del campo.
 */
export function aecDecode(buf: Uint8Array, n: number, p: AecParams, limit = n): Uint32Array {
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
  const stop = Math.min(n, limit);

  // ---- lectura de bits (de más a menos significativo), de a palabras de 32 bits ----
  // Con dos palabras de relleno en 0: leer pasado el final da ceros, como en libaec.
  const W = new Uint32Array((buf.length >> 2) + 3);
  {
    const full = buf.length & ~3;
    for (let i = 0, w = 0; i < full; i += 4, w++) W[w] = ((buf[i] << 24) | (buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3]) >>> 0;
    for (let i = full; i < buf.length; i++) W[full >> 2] |= buf[i] << (24 - 8 * (i - full));
  }
  let pos = 0;
  /** k bits (1 a 30). */
  const read = (k: number): number => {
    const i = pos >>> 5, o = pos & 31;
    let x = W[i];
    if (o) x = (x << o) | (W[i + 1] >>> (32 - o));
    pos += k;
    return x >>> (32 - k);
  };
  /** Secuencia fundamental: cuántos ceros hasta el primer 1. */
  const readFs = (): number => {
    let fs = 0;
    for (;;) {
      const i = pos >>> 5, o = pos & 31;
      let x = W[i];
      if (o) x = (x << o) | (W[i + 1] >>> (32 - o));
      if (x !== 0) {
        const lead = Math.clz32(x);
        pos += lead + 1;
        return fs + lead;
      }
      fs += 32;
      pos += 32;
      if (pos > totalBits) throw new Error('AEC: datos cortados');
    }
  };

  // Se decodifica directo en la salida (con lugar de sobra para el último segmento) y se deshace la predicción ahí.
  const out = new Uint32Array(n + rsiSize);
  let done = 0;

  while (done < stop && pos < totalBits) {
    const s0 = done;
    let used = done;
    const end = s0 + rsiSize;
    let ref = pp ? 1 : 0;
    while (used < end && used < n && pos < totalBits) {
      const enc = B - ref;
      const id = read(idLen);
      if (id === 0) {
        const se = read(1);
        if (ref) out[used++] = read(bps);
        if (se === 1) {
          // Extensión de segundo orden.
          let i = ref;
          while (i < B) {
            const m = readFs();
            if (m > 90) throw new Error('AEC: datos inválidos');
            const d1 = m - SE[2 * m + 1];
            if ((i & 1) === 0) {
              out[used++] = SE[2 * m] - d1;
              i++;
            }
            out[used++] = d1;
            i++;
          }
        } else {
          // Bloques cero.
          let zb = readFs() + 1;
          if (zb === ROS) {
            const b = Math.floor((used - s0) / B);
            zb = Math.min(p.rsi - b, 64 - (b % 64));
          } else if (zb > ROS) zb--;
          const zs = zb * B - ref;
          if (used + zs > end) throw new Error('AEC: datos inválidos');
          out.fill(0, used, used + zs);
          used += zs;
        }
      } else if (id === idMax) {
        for (let i = 0; i < B; i++) out[used++] = read(bps);
      } else {
        const k = id - 1;
        if (ref) out[used++] = read(bps);
        const start = used;
        for (let i = 0; i < enc; i++) out[used++] = readFs();
        if (k) {
          const mul = 2 ** k;
          for (let i = start; i < used; i++) out[i] = out[i] * mul + read(k);
        }
      }
      ref = 0;
    }
    // Deshacer el preprocesado (predicción por diferencias) del segmento; el primero es la muestra de referencia.
    const last = Math.min(used, n);
    if (pp && last > s0) {
      let data = out[s0];
      for (let i = s0 + 1; i < last; i++) {
        const d = out[i];
        const half = (d >>> 1) + (d & 1);
        const mask = data & med ? xmax : 0;
        if (half <= (mask ^ data)) data += d & 1 ? -((d >>> 1) + 1) : d >>> 1;
        else data = mask ^ d;
        out[i] = data;
      }
    }
    done = last;
    if (p.flags & AEC_PAD_RSI) pos = (pos + 7) & ~7;
  }
  if (done < stop) throw new Error('AEC: faltan muestras');
  if (done < n) out.fill(0, done, n);
  return out.subarray(0, n);
}
