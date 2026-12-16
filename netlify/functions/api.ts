/**
 * Función de Netlify: atiende /api/* con la misma API que el servidor Node.
 * Sin procesos de fondo: los avisos del SMN se actualizan a pedido (ver server/api.ts)
 * y la CDN de Netlify guarda las respuestas unos segundos para que la función corra poco.
 */
import { createApi } from '../../server/api.ts';
import { httpUpstream } from '../../server/providers/webmet/index.ts';

// Netlify corta la función a los 10 s: se responde con lo que haya a los 7 s.
const api = createApi({ radarUpstream: httpUpstream(), polling: false, waitBudgetMs: 7000 });

export default async (req: Request): Promise<Response> =>
  (await api.handle(req)) ?? new Response('No encontrado', { status: 404 });

export const config = { path: '/api/*' };
