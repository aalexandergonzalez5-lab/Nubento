/** Comprime cuadros de GIF fuera del hilo de la pantalla. */
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { cuadroGif } from './gif-cuadro.ts';

self.onmessage = (e: MessageEvent<{ id: number; px: Uint8ClampedArray; w: number; h: number; delay: number }>) => {
  const { id, px, w, h, delay } = e.data;
  let r: Uint8Array<ArrayBuffer> | null = null, error = '';
  try {
    r = cuadroGif({ applyPalette, GIFEncoder, quantize }, px, w, h, delay, id === 0);
  } catch (x) {
    error = (x as Error).message || 'error';
  }
  (self as unknown as Worker).postMessage({ id, r, error }, r ? [r.buffer] : []);
};
