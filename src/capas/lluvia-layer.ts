/**
 * Lluvia estimada por satélite en MapLibre: una fuente raster por cuadro de la barra de tiempo. Para animar no se
 * recargan teselas: los cuadros quedan cargados y se cambia la opacidad. Las teselas se piden con un protocolo propio,
 *   nblluvia://{producto}/{id}/{z}/{x}/{y}?v={cálculo}&k={variante}
 * que las baja y las pinta con la paleta elegida en 1 o 2 workers. La variante cambia con la paleta, el tema y el
 * suavizado: así MapLibre no reutiliza teselas pintadas de antes (el PNG original lo guarda el navegador).
 */
import type { Map as MlMap } from 'maplibre-gl';
import { RAIN_CREDIT, type RainFrame, type RainProductId } from '../../shared/lluvia.ts';
import { SAT_REGION } from '../../shared/satelite.ts';
import type { Opciones } from './options.ts';
import type { Palette } from './paletas.ts';
import { lutDe } from './pintar.ts';
import { teselaPintada } from './tesela.ts';

const SCHEME = 'nblluvia';
/** La lluvia va debajo de los bordes de los avisos y de los nombres del mapa. */
const ABOVE = ['nb-alert-line'];
const srcId = (k: string) => `nb-lluvia-${k}`;
export const frameKey = (f: RainFrame) => `${f.id}-${f.v}`;

// ---------- pintado ----------
const luts = new Map<string, { lut: Uint8ClampedArray; suave: boolean }>();
type Pintor = (url: string, k: string, suave: boolean, signal: AbortSignal) => Promise<ImageBitmap | null>;
let workers: Worker[] = [];
let pintor: Pintor | null = null;

function armarPintor(): Pintor {
  const aca: Pintor = (url, k, suave, signal) => teselaPintada(url, luts.get(k)!.lut, suave, signal);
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
  return (url, k, suave, signal) =>
    new Promise((ok, mal) => {
      const n = ++id, w = workers[n % workers.length];
      esperan.set(n, { ok, mal });
      signal.addEventListener('abort', () => w.postMessage({ t: 'cancelar', id: n }), { once: true });
      w.postMessage({ t: 'pintar', id: n, url, k, suave });
    });
}

/** Deja lista la tabla de colores y devuelve la variante (para la dirección de las teselas). */
export function variante(pal: Palette, lo: number, smooth: boolean, version: number): string {
  const oscuro = document.documentElement.dataset.theme === 'oscuro';
  const k = `${pal.id}.${version}.${oscuro ? 'o' : 'c'}${smooth ? 's' : ''}`;
  if (!luts.has(k)) {
    const lut = lutDe(pal, lo, oscuro);
    luts.set(k, { lut, suave: smooth });
    for (const w of workers) w.postMessage({ t: 'lut', k, lut });
  }
  return k;
}

let registrado = false;
export async function registrarProtocolo() {
  if (registrado) return;
  registrado = true;
  const { addProtocol } = await import('maplibre-gl');
  addProtocol(SCHEME, async ({ url }, abort) => {
    const m = /^nblluvia:\/\/([a-z0-9]+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)\?v=(\d+)&k=(.+)$/.exec(url);
    const v = m && luts.get(decodeURIComponent(m[7]));
    const b = m && v ? await (pintor ??= armarPintor())(`${location.origin}/api/lluvia/teselas/${m[1]}/${m[2]}/${m[3]}/${m[4]}/${m[5]}.png?v=${m[6]}`, decodeURIComponent(m[7]), v.suave, abort.signal) : null;
    return { data: b ?? (await createImageBitmap(new ImageData(1, 1))) };
  });
}

// ---------- capas ----------
export class LluviaLayer {
  private map: MlMap;
  private shown = new Set<string>();
  /** Cuadro a la vista (para la animación: cambiar solo dos capas por paso). */
  private visible: string | null = null;
  private opacity = -1;
  private beforeId: string | undefined;
  private grupo = '';

  constructor(map: MlMap) {
    this.map = map;
  }

  /** Después de cargar o cambiar el estilo del mapa (las capas se pierden con setStyle). */
  attach(fallbackBeforeId: string | undefined) {
    this.shown.clear();
    this.visible = null;
    this.beforeId = ABOVE.find((l) => this.map.getLayer(l)) ?? fallbackBeforeId;
  }

  private add(k: string, f: RainFrame, p: RainProductId, v: string, o: Opciones) {
    this.map.addSource(srcId(k), {
      type: 'raster',
      tiles: [`${SCHEME}://${p}/${f.id}/{z}/{x}/{y}?v=${f.v}&k=${encodeURIComponent(v)}`],
      // Teselas de 256 px dibujadas a 512. En zoom 6 ya hay un píxel por celda (~2 km): más zoom no agrega detalle.
      tileSize: 512,
      bounds: [SAT_REGION.w, SAT_REGION.s, SAT_REGION.e, SAT_REGION.n],
      maxzoom: 7,
      attribution: RAIN_CREDIT,
    });
    this.map.addLayer(
      { id: srcId(k), type: 'raster', source: srcId(k), paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': o.smooth ? 'linear' : 'nearest' } },
      this.beforeId && this.map.getLayer(this.beforeId) ? this.beforeId : undefined,
    );
    this.shown.add(k);
  }

  private remove(k: string) {
    if (k === this.visible) this.visible = null;
    if (this.map.getLayer(srcId(k))) this.map.removeLayer(srcId(k));
    if (this.map.getSource(srcId(k))) this.map.removeSource(srcId(k));
    this.shown.delete(k);
  }

  /** Deja en el mapa exactamente los cuadros `keep` (cargados, para animar sin esperas) y muestra solo `cur`. */
  sync(keep: RainFrame[], cur: RainFrame | null, o: Opciones, p: RainProductId, v: string) {
    if (`${p}|${v}` !== this.grupo) {
      this.clear();
      this.grupo = `${p}|${v}`;
    }
    const want = new Map(keep.map((f) => [frameKey(f), f]));
    for (const k of [...this.shown]) if (!want.has(k)) this.remove(k);
    for (const [k, f] of want) if (!this.shown.has(k)) this.add(k, f, p, v, o);
    const ver = cur ? frameKey(cur) : null;
    if (ver === this.visible && o.opacity === this.opacity) return;
    if (this.visible && this.visible !== ver && this.shown.has(this.visible)) this.map.setPaintProperty(srcId(this.visible), 'raster-opacity', 0);
    if (ver && this.shown.has(ver)) this.map.setPaintProperty(srcId(ver), 'raster-opacity', o.opacity);
    this.visible = ver;
    this.opacity = o.opacity;
  }

  /** Si las teselas a la vista de ese cuadro ya están (para no mostrar un cuadro a medio cargar). */
  isLoaded(f: RainFrame | null) {
    return !f || !this.shown.has(frameKey(f)) || this.map.isSourceLoaded(srcId(frameKey(f)));
  }

  clear() {
    for (const k of [...this.shown]) this.remove(k);
  }
}
