import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComunidad, nombreOk } from '../comunidad/index.ts';
import { armarCorreo, correoDelEntorno } from '../comunidad/correo.ts';
import { regionDe, TERMINOS_CUENTA } from '../../shared/comunidad.ts';
import { placeAt } from '../geo/zonas.ts';

type C = NonNullable<ReturnType<typeof createComunidad>>;
function armar(dir = ':memory:', social = true) {
  let t = 1_800_000_000_000;
  const correos: Record<string, string> = {};
  const c = createComunidad({ dir, segura: true, social, now: () => t, correo: async (a, k) => void (correos[a] = k) })!;
  return { c, correos, pasa: (ms: number) => (t += ms) };
}
const pedir = (c: C, que: string, cookie = '', body?: unknown, h: Record<string, string> = {}) =>
  c.handle(new Request(`http://x/api/comunidad/${que}`, { method: body === undefined ? 'GET' : 'POST', headers: { cookie, 'content-type': 'application/json', ...h }, body: body === undefined ? undefined : JSON.stringify(body) }));
const j = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;
async function cuenta(m: ReturnType<typeof armar>, nombre: string, region = 'ar-centro') {
  const mail = `${nombre.toLowerCase()}@ejemplo.com`, ok = { mail, acepto: true, terminos: 1 };
  assert.equal((await pedir(m.c, 'codigo', '', ok)).status, 200);
  const r = await pedir(m.c, 'entrar', '', { ...ok, codigo: m.correos[mail] });
  assert.equal(r.status, 200);
  const sc = r.headers.get('set-cookie')!;
  assert.match(sc, /HttpOnly; SameSite=Lax; Secure/);
  const cookie = sc.split(';')[0], yo = (await j(pedir(m.c, 'perfil', cookie, { nombre, region }))).yo;
  assert.equal(yo.nombre, nombre);
  return { cookie, id: yo.id as string, mail };
}
/** Abre la conexión en vivo y junta lo que llega. */
async function vivo(c: C, cookie: string) {
  const r = await pedir(c, 'vivo', cookie), l = r.body!.getReader(), ev: [string, any][] = [];
  void (async () => {
    const d = new TextDecoder();
    for (;;) {
      const x = await l.read().catch(() => ({ done: true, value: undefined }));
      if (x.done) break;
      const m = /^event: (\w+)\ndata: (.*)\n\n$/s.exec(d.decode(x.value));
      if (m) ev.push([m[1], JSON.parse(m[2])]);
    }
    ev.push(['fin', 0]);
  })();
  await new Promise((k) => setTimeout(k, 5));
  return { ev, cable: ev.find((e) => e[0] === 'hola')![1].cable as string, cerrar: () => l.cancel(), ult: (t: string) => ev.filter((e) => e[0] === t).at(-1)?.[1] };
}
const rato = (ms = 5) => new Promise((k) => setTimeout(k, ms));

test('comunidad: sin aceptar +18 y los términos no hay cuenta; el código es de un solo uso y con pocos intentos', async () => {
  const m = armar(), mail = 'ana@ejemplo.com';
  assert.equal((await pedir(m.c, 'codigo', '', { mail, acepto: false, terminos: 1 })).status, 403);
  assert.equal((await pedir(m.c, 'codigo', '', { mail: 'nada', acepto: true, terminos: 1 })).status, 400);
  const ok = { mail, acepto: true, terminos: 1 };
  assert.equal((await pedir(m.c, 'codigo', '', ok)).status, 200);
  assert.equal((await pedir(m.c, 'codigo', '', ok)).status, 429, 'uno por minuto');
  const malo = m.correos[mail] === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await pedir(m.c, 'entrar', '', { ...ok, codigo: malo })).status, 400);
  assert.equal((await pedir(m.c, 'entrar', '', { ...ok, codigo: m.correos[mail] })).status, 400, 'se quemó con los 5 intentos');
  m.pasa(61_000);
  await pedir(m.c, 'codigo', '', ok);
  m.pasa(11 * 60_000);
  assert.equal((await pedir(m.c, 'entrar', '', { ...ok, codigo: m.correos[mail] })).status, 400, 'vencido');
  await pedir(m.c, 'codigo', '', ok);
  assert.equal((await pedir(m.c, 'entrar', '', { ...ok, codigo: m.correos[mail] })).status, 200);
  assert.equal((await pedir(m.c, 'entrar', '', { ...ok, codigo: m.correos[mail] })).status, 400, 'ya usado');
  m.c.cerrar();
});

test('comunidad: sin sesión no se ve nada, y otra web no puede actuar por la persona', async () => {
  const m = armar(), a = await cuenta(m, 'Ana');
  for (const q of ['vivo', 'charlas', 'mensajes?sala=r:ar-centro', `foto/${a.id}`]) assert.equal((await pedir(m.c, q)).status, 401);
  assert.equal((await pedir(m.c, 'salir', a.cookie, {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await pedir(m.c, 'salir', a.cookie, {}, { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await j(pedir(m.c, 'estado', a.cookie))).yo.nombre, 'Ana');
  await pedir(m.c, 'salir', a.cookie, {});
  assert.equal((await j(pedir(m.c, 'estado', a.cookie))).yo, null);
  m.c.cerrar();
});

test('comunidad: en el mapa solo si lo prende y está conectada; al irse, sale', async () => {
  const m = armar(), a = await cuenta(m, 'Ana'), b = await cuenta(m, 'Beto');
  const va = await vivo(m.c, a.cookie), vb = await vivo(m.c, b.cookie);
  assert.deepEqual(vb.ult('gente'), []);
  assert.equal((await pedir(m.c, 'ubicacion', a.cookie, { lat: -31.4, lon: -64.2, cable: 'otro' })).status, 409, 'sin conexión en vivo no');
  assert.equal((await pedir(m.c, 'ubicacion', a.cookie, { lat: 'x', lon: 0, cable: va.cable })).status, 400);
  await pedir(m.c, 'ubicacion', a.cookie, { lat: -31.41234567, lon: -64.18, cable: va.cable });
  await rato(3100);
  assert.deepEqual(vb.ult('gente').map((p: any) => [p.nombre, p.lat]), [['Ana', -31.41235]]);
  await pedir(m.c, 'ubicacion', a.cookie, { apagar: true });
  await rato();
  assert.deepEqual(vb.ult('gente'), []);
  await pedir(m.c, 'ubicacion', a.cookie, { lat: -31, lon: -64, cable: va.cable });
  m.pasa(80_000);
  assert.deepEqual((await vivo(m.c, b.cookie)).ult('gente'), [], 'sin noticias, sale');
  await pedir(m.c, 'ubicacion', a.cookie, { lat: -31, lon: -64, cable: va.cable });
  va.cerrar();
  await rato(10_100);
  assert.deepEqual((await vivo(m.c, b.cookie)).ult('gente'), [], 'cerró la web, sale');
  m.c.cerrar();
});

test('comunidad: el grupo es de la región, y los privados son de a dos y con permiso', async () => {
  const m = armar(), a = await cuenta(m, 'Ana'), b = await cuenta(m, 'Beto'), c = await cuenta(m, 'Caro', 'cl-centro');
  const vb = await vivo(m.c, b.cookie), vc = await vivo(m.c, c.cookie);
  assert.equal((await pedir(m.c, 'mensaje', a.cookie, { txt: 'Hola \u202egrupo' })).status, 200);
  await rato();
  assert.equal(vb.ult('msg').txt, 'Hola grupo');
  assert.equal(vc.ult('msg'), undefined, 'otra región');
  assert.equal((await pedir(m.c, 'mensajes?sala=r:ar-centro', c.cookie)).status, 403);
  assert.equal((await pedir(m.c, 'mensaje', a.cookie, { con: c.id, txt: 'Hola Caro' })).status, 200);
  assert.equal((await pedir(m.c, 'mensaje', a.cookie, { con: c.id, txt: '¿Estás?' })).status, 403, 'hasta que acepte');
  const ch = (await j(pedir(m.c, 'charlas', c.cookie))).charlas;
  assert.deepEqual(ch.map((x: any) => [x.estado, x.sinLeer]), [['ok', 0], ['pedido', 1]]);
  const sala = ch[1].sala;
  assert.equal((await pedir(m.c, `mensajes?sala=${sala}`, b.cookie)).status, 403, 'un tercero no lee');
  assert.equal((await pedir(m.c, 'charla', a.cookie, { sala, aceptar: true })).status, 404, 'no se acepta solo');
  await pedir(m.c, 'charla', c.cookie, { sala, aceptar: true });
  assert.equal((await pedir(m.c, 'mensaje', a.cookie, { con: c.id, txt: '¿Estás?' })).status, 200);
  assert.equal((await j(pedir(m.c, `mensajes?sala=${sala}`, c.cookie))).mensajes.length, 2);
  assert.equal((await pedir(m.c, 'mensaje', a.cookie, { txt: 'x'.repeat(501) })).status, 400);
  m.c.cerrar();
});

test('comunidad: bloquear corta todo en los dos sentidos', async () => {
  const m = armar(), a = await cuenta(m, 'Ana'), b = await cuenta(m, 'Beto');
  await pedir(m.c, 'mensaje', a.cookie, { txt: 'hola' });
  const va = await vivo(m.c, a.cookie), vb = await vivo(m.c, b.cookie);
  await pedir(m.c, 'ubicacion', b.cookie, { lat: -31, lon: -64, cable: vb.cable });
  await pedir(m.c, 'bloquear', b.cookie, { id: a.id });
  await rato();
  assert.deepEqual(va.ult('gente'), []);
  assert.equal((await pedir(m.c, 'mensaje', a.cookie, { con: b.id, txt: 'hola' })).status, 403);
  assert.equal((await j(pedir(m.c, 'mensajes?sala=r:ar-centro', b.cookie))).mensajes.length, 0);
  assert.equal((await j(pedir(m.c, 'bloquear', b.cookie, { id: a.id, si: false }))).yo.bloqueados.length, 0);
  m.c.cerrar();
});

test('comunidad: denuncia con copia del mensaje, suspensión que no se esquiva borrando la cuenta', async () => {
  const m = armar(), a = await cuenta(m, 'Ana'), b = await cuenta(m, 'Beto');
  const { m: x } = await j(pedir(m.c, 'mensaje', b.cookie, { txt: 'algo feo' }));
  await pedir(m.c, 'denunciar', a.cookie, { id: b.id, mid: x.id, motivo: 'Acoso o amenazas' });
  await pedir(m.c, 'borrar-cuenta', b.cookie, {});
  const priv = (body?: unknown) => j(m.c.priv(new Request('http://x/', body ? { method: 'POST', body: JSON.stringify(body) } : {})));
  const d = (await priv()).denuncias[0];
  assert.deepEqual([d.txt, d.contra.nombre, d.contra.existe, d.de], ['algo feo', 'Beto', false, 'Ana']);
  assert.equal((await priv({ accion: 'suspender', id: d.id })).denuncias[0].contra.suspendido, true);
  m.pasa(3600_000);
  assert.equal((await pedir(m.c, 'codigo', '', { mail: b.mail, acepto: true, terminos: 1 })).status, 403);
  await priv({ accion: 'perdonar', id: d.id });
  assert.equal((await pedir(m.c, 'codigo', '', { mail: b.mail, acepto: true, terminos: 1 })).status, 200);
  assert.equal((await priv({ accion: 'cerrar', id: d.id })).denuncias.length, 0);
  m.c.cerrar();
});

test('comunidad: suspender corta la sesión abierta y saca sus mensajes del grupo', async () => {
  const m = armar(), a = await cuenta(m, 'Ana'), b = await cuenta(m, 'Beto'), vb = await vivo(m.c, b.cookie);
  await pedir(m.c, 'mensaje', b.cookie, { txt: 'algo feo' });
  await pedir(m.c, 'denunciar', a.cookie, { id: b.id, motivo: 'Otra cosa' });
  const id = ((await j(m.c.priv(new Request('http://x/')))) as any).denuncias[0].id;
  await m.c.priv(new Request('http://x/', { method: 'POST', body: JSON.stringify({ accion: 'suspender', id }) }));
  await rato();
  assert.equal(vb.ev.at(-1)![0], 'fin');
  assert.equal((await pedir(m.c, 'charlas', b.cookie)).status, 401);
  assert.equal((await j(pedir(m.c, 'mensajes?sala=r:ar-centro', a.cookie))).mensajes.length, 0);
  m.c.cerrar();
});

test('comunidad: el disco no tiene correos ni ubicaciones, los mensajes vencen y la carpeta es privada', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nb-com-')), m = armar(dir), a = await cuenta(m, 'Ana'), v = await vivo(m.c, a.cookie);
  await pedir(m.c, 'ubicacion', a.cookie, { lat: -31.41234, lon: -64.18765, cable: v.cable });
  await pedir(m.c, 'mensaje', a.cookie, { txt: 'mensaje-de-prueba' });
  const todo = () => readdirSync(dir).map((f) => readFileSync(join(dir, f), 'latin1')).join('');
  assert.ok(todo().includes('mensaje-de-prueba'));
  assert.ok(!/ana@ejemplo|31\.4123|64\.1876/.test(todo()));
  assert.equal(statSync(dir).mode & 0o77, 0);
  m.c.cerrar();
  // Al volver a arrancar, la cuenta sigue y lo viejo del grupo se borra.
  const n = createComunidad({ dir, segura: true, social: true, now: () => 1_800_000_000_000 + 86_400_001, correo: async () => {} })!;
  assert.equal((await j(pedir(n, 'estado', a.cookie))).yo.nombre, 'Ana');
  assert.equal((await j(pedir(n, 'mensajes?sala=r:ar-centro', a.cookie))).mensajes.length, 0);
  await pedir(n, 'borrar-cuenta', a.cookie, {});
  assert.equal((await j(pedir(n, 'estado', a.cookie))).yo, null);
  n.cerrar();
  rmSync(dir, { recursive: true });
});

test('comunidad: nombres y fotos', async () => {
  assert.equal(nombreOk('  Juan   Pérez '), 'Juan Pérez');
  for (const x of ['ab', '<b>hola', '12345', 'a'.repeat(25), 'ho\u202ela', null]) assert.equal(nombreOk(x), null);
  const m = armar(), a = await cuenta(m, 'Ana'), b = await cuenta(m, 'Beto');
  assert.equal((await pedir(m.c, 'perfil', b.cookie, { nombre: 'ÁNA', region: 'ar-noa' })).status, 409, 'no se puede hacer pasar por otra');
  assert.equal((await pedir(m.c, 'perfil', b.cookie, { nombre: 'Nubento Oficial', region: 'ar-noa' })).status, 400);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]).toString('base64');
  assert.ok((await j(pedir(m.c, 'foto', a.cookie, { foto: jpg }))).yo.foto > 0);
  const f = await pedir(m.c, `foto/${a.id}`, b.cookie);
  assert.equal(f.headers.get('content-type'), 'image/jpeg');
  assert.equal((await pedir(m.c, 'foto', a.cookie, { foto: Buffer.from('<svg onload=alert(1)>').toString('base64') })).status, 400);
  m.c.cerrar();
});

test('comunidad: la región que se propone', () => {
  const r = (lon: number, lat: number) => regionDe(lon, lat, placeAt(lon, lat)?.provincia ?? null);
  for (const [lon, lat, x] of [[-65.2, -26.8, 'ar-noa'], [-64.18, -31.42, 'ar-centro'], [-58.4, -34.6, 'ar-bsas'], [-68.8, -32.9, 'ar-cuyo'], [-58.98, -27.45, 'ar-nea'], [-71.3, -41.1, 'ar-pat'], [-70.4, -23.6, 'cl-norte'], [-70.67, -33.45, 'cl-centro'], [-72.94, -41.47, 'cl-sur'], [-56.16, -34.9, 'uy-sur'], [-57.96, -31.38, 'uy-norte'], [-54.95, -34.95, 'uy-sur'], [-57.63, -25.28, 'py-ori'], [-60, -22.4, 'py-chaco'], [-51.2, -30.03, 'br-rs'], [-48.55, -27.6, 'br-sc'], [-49.27, -25.43, 'br-pr'], [-52.34, -31.77, 'br-rs'], [-3.7, 40.4, null]] as const) assert.equal(r(lon, lat), x, `${lat},${lon}`);
});

test('comunidad: correo por Brevo, sin filtrar la dirección si falla; apagada sin clave', async () => {
  assert.equal(correoDelEntorno({}), null);
  assert.equal(correoDelEntorno({ NUBENTO_CORREO: 'consola', NODE_ENV: 'production' }), null);
  const e = correoDelEntorno({ NUBENTO_CORREO_CLAVE: 'k', NUBENTO_CORREO_DE: 'a@b.com' }, (async () => new Response('x', { status: 401 })) as never)!;
  await assert.rejects(e('ana@ejemplo.com', '123456'), (x: Error) => !/ana@/.test(x.message) && /401/.test(x.message));
  assert.match(armarCorreo('a@b.com', 'c@d.com', '123456').textContent, /123456/);
});

test('solo cuentas: se entra sin «+18», y chat, mapa y privados no existen; al prender la comunidad hay que aceptarla', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nb-cuenta-'));
  try {
    const m = armar(dir, false), mail = 'ana@ejemplo.com', ok = { mail, acepto: true, terminos: TERMINOS_CUENTA };
    assert.equal((await pedir(m.c, 'codigo', '', { ...ok, acepto: false })).status, 403);
    await pedir(m.c, 'codigo', '', ok);
    const r = await pedir(m.c, 'entrar', '', { ...ok, codigo: m.correos[mail] }), cookie = r.headers.get('set-cookie')!.split(';')[0];
    assert.equal(r.status, 200);
    assert.equal((await j(pedir(m.c, 'perfil', cookie, { nombre: 'Ana' }))).yo.nombre, 'Ana', 'sin región');
    const e = await j(pedir(m.c, 'estado', cookie));
    assert.deepEqual([e.prendida, e.social, e.yo.nombre], [true, false, 'Ana']);
    assert.equal(e.yo.nuevos, undefined, 'recién aceptó los de ahora');
    for (const q of ['vivo', 'charlas', 'mensajes?sala=r:ar-centro']) assert.equal((await pedir(m.c, q, cookie)).status, 503, q);
    for (const [q, b] of [['mensaje', { txt: 'hola' }], ['ubicacion', { lat: -31, lon: -64, cable: 'x' }], ['denunciar', { id: 'x' }]] as const) assert.equal((await pedir(m.c, q, cookie, b)).status, 503, q);
    m.c.cerrar();
    const s = armar(dir);
    assert.equal((await j(pedir(s.c, 'estado', cookie))).yo, null, 'tiene que volver a entrar');
    assert.equal((await pedir(s.c, 'codigo', '', ok)).status, 403, 'los términos de la cuenta no alcanzan');
    assert.equal((await pedir(s.c, 'codigo', '', { ...ok, terminos: 1 })).status, 200);
    s.c.cerrar();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
