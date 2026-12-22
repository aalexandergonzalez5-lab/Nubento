import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../api.ts';
import { createAsistente, datosPara, iaDelEntorno, limpiar, valoresAjenos } from '../asistente.ts';
import { reconocer } from '../../src/asistente/respuestas.ts';

const CFG = { url: 'https://ia.example/v1', clave: 'secreta', modelo: 'm', tope: 3 };
const dice = (content: string, finish_reason = 'stop') => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason }] }));
const falso = (r: () => Response) => {
  const pedidos: { url: string; body: any; headers: any }[] = [];
  const f = (async (url: string, o: any) => (pedidos.push({ url, body: JSON.parse(o.body), headers: o.headers }), r())) as unknown as typeof fetch;
  return { f, pedidos };
};
const datos = async () => 'MEDIDO: temperatura 21 °C';

test('nubi libre: sin clave está apagado; con clave manda los datos y devuelve texto limpio', async () => {
  assert.equal(iaDelEntorno({}), null);
  assert.equal((await createAsistente(null).preguntar('hola nubi', 'x', '1', datos)).status, 404);
  const { f, pedidos } = falso(() => dice('**Hay 21 °C**, medidos.'));
  const a = createAsistente(CFG, { fetch: f });
  const r = await a.preguntar('  ¿cuánto   hace? ', 'x', '1', datos);
  assert.deepEqual(r, { status: 200, body: { texto: 'Hay 21 °C, medidos.', ajenos: false } });
  assert.equal(pedidos[0].url, 'https://ia.example/v1/chat/completions');
  assert.match(pedidos[0].body.messages[1].content, /21 °C[\s\S]*¿cuánto hace\?/);
  await a.preguntar('¿Cuánto hace?', 'x', '1', datos);
  assert.equal(pedidos.length, 1, 'la misma pregunta en el mismo lugar no gasta cupo de nuevo');
});

test('nubi libre: tope por día entre todos, freno por persona y pausa si el proveedor se queda sin cupo', async () => {
  let t = Date.parse('2026-12-22T12:00:00Z');
  const { f } = falso(() => dice('Dale.'));
  const a = createAsistente(CFG, { fetch: f, now: () => t });
  for (const n of [1, 2, 3]) assert.equal((await a.preguntar(`pregunta ${n}`, 'x', String(n), datos)).status, 200);
  assert.equal((await a.preguntar('pregunta 4', 'x', '4', datos)).status, 429);
  t += 86_400_000;
  assert.equal((await a.preguntar('pregunta 4', 'x', '4', datos)).status, 200, 'al otro día se renueva');
  const b = createAsistente({ ...CFG, tope: 100 }, { fetch: f, now: () => t });
  for (const n of [1, 2, 3, 4]) assert.equal((await b.preguntar(`pregunta ${n}`, 'x', '1', datos)).status, 200);
  assert.equal((await b.preguntar('pregunta 5', 'x', '1', datos)).status, 429);
  const sin = falso(() => new Response('', { status: 429 }));
  const c = createAsistente(CFG, { fetch: sin.f, now: () => t });
  assert.equal((await c.preguntar('una pregunta', 'x', '1', datos)).status, 429);
  await c.preguntar('otra pregunta', 'x', '2', datos);
  assert.equal(sin.pedidos.length, 1, 'no insiste mientras no hay cupo');
});

test('nubi libre: no deja pasar "ruta segura" ni acercarse a una tormenta, y marca valores que no son nuestros', async () => {
  for (const x of ['La ruta 9 es segura.', 'Andá hacia la tormenta por el sur.', 'Podés viajar sin riesgo.', 'Acercate a la celda.']) {
    const r = await createAsistente(CFG, { fetch: falso(() => dice(x)).f }).preguntar('¿voy?', 'x', '1', datos);
    assert.match((r.body as { texto: string }).texto, /^Con eso no te puedo ayudar/, x);
  }
  const bien = await createAsistente(CFG, { fetch: falso(() => dice('Quedate en un lugar seguro, bajo techo.')).f }).preguntar('¿qué hago?', 'x', '1', datos);
  assert.match((bien.body as { texto: string }).texto, /^Quedate/, 'el buen consejo pasa');
  assert.equal(valoresAjenos('Van a caer 40 mm a las 18:30', 'lluvia 12 mm'), true);
  assert.equal(valoresAjenos('CAPE de 2.500 J/kg y 3,5 cm a las 09:05', 'CAPE 2500, 3.5 cm, 9:05'), false);
  assert.equal(limpiar('<think>mmm</think># Hola\n\n\n*che*'), 'Hola\nche');
});

test('nubi libre: si el modelo no acepta un campo se repite sin él; cortada, termina en una oración', async () => {
  let n = 0;
  const { f, pedidos } = falso(() => (n++ ? dice('Uno. Dos. Tre', 'length') : new Response('', { status: 400 })));
  const r = await createAsistente(CFG, { fetch: f }).preguntar('contame algo', 'x', '1', datos);
  assert.equal((r.body as { texto: string }).texto, 'Uno. Dos.');
  assert.ok(!('reasoning_effort' in pedidos[1].body));
});

test('datos para la IA: dice lo que falta y no lleva coordenadas', () => {
  const s = datosPara({ now: Date.parse('2026-12-22T15:00:00Z'), p: { lon: -58.41, lat: -34.62 }, inicio: null, avisos: null, modelos: null, tormentas: null, dia: true });
  assert.match(s, /AVISOS OFICIALES: sin datos/);
  assert.match(s, /PRONÓSTICO: sin datos/);
  assert.doesNotMatch(s, /58[.,]4|34[.,]6/);
});

test('API: /api/nubi de punta a punta con datos simulados, sin mandar la ubicación', async () => {
  const { f, pedidos } = falso(() => dice('Todo tranquilo.'));
  const nada = async () => { throw new Error('sin red'); };
  const api = createApi({ fetcher: nada, polling: false, waitBudgetMs: 50, ia: { cfg: CFG, fetch: f }, enciclopedia: nada as never, glmUpstream: { list: nada, get: nada } as never, gfsUpstream: { get: nada } as never });
  const post = (b: unknown) => api.handle(new Request('https://nubento.example/api/nubi', { method: 'POST', body: JSON.stringify(b) }));
  // Lo que se entiende con reglas y el glosario no gastan IA.
  assert.equal((await (await post({ pregunta: '¿Llueve mañana?', lat: -34.62345, lon: -58.41234 }))!.json()).entendi, 'Lluvia · mañana · tu lugar');
  assert.equal((await (await post({ pregunta: '¿Qué es el CAPE?', lat: -34.62345, lon: -58.41234 }))!.json()).titulo, 'CAPE');
  assert.equal(pedidos.length, 0);
  const r = (await post({ pregunta: '¿Qué tengo que estudiar para trabajar de esto?', lat: -34.62345, lon: -58.41234 }))!;
  assert.equal(r.status, 200);
  assert.equal((await r.json()).texto, 'Todo tranquilo.');
  assert.doesNotMatch(JSON.stringify(pedidos[0].body), /58\.41|34\.62/);
  assert.equal((await post({ pregunta: 'hola' }))!.status, 400);
});

test('lo que ya sabe un botón no gasta IA; lo que cambia la pregunta, sí', () => {
  assert.equal(reconocer('¿Cuelgo la ropa hoy?'), 'ropa');
  assert.equal(reconocer('Qué ropa me pongo?'), 'ponerme');
  assert.equal(reconocer('Contame cómo está el tráfico de la ruta 9'), 'ruta');
  assert.equal(reconocer('¿Va a llover el sábado?'), null);
  assert.equal(reconocer('¿Cuelgo la ropa mañana?'), null);
});

test('API: astronomía con su fuente y el link, sin gastar IA; el glosario suma dónde leer más', async () => {
  const { f, pedidos } = falso(() => dice('No.'));
  const nada = async () => { throw new Error('sin red'); };
  const wiki = async (u: string) => {
    const q = new URL(u).searchParams.get('gsrsearch')!, t = /eclipse/.test(q) ? 'Eclipse solar' : 'Virga';
    return Response.json({ query: { pages: [{ title: t, index: 1, extract: 'Texto del artículo.', fullurl: `https://es.wikipedia.org/wiki/${t.replace(' ', '_')}`, categories: [{ title: t === 'Virga' ? 'Categoría:Nubes' : 'Categoría:Eclipses solares' }] }] } });
  };
  const api = createApi({ fetcher: nada, polling: false, waitBudgetMs: 50, ia: { cfg: CFG, fetch: f }, enciclopedia: wiki as never, glmUpstream: { list: nada, get: nada } as never, gfsUpstream: { get: nada } as never });
  const pide = async (pregunta: string) => (await api.handle(new Request('https://nubento.example/api/nubi', { method: 'POST', body: JSON.stringify({ pregunta, lat: -34.6, lon: -58.4 }) })))!.json();
  const e = await pide('¿Qué es un eclipse solar?');
  assert.equal(e.links[0].url, 'https://es.wikipedia.org/wiki/Eclipse_solar');
  assert.match(e.fuente, /Wikipedia/);
  assert.match((await pide('¿Cuándo es el próximo eclipse?')).puntos[0], /no lo tengo/);
  const v = await pide('¿Qué es la virga?');
  assert.match(v.fuente, /Glosario/);
  assert.equal(v.links[0].url, 'https://cloudatlas.wmo.int/es/supplementary-features-and-accessory-clouds-cumulonimbus.html');
  assert.equal(pedidos.length, 0);
});

test('API: NASA contesta con su link, y el cielo del mes no se inventa', async () => {
  const mes = new Date(Date.now() - 3 * 3600_000), nom = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][mes.getUTCMonth()];
  const nasa = (async (u: string) => Response.json(
    u.includes('/search?') ? [{ id: 1, title: 'Agujeros negros', subtype: 'topic', url: 'https://ciencia.nasa.gov/agujerosnegros/' }]
      : u.includes('/posts?') ? [{ title: { rendered: `Consejos de la NASA para observar el cielo en ${nom} de ${mes.getUTCFullYear()}` }, link: 'https://ciencia.nasa.gov/cielo/', content: { rendered: `<h2>Eventos</h2><ul><li>31 de ${nom}: Una superluna ilumina el cielo.</li></ul>` } }]
        : { content: { rendered: `<p>${'Son enormes concentraciones de materia compactada en un espacio muy pequeño. '.repeat(2).trim()}</p>` } })) as never;
  const app = createApi({ fetcher: async () => { throw new Error('sin red'); }, polling: false, waitBudgetMs: 50, ia: null, fuentes: nasa });
  const preguntar = async (pregunta: string) => (await (await app.handle(new Request('http://x/api/nubi', { method: 'POST', body: JSON.stringify({ pregunta, lat: -34.6, lon: -58.4 }) })))!.json()) as { titulo: string; puntos?: string[]; fuente: string; links?: { url: string }[] };
  const a = await preguntar('¿Qué es un agujero negro?');
  assert.equal(a.titulo, 'Agujeros negros');
  assert.match(a.fuente, /NASA/);
  assert.equal(a.links![0].url, 'https://ciencia.nasa.gov/agujerosnegros/');
  assert.match((await preguntar('¿Qué se ve en el cielo este mes?')).puntos![0], /superluna/);
  assert.ok(!/superluna/.test(JSON.stringify(await preguntar('¿Qué planetas se ven hoy?'))));
  assert.ok(!/superluna/.test(JSON.stringify(await preguntar('¿Cuándo es el próximo eclipse?'))));
});
