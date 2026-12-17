/** Worker: funde el relleno de las alertas por nivel sin trabar el mapa (ver disolver.ts). */
import { dissolveByLevel, type FillInput } from './disolver.ts';

self.onmessage = (e: MessageEvent<{ id: number; features: FillInput[] }>) => {
  self.postMessage({ id: e.data.id, out: dissolveByLevel(e.data.features) });
};
