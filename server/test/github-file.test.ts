import { test } from 'node:test';
import assert from 'node:assert/strict';
import { githubFile } from '../github-file.ts';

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
