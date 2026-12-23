/** Un cuadro de GIF ya comprimido. Cada uno es independiente: se hacen varios a la vez y después se pegan en orden. */
type Gifenc = Pick<typeof import('gifenc'), 'applyPalette' | 'GIFEncoder' | 'quantize'>;

export function cuadroGif({ applyPalette, GIFEncoder, quantize }: Gifenc, px: Uint8ClampedArray, w: number, h: number, delay: number, primero: boolean): Uint8Array<ArrayBuffer> {
  // Los 256 colores se eligen mirando un píxel de cada tres: dan casi los mismos y tarda mucho menos.
  const todos = new Uint32Array(px.buffer, px.byteOffset, w * h), n = Math.ceil(todos.length / 3), m = new Uint32Array(n);
  for (let i = 0; i < n; i++) m[i] = todos[i * 3]!;
  const palette = quantize(new Uint8ClampedArray(m.buffer), 256), enc = GIFEncoder({ initialCapacity: w * h, auto: false });
  if (primero) enc.writeHeader();
  enc.writeFrame(applyPalette(px, palette), w, h, { palette, delay, first: primero });
  return enc.bytes();
}
