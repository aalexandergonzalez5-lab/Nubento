import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revisar } from '../comunidad/filtro.ts';
import { createComunidad } from '../comunidad/index.ts';

const CASOS: Record<string, string[]> = {
  telefono: ['llamame al 351 555-1234', '+54 9 11 2345 6789', '1123456789', 'mi celu: 3515551234', '3 5 1 5 5 5 1 2 3 4', 'tres cinco uno cinco cinco cinco uno dos tres', 'mi dni es 30.123.456', '4509 9535 6623 3704', '11-2345-6789'],
  direccion: ['vivo en San Martín 1234', 'calle Belgrano 450', 'Av. Colón 4500', 'avenida corrientes al 1200', 'calle 7 entre 50 y 51', 'estoy en -31.4123, -64.1876', 'manzana 5 casa 12', 'Colón y piso 3 depto B', 'mi dirección es Mitre 88'],
  correo: ['juan@gmail.com', 'juan arroba gmail punto com', 'juan.perez @ hotmail.com', 'escribime a juan gmail.com'],
  red: ['seguime en instagram', 'mi ig es juanp', 'ig: juanp', '@juanp99', 'pasame tu wsp', 'hablame por whatsapp', 'insta juan_99', 'agregame al face'],
  link: ['https://algo.com/x', 'entrá a www.algo.net', 'mirá pepito.com', 'wa.me/549', 'nubento.online.estafa.com'],
  inadecuado: ['sos un pelotudo', 'p.u.t.o', 'put0', 'PUTOOOO', 'hijo de puta', 'la concha de tu madre', 'te voy a matar', 'mandá nudes', 'negro de mierda', 'sos un retrasado', 'matate', 'filho da puta', 'pasame una foto desnuda'],
};
for (const [f, l] of Object.entries(CASOS)) test(`filtro: ${f}`, () => { for (const x of l) assert.equal(revisar(x), f, x); });

test('filtro: lo que se habla del tiempo pasa', () => {
  for (const x of [
    'Ráfagas de 120 km/h en Río Cuarto', 'Cayeron 35,5 mm en 20 minutos', 'la presión bajó de 1013 a 1005 hPa', 'Granizo de 4 cm a las 19:30', 'el 22/12/2026 a las 18.45 pasó lo mismo', '2026-12-22 19:30 empezó', 'máximas de 30 32 35 38 grados', 'temperaturas: 20 25 30 28 15',
    'CAPE 3500 J/kg y topes de -75°', 'topes de 15000 m', 'Ruta 9 km 745 cortada', 'en la ruta 20 hay granizo', 'en la avenida cayeron 30 árboles', 'av Colón inundada', 'la calle tiene 20 cm de agua', 'vivo en Villa Carlos Paz', 'vivo en Córdoba hace 20 años', 'estoy en la calle San Martín',
    'vientos de 60 70 80 km/h', 'sondeo de las 12Z y 850 hPa', '1010 1005 1000 hpa', 'Qué viento de mierda boludo', 'la puta madre cómo llueve', 'el pronóstico viene retrasado', 'cayeron bolitas de granizo', 'Las Conchas inundado', 'hola.me parece que viene', 'lo vi en twitter', 'salió en facebook', 'mirá nubento.online', 'https://www.smn.gob.ar/alertas',
    'volaron los fardos de paja', 'el orto del sol es a las 6', 'culo de botella', 'te voy a buscar si llueve', 'necesito dos packs de agua', 'llovió 3 veces: 12, 45 y 100 mm', 'del 20 al 25 de enero de 2027', 'código 1234', 'sensación térmica 41, humedad 80, viento 15', 'vuelo AR1532 demorado',
    '¿Alguien en Vergara, Uruguay?', 'pijama y a dormir', 'jajajajaja', 'desde 1999 no pasaba algo así, en 2003 tampoco', 'hubo 25000 rayos en 10 minutos', 'el computador midió 1500 rayos', 'caen piedras enormes!!!', 'oeste a este', 'uno dos tres probando', 'entre las 18 y las 21', 'emergencias 911, bomberos 100, defensa civil 103', 'viene del sur-sudoeste', 'Nubento 10/10', 'a 2 cuadras de casa cayó un árbol',
  ]) assert.equal(revisar(x), null, x);
});

test('filtro: en el chat frena sin guardar, y al insistir hay que esperar', async () => {
  let t = 1_800_000_000_000, cod = '';
  const c = createComunidad({ dir: ':memory:', segura: false, social: true, now: () => t, correo: async (_a, k) => void (cod = k) })!;
  let cookie = '';
  const p = (q: string, body?: unknown) => c.handle(new Request(`http://x/api/comunidad/${q}`, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
  const ok = { mail: 'a@ejemplo.com', acepto: true, terminos: 1 };
  await p('codigo', ok);
  cookie = (await p('entrar', { ...ok, codigo: cod })).headers.get('set-cookie')!.split(';')[0];
  assert.equal((await p('perfil', { nombre: 'Ana 3515551234', region: 'ar-noa' })).status, 400);
  assert.equal((await p('perfil', { nombre: 'Pelotudo', region: 'ar-noa' })).status, 400);
  assert.equal((await p('perfil', { nombre: 'Ana', region: 'ar-noa' })).status, 200);
  for (let i = 0; i < 6; i++) assert.equal((await p('mensaje', { txt: 'mi ig es ana' })).status, 422);
  assert.equal((await p('mensaje', { txt: 'hola' })).status, 429);
  t += 11 * 60_000;
  assert.equal((await p('mensaje', { txt: 'hola' })).status, 200);
  assert.equal(((await (await p('mensajes?sala=r:ar-noa')).json()) as { mensajes: unknown[] }).mensajes.length, 1);

  // Al décimo (ya lleva 6) queda limitada, y ni borrando la cuenta se le va. PRIV la puede habilitar.
  const vivo = (await p('vivo')).body!.getReader(), leer = async () => new TextDecoder().decode((await vivo.read()).value);
  await leer();
  const cable = JSON.parse(/data: (.*)/.exec(await leer())![1]).cable;
  assert.equal((await p('ubicacion', { lat: -27, lon: -65, cable })).status, 200);
  for (let i = 0; i < 3; i++) assert.equal((await p('mensaje', { txt: 'mi ig es ana' })).status, 422);
  assert.equal((await p('mensaje', { txt: 'mi ig es ana' })).status, 403);
  t += 60 * 60_000;
  assert.equal((await p('mensaje', { txt: 'hola' })).status, 403);
  assert.equal((await p('ubicacion', { lat: -27, lon: -65, cable })).status, 403);
  assert.equal((await p('mensajes?sala=r:ar-noa')).status, 200, 'leer sí');
  const yo = async () => ((await (await p('estado')).json()) as { yo: { id: string; limitado: boolean } }).yo;
  assert.equal((await yo()).limitado, true);
  await p('borrar-cuenta', {});
  await p('codigo', ok);
  cookie = (await p('entrar', { ...ok, codigo: cod })).headers.get('set-cookie')!.split(';')[0];
  assert.equal((await p('perfil', { nombre: 'Ana', region: 'ar-noa' })).status, 200);
  assert.equal((await yo()).limitado, true, 'cuenta nueva con el mismo correo');
  const r = (await (await c.priv(new Request('http://x/', { method: 'POST', body: JSON.stringify({ accion: 'habilitar', uid: (await yo()).id }) }))).json()) as { limitadas: unknown[] };
  assert.equal(r.limitadas.length, 0);
  assert.equal((await p('mensaje', { txt: 'hola' })).status, 200);
  // A las 24 horas no queda nada.
  t += 86_400_001;
  assert.equal(((await (await p('mensajes?sala=r:ar-noa')).json()) as { mensajes: unknown[] }).mensajes.length, 0);
  c.cerrar();
});
