/** Web Worker del motor de teselas del radar (ver motor.ts). Mensajes: ver protocolo.ts. */
import { Engine, type EngineOptions, type FrameInfo, type ProductSetup } from './motor.ts';

type In =
  | { t: 'configure'; p: ProductSetup; o: EngineOptions }
  | { t: 'frames'; list: FrameInfo[] }
  | { t: 'render'; id: number; product: string; ids: number[]; z: number; x: number; y: number }
  | { t: 'values'; id: number; product: string; ids: number[]; z: number; x: number; y: number }
  | { t: 'sample'; id: number; product: string; frame: number; lng: number; lat: number; maxZ: number }
  | { t: 'cancel'; id: number };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<In>) => void) | null;
  postMessage(msg: unknown, transfer?: Transferable[]): void;
};
const engine = new Engine();
const canceled = new Set<number>();
/** Pedidos de tesela en curso (un aviso de cancelación de uno ya terminado se ignora). */
const pending = new Set<number>();

scope.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.t === 'configure') engine.configure(m.p, m.o);
    else if (m.t === 'frames') engine.setFrames(m.list);
    else if (m.t === 'cancel') {
      if (pending.has(m.id)) canceled.add(m.id);
    }
    else if (m.t === 'render') {
      pending.add(m.id);
      const bmp = await engine.render(m.product, m.ids, m.z, m.x, m.y, () => canceled.has(m.id)).finally(() => {
        pending.delete(m.id);
        canceled.delete(m.id);
      });
      scope.postMessage({ id: m.id, r: bmp }, bmp ? [bmp] : []);
    } else if (m.t === 'values') {
      const r = await engine.values(m.product, m.ids, m.z, m.x, m.y);
      scope.postMessage({ id: m.id, r }, r ? [r.v.buffer] : []);
    } else if (m.t === 'sample') scope.postMessage({ id: m.id, r: engine.sample(m.product, m.frame, m.lng, m.lat, m.maxZ) });
  } catch {
    if ('id' in m) scope.postMessage({ id: m.id, r: null });
  }
};
