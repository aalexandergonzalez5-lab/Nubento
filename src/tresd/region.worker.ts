/** Baja una imagen de toda la zona y arma las nubes fuera del hilo de la pantalla. */
import { levantar, type Mapa3D } from '../../shared/mapa3d.ts';

export interface Pedido { n: number; id: string; paso: 1 | 2; perfil: number[]; nucleos: Mapa3D['cuadros'][number]['n']; nubes: number | null }
const bin = async (u: string) => {
  const r = await fetch(u);
  if (!r.ok) throw new Error(String(r.status));
  return new Uint8Array(await r.arrayBuffer());
};
self.onmessage = async ({ data: p }: MessageEvent<Pedido>) => {
  try {
    const [ir, m] = await Promise.all([bin(`/api/satelite/mapa3d/ir?id=${p.id}&paso=${p.paso}`), p.nubes ? bin(`/api/satelite/mapa3d/nubes?t=${p.nubes}`).catch(() => null) : null]);
    const r = levantar(ir, p.paso, p.perfil, p.nucleos, m && { alto: m.subarray(0, m.length / 2), tau: m.subarray(m.length / 2) });
    self.postMessage({ n: p.n, r }, { transfer: [r.datos.buffer] });
  } catch (e) {
    self.postMessage({ n: p.n, error: String(e) });
  }
};
