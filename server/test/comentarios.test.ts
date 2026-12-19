import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createComentarios } from '../comentarios.ts';

test('comentarios: se guardan cifrados, se listan, se borran y hay freno por IP', async () => {
  let stored = '';
  const file = { read: async () => stored, write: async (t: string) => void (stored = t), readBytes: async () => null, writeBytes: async () => {} } as never;
  let t = Date.parse('2026-12-19T12:00:00Z');
  const c = createComentarios({ file, secret: 'secreto-de-prueba', now: () => t });
  assert.equal((await c.publicar({ tipo: 'error', texto: 'no' }, '1.1.1.1')).status, 400);
  assert.equal((await c.publicar({ tipo: 'error', texto: 'El radar no carga', contacto: 'yo@ejemplo' }, '1.1.1.1')).status, 200);
  const [x] = await c.listar();
  assert.equal(x.texto, 'El radar no carga');
  // Se guarda cifrado: ni el texto ni el contacto quedan legibles en el archivo.
  await new Promise((r) => setTimeout(r, 2100));
  assert.ok(stored.startsWith('v1.'));
  assert.ok(!stored.includes('radar') && !stored.includes('ejemplo'));
  // Y se vuelve a leer con la misma clave.
  const c2 = createComentarios({ file, secret: 'secreto-de-prueba' });
  assert.equal((await c2.listar())[0].texto, 'El radar no carga');
  // Freno: 5 por IP cada 10 min.
  for (let i = 0; i < 4; i++) assert.equal((await c.publicar({ texto: `idea ${i}` }, '1.1.1.1')).status, 200);
  assert.equal((await c.publicar({ texto: 'otra más' }, '1.1.1.1')).status, 429);
  assert.equal((await c.publicar({ texto: 'otra IP' }, '2.2.2.2')).status, 200);
  t += 11 * 60_000;
  assert.equal((await c.publicar({ texto: 'ya pasó el freno' }, '1.1.1.1')).status, 200);
  assert.ok(await c.borrar(x.id));
  assert.equal((await c.listar()).some((k) => k.id === x.id), false);
});
