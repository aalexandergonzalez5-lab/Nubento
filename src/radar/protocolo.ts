/**
 * Protocolo "nbradar://" de MapLibre: cada tesela del radar es el mosaico de los barridos de un momento, pintado
 * con la paleta elegida.
 *   nbradar://{producto}/{id1-id2-…}/{z}/{x}/{y}?v={versión}
 * La versión cambia cuando cambia la paleta, Hi-Res, el mosaico o "conservar núcleos": así MapLibre no reutiliza
 * teselas pintadas de antes. El PNG original lo guarda la caché del navegador (es inmutable).
 *
 * El trabajo pesado (bajar, leer valores, mosaico, pintar) lo hace motor.ts dentro de 2 o 3 Web Workers, así el
 * hilo que dibuja la pantalla queda libre y la animación no se traba. Cada tesela va siempre al mismo worker
 * (según su posición): así cada uno guarda las teselas que leyó y no se repite trabajo.
 * Sin workers con canvas (navegadores viejos), el motor corre acá mismo, como antes.
 */
import type { RadarFrame, RadarProduct } from '../../shared/radar.ts';
import { buildLut, liftDarkColors, type Palette } from './paletas.ts';
import { HDR_RANGE, HDR_STEPS, ROT_RANGE, SRV_RANGE } from './derivados.ts';
import { Engine, type EngineOptions, type FrameInfo, type ProductSetup, type Sample } from './motor.ts';

/** Mapa oscuro (tema elegido). Fuera del navegador (pruebas): no. */
const darkMap = () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'oscuro';

export const SCHEME = 'nbradar';

let registered = false;

interface Backend {
  broadcast(msg: { t: 'configure'; p: ProductSetup; o: EngineOptions } | { t: 'frames'; list: FrameInfo[] }): void;
  render(product: string, ids: number[], z: number, x: number, y: number, signal: AbortSignal): Promise<ImageBitmap | null>;
  values(product: string, ids: number[], z: number, x: number, y: number): Promise<{ v: Float32Array; w: number; h: number } | null>;
  sample(product: string, frame: number, lng: number, lat: number, maxZ: number): Promise<Sample | undefined>;
}

/** Motor en el hilo principal (sin workers). */
function localBackend(): Backend {
  const e = new Engine();
  return {
    broadcast: (m) => (m.t === 'configure' ? e.configure(m.p, m.o) : e.setFrames(m.list)),
    render: (p, ids, z, x, y, signal) => e.render(p, ids, z, x, y, () => signal.aborted),
    values: (p, ids, z, x, y) => e.values(p, ids, z, x, y),
    sample: async (p, f, lng, lat, maxZ) => e.sample(p, f, lng, lat, maxZ),
  };
}

/** Motor repartido en workers. */
function workerBackend(n: number): Backend {
  const workers = Array.from({ length: n }, () => new Worker(new URL('./motor.worker.ts', import.meta.url), { type: 'module' }));
  const pending = new Map<number, (r: unknown) => void>();
  let next = 1;
  for (const w of workers) w.onmessage = (e: MessageEvent<{ id: number; r: unknown }>) => {
    pending.get(e.data.id)?.(e.data.r);
    pending.delete(e.data.id);
  };
  const call = <T>(w: Worker, msg: Record<string, unknown>) => {
    const id = next++;
    return { id, done: new Promise<T>((res) => { pending.set(id, res as (r: unknown) => void); w.postMessage({ ...msg, id }); }) };
  };
  // Misma posición → mismo worker (y su caché de teselas leídas).
  const route = (z: number, x: number, y: number) => workers[(((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % n];
  return {
    broadcast: (m) => workers.forEach((w) => w.postMessage(m)),
    render: (product, ids, z, x, y, signal) => {
      const w = route(z, x, y);
      const { id, done } = call<ImageBitmap | null>(w, { t: 'render', product, ids, z, x, y });
      signal.addEventListener('abort', () => w.postMessage({ t: 'cancel', id }), { once: true });
      return done;
    },
    values: (product, ids, z, x, y) => call<{ v: Float32Array; w: number; h: number } | null>(route(z, x, y), { t: 'values', product, ids, z, x, y }).done,
    // Las teselas de un punto están en distintos workers según el zoom: se pregunta a todos y gana la de más detalle.
    sample: async (product, frame, lng, lat, maxZ) => {
      const rs = await Promise.all(workers.map((w) => call<Sample | undefined>(w, { t: 'sample', product, frame, lng, lat, maxZ }).done));
      return rs.filter((r): r is Sample => !!r).sort((a, b) => b.z - a.z)[0];
    },
  };
}

function makeBackend(): Backend {
  const canWork = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined';
  if (!canWork) return localBackend();
  try {
    const cores = navigator.hardwareConcurrency || 2;
    return workerBackend(Math.max(1, Math.min(3, cores - 1)));
  } catch {
    return localBackend();
  }
}

let backend: Backend | null = null;
const be = () => (backend ??= makeBackend());

/** Caja y ubicación del radar de cada barrido: para no pedir teselas fuera del barrido y para el mosaico. */
export function setFrames(fs: RadarFrame[], sites: Map<string, { lat: number; lon: number }>) {
  const list: FrameInfo[] = [];
  for (const f of fs) {
    const s = sites.get(f.radar);
    if (s) list.push(f.pair === undefined ? [f.id, f.bbox, s.lat, s.lon] : [f.id, f.bbox, s.lat, s.lon, f.pair]);
  }
  be().broadcast({ t: 'frames', list });
}

/** Arma lo necesario para pintar un producto con una paleta. Devuelve false si el producto no trae paleta lectora. */
export function configure(
  p: RadarProduct,
  palette: Palette,
  interp: boolean,
  merge: 'max' | 'nearest' = 'max',
  keepPeaks = true,
  native = 7,
  /** Para productos calculados: valor de la fuente (p. ej. dBZ) → valor del producto (p. ej. mm/h). */
  transform?: (v: number) => number,
  /** Granizo: el producto par (Z 0,5°), con su paleta lectora. */
  pairProduct?: RadarProduct,
  /** Granizo: Z mínima para marcar (dBZ). */
  pairMinZ = -Infinity,
  /** Granizo: la reflectividad en gris de fondo (null: sin fondo); `dark`: tonos para el mapa oscuro. */
  context: { dark: boolean } | null = null,
  /** De dónde salen las teselas, si no es la fuente del producto (acumulado: la ventana y la fórmula, ver accSrc). */
  srcOverride?: string,
  /** Rotación: las dos direcciones (valor absoluto) en vez de solo la ciclónica. */
  both = false,
  /** SRV: movimiento de las tormentas [este, norte] en m/s. */
  motion?: [number, number],
): boolean {
  const enc = p.encoding;
  if (!enc) return false;
  const pe = pairProduct?.encoding;
  const kind = p.derived?.kind === 'rotacion' ? 'rot' : p.derived?.kind === 'divergencia' ? 'div' : p.derived?.kind === 'srv' ? 'srv' : 'hdr';
  if (p.derived && 'pair' in p.derived && !pe) return false;
  const range: [number, number] = kind === 'hdr' ? HDR_RANGE : kind === 'srv' ? SRV_RANGE : ROT_RANGE;
  const [lo, hi, n] = pe ? [range[0], range[1], HDR_STEPS] : [enc.vmin, enc.vmax, enc.colors.length];
  be().broadcast({
    t: 'configure',
    p: {
      product: p.id,
      src: srcOverride ?? p.derived?.source ?? p.id,
      colors: enc.colors,
      vmin: enc.vmin,
      vmax: enc.vmax,
      lut: pe ? contextLut(palette, range, context?.dark ?? false) : darkMap() ? liftDarkColors(buildLut(palette, lo, hi, n, transform)) : buildLut(palette, lo, hi, n, transform),
      pair: pe && pairProduct ? { kind, range, both, motion, src: pairProduct.id, colors: pe.colors, vmin: pe.vmin, vmax: pe.vmax, minZ: pairMinZ, context: Boolean(context) } : undefined,
    },
    o: { hiRes: interp, merge, keepPeaks, nativeZoom: native },
  });
  return true;
}

/** Tabla de granizo y rotación: 256 grises (reflectividad de fondo, más opaco cuanto más fuerte) + 256 de la paleta. */
function contextLut(palette: Palette, range: [number, number], dark: boolean): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(HDR_STEPS * 2 * 4);
  for (let i = 0; i < HDR_STEPS; i++) {
    const t = i / (HDR_STEPS - 1);
    const g = dark ? 140 + 100 * t : 160 - 110 * t;
    lut.set([g, g, Math.min(255, g + 10), Math.round(255 * (0.4 + 0.5 * t))], i * 4);
  }
  lut.set(buildLut(palette, range[0], range[1], HDR_STEPS), HDR_STEPS * 4);
  return lut;
}

const empty = () => createImageBitmap(new ImageData(1, 1));

async function load(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const m = /^nbradar:\/\/([a-z]+)\/([\d-]+)\/(\d+)\/(\d+)\/(\d+)/.exec(url);
  if (!m) return empty();
  const bmp = await be().render(m[1], m[2].split('-').map(Number), Number(m[3]), Number(m[4]), Number(m[5]), signal);
  return bmp ?? empty();
}

/** Valores del mosaico (máximo) en una tesela, en la unidad del producto (NaN = sin eco). Para el nowcasting. */
export function mosaicValues(product: string, ids: number[], z: number, x: number, y: number) {
  return be().values(product, ids, z, x, y);
}

/**
 * Valor del dato en un punto para un barrido, leído de la tesela ya cargada de mayor detalle.
 * undefined: no hay tesela cargada ahí (fuera de la vista o todavía bajando). v null: sin eco en ese punto.
 */
export function sampleAt(product: string, frameId: number, lng: number, lat: number, maxZ: number): Promise<Sample | undefined> {
  return be().sample(product, frameId, lng, lat, maxZ);
}

/** Registra el protocolo en MapLibre (una sola vez). */
export async function registerProtocol() {
  if (registered) return;
  registered = true;
  const { addProtocol } = await import('maplibre-gl');
  addProtocol(SCHEME, async (params, abort) => ({ data: await load(params.url, abort.signal) }));
}
