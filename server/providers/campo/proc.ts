/** Proceso aparte, con prioridad baja, para bajar y abrir los archivos (ver ../modelos/correr.ts): la memoria se libera al terminar. */
import { httpNet } from '../modelos/fuentes.ts';
import { bajarCorrida, bajarDia, type IdCampo } from './bajar.ts';

process.on('message', async (m: { id?: IdCampo; run?: string; dias?: string[] }) => {
  try {
    const net = httpNet();
    if (m.dias) {
      // De a tres días por vez; cada uno se manda apenas está, en orden.
      const cola = m.dias.map((d) => () => bajarDia(net, d).catch(() => null)), van: Promise<unknown>[] = [];
      for (const [k, f] of cola.entries()) {
        van.push(f());
        if (k >= 2) process.send!({ dia: await van[k - 2] });
      }
      for (const p of van.slice(Math.max(0, cola.length - 2))) process.send!({ dia: await p });
      process.send!({ fin: true }, () => process.exit(0));
    } else process.send!({ pasos: await bajarCorrida(m.id!, net, new Date(m.run!)) }, () => process.exit(0));
  } catch (e) {
    process.send!({ error: (e as Error).message }, () => process.exit(0));
  }
});
process.on('disconnect', () => process.exit(0));
