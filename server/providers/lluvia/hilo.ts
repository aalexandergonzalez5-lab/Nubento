/** El cálculo de la lluvia en un hilo aparte: tarda ~2 s por imagen y el servidor no puede quedar esperando. */
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { lluviaDe } from './calculo.ts';

type Pedido = { ir: Uint8Array; antes: Uint8Array | null; rayos: Float32Array };
export type Calcular = (ir: Uint8Array, antes: Uint8Array | null, rayos: Float32Array) => Promise<Uint8Array>;
/** Sin trabajo en este rato se cierra, y devuelve la memoria. */
const OCIO_MS = 60_000;
/** Si una imagen tarda más que esto, algo anda mal: se corta y se sigue con otro hilo. */
const TOPE_MS = 60_000;

if (!isMainThread && parentPort) {
  const p = parentPort;
  p.on('message', (m: Pedido) => {
    const g = lluviaDe(m.ir, m.antes, m.rayos);
    p.postMessage(g, [g.buffer as ArrayBuffer]);
  });
}

let w: Worker | null = null, cola: Promise<unknown> = Promise.resolve(), ocio: NodeJS.Timeout | null = null;
/** De a una imagen por vez. */
export const calcularEnHilo: Calcular = (ir, antes, rayos) => {
  const uno = () => new Promise<Uint8Array>((ok, mal) => {
    if (ocio) clearTimeout(ocio);
    const h = (w ??= new Worker(new URL(import.meta.url)));
    h.unref();
    const fuera = () => {
      void h.terminate();
      if (w === h) w = null;
    };
    // Se sacan solo estos avisos: con removeAllListeners el hilo queda sordo para la imagen siguiente.
    const fin = (f: () => void) => {
      clearTimeout(tope);
      h.off('message', bien);
      h.off('error', falla);
      h.off('exit', corte);
      f();
    };
    const bien = (g: Uint8Array) => fin(() => {
      (ocio = setTimeout(fuera, OCIO_MS)).unref();
      ok(g);
    });
    const falla = (e: Error) => fin(() => {
      fuera();
      mal(e);
    });
    const corte = () => falla(new Error('se cortó el cálculo de la lluvia'));
    const tope = setTimeout(() => falla(new Error('el cálculo de la lluvia tardó demasiado')), TOPE_MS);
    h.on('message', bien);
    h.on('error', falla);
    h.on('exit', corte);
    h.postMessage({ ir, antes, rayos } satisfies Pedido);
  });
  const r = cola.then(uno);
  cola = r.catch(() => undefined);
  return r;
};
