import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnciclopedia, elegir, palabrasClave, recortar } from '../enciclopedia.ts';

const pag = (title: string, extract: string, cat: string, index = 1) => ({ title, extract, index, fullurl: `https://es.wikipedia.org/wiki/${title}`, categories: [{ title: `Categoría:${cat}` }] });

test('enciclopedia: solo meteorología y con la palabra en el título', () => {
  const itcz = pag('Zona de convergencia intertropical', 'Es un cinturón de baja presión.', 'Meteorología tropical', 2);
  assert.equal(elegir([pag('Zona (película)', 'Es una película.', 'Películas'), itcz], ['zona', 'convergencia'])!.titulo, itcz.title);
  assert.equal(elegir([pag('Pez', 'Un pez.', 'Peces')], ['pez']), null);
  assert.equal(elegir([itcz], ['granizo']), null, 'solo la nombra de paso');
  assert.equal(elegir([{ ...itcz, fullurl: 'https://otro.example/x' }], ['zona']), null);
});

test('enciclopedia: manda solo palabras clave, guarda la respuesta y aguanta errores', async () => {
  assert.deepEqual(palabrasClave('¿Qué es la zona de convergencia intertropical?'), ['zona', 'convergencia', 'intertropical']);
  const urls: string[] = [];
  const e = createEnciclopedia((async (u: string) => {
    urls.push(u);
    return Response.json({ query: { pages: [pag('Derecho', 'Tormenta de viento.', 'Tormentas')] } });
  }) as never);
  assert.equal((await e('¿qué es un derecho?'))!.titulo, 'Derecho');
  await e('¿Que es un DERECHO?');
  assert.equal(urls.length, 1);
  assert.equal(new URL(urls[0]).searchParams.get('gsrsearch'), 'derecho');
  assert.equal(await createEnciclopedia((async () => { throw new Error('sin red'); }) as never)('¿qué es un derecho?'), null);
});

test('enciclopedia: apagada no pide nada, y si la frenan espera', async () => {
  assert.equal(await createEnciclopedia(null)('¿qué es un derecho?'), null);
  let t = 0, n = 0;
  const e = createEnciclopedia((async () => (n++, new Response('', { status: 429, headers: { 'retry-after': '1200' } }))) as never, () => t);
  await e('¿qué es un derecho?');
  t = 19 * 60_000;
  await e('¿qué es la virga?');
  assert.equal(n, 1);
  t = 21 * 60_000;
  await e('¿qué es la virga?');
  assert.equal(n, 2);
});

test('enciclopedia: corta en una oración entera', () => {
  const s = `${'Una oración bastante larga para llenar el espacio. '.repeat(20)}`;
  const r = recortar(s, 300);
  assert.ok(r.length <= 300 && r.endsWith('.'));
  assert.equal(recortar('Hola[1] mundo.'), 'Hola mundo.');
});

test('enciclopedia: astronomía sí; mitología, horóscopo y otras cosas no', () => {
  const claves = palabrasClave('¿Qué es Júpiter?'), dios = pag('Júpiter (mitología)', 'Es el dios principal.', 'Dioses de la mitología romana', 1), planeta = pag('Júpiter (planeta)', 'Es el planeta más grande.', 'Planetas del sistema solar', 2);
  assert.equal(elegir([dios, planeta], claves)!.titulo, 'Júpiter (planeta)');
  assert.equal(elegir([pag('Aries (astrología)', 'Es un signo.', 'Signos del Zodiaco')], ['aries']), null);
  assert.equal(elegir([pag('Bitcoin', 'Es una moneda.', 'Criptomonedas')], ['bitcoin']), null);
  assert.deepEqual(palabrasClave('¿Cuántas lunas tiene Saturno?'), ['lunas', 'saturno']);
});
