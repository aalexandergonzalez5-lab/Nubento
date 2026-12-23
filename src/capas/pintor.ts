/**
 * Pinta las teselas que llegan con valores (lluvia, temperatura, vapor y foto) con la paleta elegida, en 1 a 4 workers
 * para que el mapa no se trabe. Cada variante (paleta, tema, modo) tiene su tabla de colores y su nombre, que va en la
 * dirección de la tesela: así MapLibre no reutiliza las pintadas de antes (el PNG original lo guarda el navegador).
 */
import type { Map as MlMap, RasterTileSource } from 'maplibre-gl';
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
    // En los celus de 8 núcleos, cuatro: al animar 24 h son cientos de teselas.
    const c = navigator.hardwareConcurrency || 2, n = c >= 8 ? 4 : c >= 6 ? 3 : c > 2 ? 2 : 1;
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
    if (!m || !v) return { data: await TRANSPARENTE() };
    const img = imagenDe(m[1]);
    for (let intento = 0; ; intento++) {
      try {
        const b = await (pintor ??= armar())(`${location.origin}/api/${m[1]}`, k, v.modo, abort.signal);
        return { data: b ?? (await TRANSPARENTE()) };
      } catch (e) {
        if (abort.signal.aborted) throw e;
        if (intento < 1) {
          await new Promise((r) => setTimeout(r, 1200));
          if (!abort.signal.aborted) continue;
          throw e;
        }
        fallas.add(img);
        alFallar?.();
        throw e;
      }
    }
  });
}

/**
 * Imágenes con alguna tesela que no llegó (mala señal, o el servidor todavía la está armando). El mapa las da por cargadas y no
 * las vuelve a pedir: hay que recargar la fuente, o ese cuadro queda vacío.
 */
const fallas = new Set<string>();
let alFallar: (() => void) | null = null;
export const avisarFallas = (fn: () => void) => (alFallar = fn);
/** `satelite/teselas/ir/20263570050/5/10/18.png?…` → `satelite/teselas/ir/20263570050/`. */
export const imagenDe = (url: string) => url.replace(/\d+\/\d+\/\d+\.png.*$/, '');
const fuentesConFalla = (map: MlMap) =>
  Object.entries(map.getStyle()?.sources ?? {}).flatMap(([id, s]) => {
    const u = s.type === 'raster' ? s.tiles?.[0] : undefined, img = u?.startsWith('nbval://') ? u.slice(8).split('{z}')[0] : '';
    return img && fallas.has(img) ? [{ id, img, tiles: s.type === 'raster' ? s.tiles! : [] }] : [];
  });
/** ¿A lo que se ve en ese mapa le falta algo? */
export const conFalla = (map: MlMap) => {
  if (!fallas.size) return false;
  const ids = new Set(fuentesConFalla(map).map((x) => x.id));
  return ids.size > 0 && map.getStyle().layers.some((l) => l.type === 'raster' && ids.has(l.source) && l.paint?.['raster-opacity'] !== 0);
};
/** Vuelve a pedir lo que falló. */
export function recargarFallas(maps: MlMap[]) {
  if (!fallas.size) return;
  const xs = maps.flatMap((m) => fuentesConFalla(m).map((x) => ({ m, ...x })));
  fallas.clear();
  for (const x of xs) (x.m.getSource(x.id) as RasterTileSource | undefined)?.setTiles(x.tiles);
}
