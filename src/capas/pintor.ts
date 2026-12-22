/**
 * Pinta las teselas que llegan con valores (lluvia, temperatura, vapor y foto) con la paleta elegida, en 1 o 2 workers
 * para que el mapa no se trabe. Cada variante (paleta, tema, modo) tiene su tabla de colores y su nombre, que va en la
 * dirección de la tesela: así MapLibre no reutiliza las pintadas de antes (el PNG original lo guarda el navegador).
 */
import type { Modo } from './pintar.ts';
import { teselaPintada } from './tesela.ts';

const luts = new Map<string, { lut: Uint8ClampedArray; modo: Modo }>();
type Pintor = (url: string, k: string, modo: Modo, signal: AbortSignal) => Promise<ImageBitmap | null>;
let workers: Worker[] = [];
let pintor: Pintor | null = null;

function armar(): Pintor {
  const aca: Pintor = (url, k, modo, signal) => teselaPintada(url, luts.get(k)!.lut, modo, signal);
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return aca;
  try {
    const n = (navigator.hardwareConcurrency || 2) > 2 ? 2 : 1;
    workers = Array.from({ length: n }, () => new Worker(new URL('./pintar.worker.ts', import.meta.url), { type: 'module' }));
  } catch {
    return aca;
  }
  const esperan = new Map<number, { ok: (b: ImageBitmap | null) => void; mal: (e: Error) => void }>();
  for (const w of workers)
    w.onmessage = (e: MessageEvent<{ id: number; r: ImageBitmap | null; error: string }>) => {
      const p = esperan.get(e.data.id);
      esperan.delete(e.data.id);
      if (e.data.error) p?.mal(new Error(e.data.error));
      else p?.ok(e.data.r);
    };
  for (const [k, v] of luts) for (const w of workers) w.postMessage({ t: 'lut', k, lut: v.lut });
  let id = 0;
  return (url, k, modo, signal) =>
    new Promise((ok, mal) => {
      const n = ++id, w = workers[n % workers.length];
      esperan.set(n, { ok, mal });
      signal.addEventListener('abort', () => w.postMessage({ t: 'cancelar', id: n }), { once: true });
      w.postMessage({ t: 'pintar', id: n, url, k, modo });
    });
}

/** Deja lista una variante (la tabla se arma solo la primera vez). */
export function prepararVariante(k: string, modo: Modo, lut: () => Uint8ClampedArray): string {
  if (!luts.has(k)) {
    const v = { lut: lut(), modo };
    luts.set(k, v);
    for (const w of workers) w.postMessage({ t: 'lut', k, lut: v.lut });
  }
  return k;
}

const TRANSPARENTE = () => createImageBitmap(new ImageData(1, 1));
let registrado = false;
/** `nbval://lluvia/teselas/…png?…&k={variante}` → `/api/lluvia/teselas/…png?…`, pintada. */
export async function registrarProtocolo() {
  if (registrado) return;
  registrado = true;
  const { addProtocol } = await import('maplibre-gl');
  addProtocol('nbval', async ({ url }, abort) => {
    const m = /^nbval:\/\/([\w./-]+\?.*)&k=([^&]+)$/.exec(url), k = m ? decodeURIComponent(m[2]) : '';
    const v = luts.get(k);
    const b = m && v ? await (pintor ??= armar())(`${location.origin}/api/${m[1]}`, k, v.modo, abort.signal) : null;
    return { data: b ?? (await TRANSPARENTE()) };
  });
}
