import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEditor, githubStore, validar, aFeatures, type AlertaManual, type EditorStore } from '../editor.ts';
import { listaDeptos } from '../geo/zonas.ts';

const memStore = (): EditorStore & { saved: AlertaManual[][] } => {
  const saved: AlertaManual[][] = [];
  return { persistente: true, donde: 'memoria', saved, load: async () => [], save: async (l) => void saved.push(l) };
};
const req = (path: string, init: RequestInit & { ip?: string } = {}) =>
  new Request(`https://x${path}`, { ...init, headers: { 'x-forwarded-for': init.ip ?? '1.1.1.1', ...(init.headers as Record<string, string>) } });
const post = (clave: string, ip?: string) => req('/api/priv/entrar', { method: 'POST', body: JSON.stringify({ clave }), ip });

const sanLuis = listaDeptos().filter((d) => d.p === 'San Luis').slice(0, 3).map((d) => d.id);
const alerta = (extra: Partial<AlertaManual> = {}) => ({
  nivel: 'amarillo',
  fenomeno: 'Tormentas',
  desde: new Date(Date.now() - 3600_000).toISOString(),
  hasta: new Date(Date.now() + 6 * 3600_000).toISOString(),
  deptos: sanLuis,
  nota: 'copiado de smn.gob.ar/alertas',
  ...extra,
});

test('editor: sin clave configurada queda apagado', async () => {
  const ed = createEditor({ clave: undefined, store: memStore(), onChange() {} });
  assert.equal((await (await ed.handle(req('/api/priv/estado'))).json()).habilitado, false);
  assert.equal((await ed.handle(post('loquesea'))).status, 503);
  assert.equal((await ed.handle(req('/api/priv/alertas'))).status, 503);
});

test('editor: clave, token, guardar y publicar como manual', async () => {
  const store = memStore();
  let cambios = 0;
  const ed = createEditor({ clave: 'una-clave-larga', store, onChange: () => cambios++ });
  assert.equal((await ed.handle(post('mal'))).status, 401);
  assert.equal((await ed.handle(req('/api/priv/alertas'))).status, 401, 'sin token no hay acceso');
  const { token } = await (await ed.handle(post('una-clave-larga'))).json();
  const auth = { authorization: `Bearer ${token}` };
  assert.equal((await ed.handle(req('/api/priv/alertas', { headers: auth }))).status, 200);
  assert.equal((await ed.handle(req('/api/priv/alertas', { headers: { authorization: `Bearer ${token.slice(0, -2)}xx` } }))).status, 401);

  const bad = await ed.handle(req('/api/priv/alertas', { method: 'PUT', headers: auth, body: JSON.stringify({ alertas: [alerta({ deptos: ['nope'] })] }) }));
  assert.equal(bad.status, 400);

  const ok = await ed.handle(req('/api/priv/alertas', { method: 'PUT', headers: auth, body: JSON.stringify({ alertas: [alerta()] }) }));
  assert.equal(ok.status, 200);
  assert.equal(store.saved.length, 1);
  assert.equal(cambios, 1);
  const [f] = ed.features();
  assert.equal(f.properties.manual, true);
  assert.equal(f.properties.provider, 'Nubento');
  assert.equal(f.properties.level, 'amarillo');
  assert.equal(f.properties.zones.length, 3);
  assert.ok(f.properties.zones.every((z) => z.provincia === 'San Luis'));

  const deptos = await (await ed.handle(req('/api/priv/deptos', { headers: auth }))).json();
  assert.equal(deptos.features.length, listaDeptos().length);
});

test('editor: frena los intentos fallidos por IP', async () => {
  const ed = createEditor({ clave: 'una-clave-larga', store: memStore(), onChange() {} });
  for (let i = 0; i < 5; i++) assert.equal((await ed.handle(post('mal', '9.9.9.9'))).status, 401);
  assert.equal((await ed.handle(post('una-clave-larga', '9.9.9.9'))).status, 429, 'bloqueada aunque ahora acierte');
  assert.equal((await ed.handle(post('una-clave-larga', '8.8.8.8'))).status, 200, 'otra IP sigue pudiendo');
});

test('editor: validación', () => {
  assert.equal(validar([alerta({ hasta: new Date(Date.now() - 7200_000).toISOString() })]).ok, false, 'hasta antes de desde');
  assert.equal(validar([alerta({ nivel: 'violeta' as never })]).ok, false);
  assert.equal(validar([alerta({ fenomeno: '' })]).ok, false);
  assert.equal(validar([alerta({ hasta: new Date(Date.now() + 20 * 86_400_000).toISOString() })]).ok, false, 'más de 10 días');
  const v = validar([alerta(), alerta()]);
  assert.ok(v.ok && v.alertas[0].id !== v.alertas[1].id);
  assert.equal(aFeatures([{ ...(v.ok ? v.alertas[0] : ({} as AlertaManual)), hasta: new Date(Date.now() - 1).toISOString() }]).length, 0, 'las vencidas no se publican');
});

test('editor: GitHub crea la rama la primera vez y guarda', async () => {
  const calls: string[] = [];
  let branchExists = false;
  const fake: typeof fetch = async (input, init) => {
    const url = String(input);
    const m = init?.method ?? 'GET';
    calls.push(`${m} ${url.replace('https://api.github.com/repos/o/r', '')}`);
    const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (m === 'GET' && url.includes('/contents/')) return j({ message: 'Not Found' }, 404);
    if (m === 'PUT') return branchExists ? j({ content: { sha: 'abc' } }, 201) : j({ message: 'Branch datos-priv not found' }, 404);
    if (m === 'GET' && url.endsWith('/repos/o/r')) return j({ default_branch: 'main' });
    if (url.includes('/git/ref/heads/main')) return j({ object: { sha: 'base' } });
    if (m === 'POST' && url.endsWith('/git/refs')) {
      branchExists = true;
      return j({}, 201);
    }
    return j({}, 500);
  };
  const s = githubStore({ token: 't', repo: 'o/r', branch: 'datos-priv', fetchImpl: fake });
  assert.deepEqual(await s.load(), []);
  await s.save([], 'x');
  assert.ok(calls.includes('POST /git/refs'), calls.join('\n'));
  assert.equal(calls.filter((c) => c.startsWith('PUT')).length, 2);
});

test('editor: la clave tolera espacios al pegarla y dice por qué está apagado', async () => {
  const ed = createEditor({ clave: '  una-clave-larga\n', store: memStore(), onChange() {} });
  assert.equal((await ed.handle(post('una-clave-larga'))).status, 200);
  const corta = createEditor({ clave: 'abc', store: memStore(), onChange() {} });
  assert.match((await (await corta.handle(req('/api/priv/estado'))).json()).motivo, /3 caracteres/);
});
