/** Proceso aparte para la carta: baja los campos, busca los frentes y se cierra (prioridad baja, ver index.ts). */
import { httpNet } from '../modelos/fuentes.ts';
import { calcular, type Extra } from './datos.ts';

process.on('message', async (m: { run: string; desde: number; hasta: number; extra?: Extra }) => {
  try {
    const cartas = await calcular(httpNet(), new Date(m.run), m.desde, m.hasta, m.extra);
    process.send!({ cartas }, () => process.exit(0));
  } catch (e) {
    process.send!({ error: (e as Error).message }, () => process.exit(0));
  }
});
process.on('disconnect', () => process.exit(0));
