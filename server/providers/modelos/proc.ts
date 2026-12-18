/**
 * Proceso aparte para los modelos: baja y resume una corrida, la devuelve y se cierra (así se libera toda la memoria).
 * Corre con prioridad baja (ver correr.ts): en el servidor chico, la página se atiende primero.
 */
import { computeRun } from './index.ts';
import { ecmwf, gfs, httpNet, icon, type ModelSource } from './fuentes.ts';
import type { ModelId } from '../../../shared/modelos.ts';

const make: Record<ModelId, () => ModelSource> = { ecmwf: () => ecmwf(httpNet()), gfs: () => gfs(httpNet()), icon: () => icon(httpNet()) };

process.on('message', async (m: { id: ModelId; run: string }) => {
  try {
    // Sin pausas entre pasos: la prioridad baja ya deja pasar primero al servidor.
    const days = await computeRun(make[m.id](), new Date(m.run), 0);
    process.send!({ days }, () => process.exit(0));
  } catch (e) {
    process.send!({ error: (e as Error).message }, () => process.exit(0));
  }
});
// Si el servidor se cierra, este también.
process.on('disconnect', () => process.exit(0));
