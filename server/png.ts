/** PNG mínimo: codificador con paleta y decodificador de 8 bits (para las pruebas). */
import { deflateSync, inflateSync } from 'node:zlib';

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/**
 * PNG con paleta (1 byte por píxel, hasta 256 colores con su opacidad): pesa varias veces menos que RGBA en
 * imágenes de pocos tonos, como las nubes y la lluvia del satélite. `palette`: RGBA de cada índice, seguidos.
 */
export function encodePngIndexed(width: number, height: number, idx: Uint8Array, palette: Uint8Array): Buffer {
  const n = palette.length / 4;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 3; // paleta
  const plte = Buffer.alloc(n * 3), trns = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    plte[i * 3] = palette[i * 4];
    plte[i * 3 + 1] = palette[i * 4 + 1];
    plte[i * 3 + 2] = palette[i * 4 + 2];
    trns[i] = palette[i * 4 + 3];
  }
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) raw.set(idx.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('PLTE', plte),
    chunk('tRNS', trns),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/**
 * PNG en gris (1 byte por píxel) para mandar valores: cada fila se guarda como resta con la de al lado o la de arriba, lo
 * que dé números más chicos (los campos suaves pesan mucho menos así).
 */
export function encodePngGray(width: number, height: number, px: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  const raw = Buffer.alloc((width + 1) * height), izq = new Uint8Array(width), arr = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    const o = y * width;
    let si = 0, sa = 0;
    for (let x = 0; x < width; x++) {
      const v = px[o + x];
      izq[x] = v - (x ? px[o + x - 1] : 0);
      arr[x] = v - (y ? px[o + x - width] : 0);
      si += izq[x] < 128 ? izq[x] : 256 - izq[x];
      sa += arr[x] < 128 ? arr[x] : 256 - arr[x];
    }
    raw[y * (width + 1)] = sa < si ? 2 : 1;
    raw.set(sa < si ? arr : izq, y * (width + 1) + 1);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))]);
}

/** PNG a todo color (3 bytes por píxel), con la resta con el píxel de la izquierda: comprime bien los degradés. */
export function encodePngRgb(width: number, height: number, rgb: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const w = width * 3, raw = Buffer.alloc((w + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (w + 1), i = y * w;
    raw[o] = 1;
    for (let x = 0; x < w; x++) raw[o + 1 + x] = rgb[i + x] - (x > 2 ? rgb[i + x - 3] : 0);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))]);
}

/**
 * Decodificador PNG mínimo (8 bits; gris, RGB, paleta, gris+alfa o RGBA; sin entrelazado) → RGBA. Para leer las
 * imágenes en gris o con paleta en el servidor. null si el PNG no es de un tipo soportado.
 */
export function decodePngRgba(buf: Uint8Array): { width: number; height: number; rgba: Uint8Array } | null {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47) return null;
  let width = 0, height = 0, depth = 0, type = 0, interlace = 0;
  let plte: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Buffer[] = [];
  for (let p = 8; p + 8 <= b.length; ) {
    const len = b.readUInt32BE(p);
    const kind = b.toString('ascii', p + 4, p + 8);
    const data = b.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      type = data[9];
      interlace = data[12];
    } else if (kind === 'PLTE') plte = data;
    else if (kind === 'tRNS') trns = data;
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    p += 12 + len;
  }
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
  if (!width || !height || depth !== 8 || interlace !== 0 || !channels || (type === 3 && !plte)) return null;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) return null;
  const px = new Uint8Array(stride * height);
  const ch = channels;
  // Un bucle por filtro (sin decidir el filtro en cada byte): es lo que más tarda al sumar cientos de teselas.
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const prev = row - stride;
    if (f === 0) px.set(raw.subarray(src, src + stride), row);
    else if (f === 1) {
      for (let i = 0; i < ch; i++) px[row + i] = raw[src + i];
      for (let i = ch; i < stride; i++) px[row + i] = (raw[src + i] + px[row + i - ch]) & 255;
    } else if (f === 2) {
      if (y === 0) px.set(raw.subarray(src, src + stride), row);
      else for (let i = 0; i < stride; i++) px[row + i] = (raw[src + i] + px[prev + i]) & 255;
    } else if (f === 3) {
      for (let i = 0; i < stride; i++) {
        const a = i >= ch ? px[row + i - ch] : 0;
        const up = y > 0 ? px[prev + i] : 0;
        px[row + i] = (raw[src + i] + ((a + up) >> 1)) & 255;
      }
    } else if (f === 4) {
      for (let i = 0; i < stride; i++) {
        const a = i >= ch ? px[row + i - ch] : 0;
        const up = y > 0 ? px[prev + i] : 0;
        const c = y > 0 && i >= ch ? px[prev + i - ch] : 0;
        const pp = a + up - c;
        const pa = pp > a ? pp - a : a - pp, pb = pp > up ? pp - up : up - pp, pc = pp > c ? pp - c : c - pp;
        px[row + i] = (raw[src + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)) & 255;
      }
    } else return null;
  }
  if (type === 6) return { width, height, rgba: px };
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    if (type === 2) {
      rgba[j] = px[i * 3];
      rgba[j + 1] = px[i * 3 + 1];
      rgba[j + 2] = px[i * 3 + 2];
      rgba[j + 3] = 255;
    } else if (type === 3) {
      const k = px[i];
      rgba[j] = plte![k * 3];
      rgba[j + 1] = plte![k * 3 + 1];
      rgba[j + 2] = plte![k * 3 + 2];
      rgba[j + 3] = trns && k < trns.length ? trns[k] : 255;
    } else {
      const g = px[i * channels];
      rgba[j] = rgba[j + 1] = rgba[j + 2] = g;
      rgba[j + 3] = type === 4 ? px[i * 2 + 1] : 255;
    }
  }
  return { width, height, rgba };
}
