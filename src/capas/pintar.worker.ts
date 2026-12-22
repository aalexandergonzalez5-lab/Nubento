/** Baja y pinta teselas fuera del hilo de la pantalla, para que la animación no se trabe. */
import type { Modo } from './pintar.ts';
import { teselaPintada } from './tesela.ts';

const luts = new Map<string, Uint8ClampedArray>();
const enCurso = new Map<number, AbortController>();

self.onmessage = async (e: MessageEvent<{ t: 'lut'; k: string; lut: Uint8ClampedArray } | { t: 'cancelar'; id: number } | { t: 'pintar'; id: number; url: string; k: string; modo: Modo }>) => {
  const m = e.data;
  if (m.t === 'lut') return void luts.set(m.k, m.lut);
  if (m.t === 'cancelar') return enCurso.get(m.id)?.abort();
  const ac = new AbortController();
  enCurso.set(m.id, ac);
  let r: ImageBitmap | null = null, error = '';
  try {
    const lut = luts.get(m.k);
    if (lut) r = await teselaPintada(m.url, lut, m.modo, ac.signal);
  } catch (x) {
    error = (x as Error).message || 'error';
  }
  enCurso.delete(m.id);
  (self as unknown as Worker).postMessage({ id: m.id, r, error }, r ? [r] : []);
};
