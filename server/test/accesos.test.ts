import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { ResumenPriv } from '../../shared/accesos.ts';
import { puede } from '../../shared/accesos.ts';
import { createApi } from '../api.ts';

test('accesos: lo que no es pago es para todos; lo pago, solo con acceso total', () => {
  const pagas = { videos: 'Videos largos' };
  assert.deepEqual([puede('mapa', 'todos', pagas), puede('videos', 'todos', pagas), puede('videos', 'total', pagas), puede('toString', 'todos', pagas)], [true, false, true, true]);
});

test('priv: el resumen pide sesión y da todos los accesos', async () => {
  const nada = { read: async () => null, write: async () => {}, donde: 'memoria', persistente: false };
  const api = createApi({ polling: false, ia: null, comentarios: nada as never, editor: { clave: 'clave-de-prueba', store: { persistente: false, donde: 'memoria', load: async () => [], save: async () => {} } } } as never);
  const pedir = async (path: string, init?: RequestInit) => (await api.handle(new Request(`http://x${path}`, init)))!;
  assert.equal((await pedir('/api/priv/resumen')).status, 401);
  assert.equal((await pedir('/api/priv/resumen', { headers: { authorization: `Bearer ${Date.now() + 1e6}.${'x'.repeat(43)}` } })).status, 401, 'un token inventado no entra');
  const { token } = (await (await pedir('/api/priv/entrar', { method: 'POST', body: JSON.stringify({ clave: 'clave-de-prueba' }) })).json()) as { token: string };
  const r = (await (await pedir('/api/priv/resumen', { headers: { authorization: `Bearer ${token}` } })).json()) as ResumenPriv;
  assert.equal(r.nivel, 'total');
  assert.ok(r.servidor === null && r.fuentes.length > 0 && r.fuentes.every((f) => f.nombre && f.grupo));
  assert.equal(r.comentarios.total, 0);
});
