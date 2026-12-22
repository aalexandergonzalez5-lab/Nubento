import test from 'node:test';
import assert from 'node:assert/strict';
import { createFuentes, elegirNasa, eventos, juntar, lecturas, terminoAemet } from '../fuentes.ts';

const topic = (id: number, title: string, subtype = 'topic') => ({ id, title, subtype, url: `https://ciencia.nasa.gov/x/${id}/` });
const P = `<p>${'Un agujero negro es una enorme concentración de materia compactada en muy poco espacio, y ni la luz escapa.'}</p>`;

test('fuentes: AEMET solo si cubre todo lo que se pregunta', () => {
  assert.match(terminoAemet('¿Qué es la niebla?')!, /^\d+_niebla$/);
  assert.match(terminoAemet('¿Cómo se forman los huracanes?')!, /_huracan$/);
  assert.equal(terminoAemet('¿Qué es el viento Zonda?'), null, 'no es «viento» a secas');
  assert.equal(terminoAemet('¿Qué es el bitcoin?'), null);
});

test('fuentes: links de varios organismos, sin repetir y siempre de la lista', () => {
  const l = lecturas('¿Cómo se forma un huracán?');
  assert.deepEqual(l.map((x) => x.texto), ['AEMET, MeteoGlosario', 'NOAA (en inglés)', 'NASA Space Place']);
  assert.ok(l.every((x) => /^https:\/\/[a-z.]*(aemet\.es|noaa\.gov|nasa\.gov|wmo\.int|weather\.gov|smn\.gob\.ar)\//.test(x.url)));
  assert.deepEqual(lecturas('¿Quién ganó el partido?'), []);
  assert.equal(juntar(l, l).length, 3);
});

test('fuentes: de NASA, la página del tema y no una noticia, un póster o un evento viejo', () => {
  const l = [topic(1, 'Un mega agujero negro errante', 'post'), topic(2, 'Agujeros negros'), topic(3, 'Póster: agujero negro'), topic(4, 'Eclipse solar total del 12 de agosto de 2026')];
  assert.equal(elegirNasa(l, ['agujero', 'negro'])!.id, 2);
  assert.equal(elegirNasa(l, ['eclips', 'solar']), null);
  assert.equal(elegirNasa([{ ...l[1], url: 'https://otro.example/' }], ['agujero']), null);
});

test('fuentes: manda solo las palabras del tema, guarda la respuesta y no insiste si la frenan', async () => {
  const urls: string[] = [];
  const f = createFuentes((async (u: string, o: RequestInit) => {
    urls.push(u);
    assert.match((o.headers as Record<string, string>)['user-agent'], /^[\x20-\x7e]+$/, 'sin acentos en el encabezado');
    return Response.json(u.includes('/search?') ? [topic(2, 'Agujeros negros')] : { content: { rendered: P } });
  }) as never);
  const h = (await f.explicar('Hola, soy Juan de Rosario, ¿qué es un agujero negro?')) ?? (await f.explicar('¿Qué es un agujero negro?'));
  assert.equal(h!.org, 'NASA Ciencia');
  const n = urls.length;
  await f.explicar('¿que es un AGUJERO NEGRO?');
  assert.equal(urls.length, n);
  let t = 0, k = 0;
  const g = createFuentes((async () => (k++, new Response('<html><head><title>Request Rejected</title>'))) as never, () => t);
  assert.equal(await g.explicar('¿Qué es la niebla?'), null);
  t = 3600_000;
  assert.equal(await g.explicar('¿Qué es la lluvia?'), null);
  assert.equal(k, 1);
  assert.equal(await createFuentes(null).explicar('¿Qué es la niebla?'), null);
});

test('fuentes: del cielo del mes, solo lo que falta y se ve desde el sur', () => {
  const html = '<h2 class="x">Eventos destacados:</h2>\n<ul><li><strong>13-14 de diciembre: </strong>Las gemínidas.</li><li><strong>21 de diciembre:</strong> Solsticio: hemisferio norte y hemisferio sur.</li><li>Noches de diciembre: En el hemisferio norte, Orión.</li><li><strong>23 de diciembre: </strong>Una superluna.</li></ul><ul><li>Otra cosa</li></ul>';
  assert.deepEqual(eventos(html, 22), ['23 de diciembre: Una superluna.']);
  assert.equal(eventos(html, 14).length, 3);
  assert.deepEqual(eventos('<p>nada</p>', 1), []);
});
