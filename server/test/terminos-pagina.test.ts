import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createComunidad } from '../comunidad/index.ts';
import { TERMINOS_CUENTA } from '../../shared/comunidad.ts';

const leer = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const pagina = leer('public/terminos/index.html');

test('términos: el índice lleva a secciones que existen, y hay contacto', () => {
  const ids = [...pagina.matchAll(/<h2 id="([\w-]+)"/g)].map((m) => m[1]), links = [...pagina.matchAll(/href="#([\w-]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length > 15);
  assert.deepEqual(links, ids);
  assert.match(pagina, /mailto:aalexandergonzalez5@gmail\.com/);
});

test('términos: nombran a cada servicio que recibe algo de la persona, y se llega desde toda la web', () => {
  for (const x of ['Contabo', 'Brevo', 'OpenFreeMap', 'EOX', 'NASA', 'Amazon', 'inteligencia artificial']) assert.ok(pagina.includes(x), x);
  for (const f of ['src/ui/ajustes.ts', 'src/ui/panel.ts', 'src/inicio/inicio.ts', 'src/comunidad/comunidad.ts', 'public/fuentes/index.html']) assert.ok(leer(f).includes('/terminos/'), f);
});

test('términos: si cambian, quien ya tenía cuenta los tiene que aceptar, sin pedir otro código', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nb-ter-'));
  let codigo = '';
  const c = createComunidad({ dir, correo: async (_a, x) => void (codigo = x), segura: false })!;
  const ir = async (que: string, cookie = '', body?: unknown) => c.handle(new Request(`http://x/api/comunidad/${que}`, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  try {
    const ok = { mail: 'ana@ejemplo.com', acepto: true, terminos: TERMINOS_CUENTA };
    await ir('codigo', '', ok);
    const k = (await ir('entrar', '', { ...ok, codigo })).headers.get('set-cookie')!.split(';')[0];
    const nuevos = async () => ((await (await ir('estado', k)).json()) as { yo: { nuevos?: true } }).yo.nuevos;
    assert.equal(await nuevos(), undefined);
    const db = new DatabaseSync(join(dir, 'comunidad.db'));
    db.exec(`UPDATE usuarios SET terminos=${TERMINOS_CUENTA - 1}`);
    db.close();
    assert.equal(await nuevos(), true);
    assert.equal((await ir('aceptar-terminos', k, { ...ok, terminos: TERMINOS_CUENTA - 1 })).status, 403);
    assert.equal(await nuevos(), true);
    assert.equal((await ir('aceptar-terminos', k, ok)).status, 200);
    assert.equal(await nuevos(), undefined);
  } finally {
    c.cerrar();
    rmSync(dir, { recursive: true, force: true });
  }
});
