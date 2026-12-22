import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archivoDatos, discoConViejo, githubFile, localFile, motivo, traerViejo, type TextFile } from '../github-file.ts';
import { PushService } from '../push/index.ts';
import { createComentarios } from '../comentarios.ts';

/** GitHub de mentira: guarda el archivo y responde como la API de contenidos (más de 1 MB: sin contenido en el JSON). */
function fakeGithub() {
  let file: { bytes: Buffer; sha: string } | null = null;
  let n = 0;
  const f = (async (url: string, init: RequestInit = {}) => {
    const h = init.headers as Record<string, string>;
    if (init.method === 'PUT') {
      const b = JSON.parse(init.body as string) as { content: string; sha?: string };
      if (file && b.sha !== file.sha) return new Response('{"message":"sha"}', { status: 409 });
      file = { bytes: Buffer.from(b.content, 'base64'), sha: `s${++n}` };
      return Response.json({ content: { sha: file.sha } });
    }
    if (!file) return new Response('{}', { status: 404 });
    if (h.accept === 'application/vnd.github.raw') return new Response(new Uint8Array(file.bytes));
    const big = file.bytes.length > 1_000_000;
    return Response.json({ sha: file.sha, size: file.bytes.length, content: big ? '' : file.bytes.toString('base64') });
  }) as typeof fetch;
  return f;
}

test('archivo en GitHub: binario chico y de más de 1 MB (se pide crudo)', async () => {
  const gh = githubFile({ token: 't', repo: 'a/b', branch: 'datos', path: 'x.bin', fetchImpl: fakeGithub() });
  assert.equal(await gh.readBytes(), null);
  const small = Buffer.from([0, 255, 1, 128]);
  await gh.writeBytes(small, 'm');
  assert.deepEqual(await gh.readBytes(), small);
  const big = Buffer.alloc(1_200_000, 7);
  await gh.writeBytes(big, 'm');
  assert.deepEqual(await gh.readBytes(), big);
  await gh.write('hola ñ', 'm');
  assert.equal(await gh.read(), 'hola ñ');
});

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Un «GitHub» que se puede cortar y prender. */
function cortable(texto: string | null) {
  const o = { anda: false, escrituras: 0, texto };
  const f = {
    persistente: true, donde: 'viejo',
    read: async () => { if (!o.anda) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); return o.texto; },
    write: async () => void o.escrituras++, readBytes: async () => null, writeBytes: async () => void o.escrituras++,
  } as TextFile;
  return { o, f };
}

test('suscripciones: con GitHub caído se guardan en el disco, y lo viejo se suma cuando vuelve', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nb-'));
  try {
    const sub = (n: string) => ({ sub: { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'a', auth: 'b' } }, lon: -60, lat: -32 });
    let viejo = '';
    const mem = { persistente: true, donde: 'm', read: async () => null, write: async (t: string) => void (viejo = t), readBytes: async () => null, writeBytes: async () => {} } as TextFile;
    const nuevo = (file: TextFile, log: string[] = []) => new PushService({ file, secret: 's', url: 'https://nubento.example', log: (m: string) => void log.push(m), features: () => [], storms: async () => null, near: async () => null } as unknown as ConstructorParameters<typeof PushService>[0]);
    const a = nuevo(mem);
    for (const n of ['1', '2', '3']) await a.subscribe(sub(n));
    await a.saveNow();

    const { o, f } = cortable(viejo), ruta = join(dir, 'avisos', 's.bin'), log: string[] = [];
    const b = nuevo(discoConViejo(ruta, f), log);
    await b.subscribe(sub('4'));
    await b.unsubscribe(sub('1').sub.endpoint);
    await b.saveNow();
    assert.match(log.join(), /ENOTFOUND/);
    // Reinicio con GitHub todavía caído: la nueva sigue, y lo viejo no se pisó.
    const c = nuevo(discoConViejo(ruta, f));
    await c.ready;
    assert.equal(c.count, 1);
    assert.equal(o.escrituras, 0);
    // Vuelve GitHub: se suman las de antes, una sola vez.
    o.anda = true;
    const d = nuevo(discoConViejo(ruta, f));
    await d.ready;
    await espera(60);
    assert.equal(d.count, 4);
    await d.unsubscribe(sub('2').sub.endpoint);
    await d.saveNow();
    const e = nuevo(discoConViejo(ruta, f));
    await e.ready;
    await espera(60);
    assert.equal(e.count, 3);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('suscripciones: una baja hecha mientras faltaba lo viejo no revive; se reintenta solo', async () => {
  const { o, f } = cortable('x');
  const dir = await mkdtemp(join(tmpdir(), 'nb-'));
  try {
    const file = discoConViejo(join(dir, 'a'), f);
    let trajo = 0;
    await traerViejo(file, () => void trajo++, () => {}, 'p', 10);
    assert.equal(trajo, 0);
    o.anda = true;
    // El reintento no mantiene vivo al proceso: se espera acá.
    await espera(80);
    assert.equal(trajo, 1);
    assert.equal(await file.viejo!(), null);
    assert.deepEqual(await readdir(dir), ['a.traido']);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('comentarios: lo viejo se suma sin perder los nuevos', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nb-'));
  try {
    const manda = (c: ReturnType<typeof createComentarios>, texto: string) => c.publicar({ tipo: 'idea', texto }, '1.1.1.1');
    let viejo = '';
    const mem = { ...localFile(join(dir, 'no')), write: async (t: string) => void (viejo = t) };
    await manda(createComentarios({ file: mem, secret: 's', now: () => 1e12 }), 'comentario de antes');
    await espera(2100);
    const { o, f } = cortable(viejo);
    o.anda = true;
    const c = createComentarios({ file: discoConViejo(join(dir, 'c'), f), secret: 's' });
    await manda(c, 'comentario nuevo');
    await espera(60);
    assert.deepEqual((await c.listar()).map((x) => x.texto), ['comentario nuevo', 'comentario de antes']);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('dónde se guarda: disco en el servidor propio, como antes en Render y al probar', async () => {
  assert.equal(archivoDatos('a/b', false, { NODE_ENV: 'production', NUBENTO_DATOS: '/x' }).donde, 'disco del servidor');
  assert.match(archivoDatos('a/b', false, { NODE_ENV: 'production', RENDER_EXTERNAL_URL: 'https://x', NUBENTO_GH_TOKEN: 't' }).donde, /GitHub/);
  assert.match(archivoDatos('a/b', false, {}).donde, /temporal/);
  assert.equal(motivo(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })), 'fetch failed: ENOTFOUND');
});
