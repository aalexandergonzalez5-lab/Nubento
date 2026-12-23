import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leerDmh } from '../providers/rios/dmh.ts';
import { boletinUrl, estadoPorColor, leerBoletin, leerMapaSgb } from '../providers/rios/sgb.ts';
import { cambio24, leerCorrida, nombreRio, prolijo, ralear, resumirPronostico, sinRepetidas } from '../providers/rios/ina.ts';
import { Orilla } from '../providers/rios/orilla.ts';
import { Rios } from '../providers/rios/index.ts';
import { cambioTexto, estadoDe, type EstacionRio } from '../../shared/rios.ts';
import { check, emptyMemory } from '../push/reglas.ts';
import { DEFAULT_PUSH_PREFS } from '../../shared/avisos-push.ts';
import { altaCerca, listar, sudestada } from '../../src/rios/logic.ts';

const fx = (f: string) => readFileSync(join(import.meta.dirname, 'fixtures/rios', f), 'utf8');
const NOW = Date.parse('2026-12-21T20:00:00Z');
const H = 3600_000;
const est = (o: Partial<EstacionRio>): EstacionRio => ({
  id: 'ina-19', fuente: 'INA', pais: 'AR', nombre: 'Corrientes', rio: 'Paraná', lon: -58.83, lat: -27.46, h: 6, t: new Date(NOW - H).toISOString(), dia: false, d24: 0.04, alerta: 6.5, evac: 7, estado: 0, ...o,
});

test('DMH: tabla real, con cambio, máximo y niveles', () => {
  const xs = leerDmh(fx('dmh.html'), NOW);
  const o = xs.find((e) => e.nombre === 'Fuerte Olimpo')!;
  assert.deepEqual([o.h, o.d24, o.alerta, o.estado, o.rio], [6.76, 0.04, 6, 2, 'Paraguay']);
  assert.equal(xs.find((e) => e.nombre === 'Isla Margarita')!.estado, null);
  assert.ok(!xs.some((e) => /Brasil/.test(e.nombre)));
  assert.equal(leerDmh(fx('dmh.html'), NOW + 10 * 24 * H).length, 0, 'lecturas viejas afuera');
  assert.throws(() => leerDmh('<html></html>', NOW), /formato/);
});

test('SGB: mapa y boletín reales', () => {
  const xs = leerMapaSgb(fx('sgb-mapa.html'));
  assert.equal(xs[0].id, 'sgb-uruguai-28-321-322');
  assert.deepEqual([xs[0].nombre, xs[0].estado, xs[0].lat], ['Alegrete', 0, -29.76833]);
  assert.ok(boletinUrl(xs[0].id)!.startsWith('https://sace.sgb.gov.br/niveis/relatorio.php?'));
  assert.equal(boletinUrl('sgb-otra-1-2-3'), null);
  assert.deepEqual(['#00FF33', '#FFFF00', '#ff9933', '#ff6600', '#ff0000', '#999999'].map(estadoPorColor), [0, 1, 2, 2, 3, null]);
  const c = leerBoletin(fx('sgb-boletin.html'), xs[0].id, Date.parse('2026-12-21T21:00:00Z'));
  assert.equal(c.h, 2.436);
  assert.deepEqual(c.niveles.map((n) => n.h), [7.5, 8.5, 9.7]);
});

test('INA: corrida real, resumen y cruce del nivel de alerta', () => {
  const runs = leerCorrida(JSON.parse(fx('ina-corrida.json')));
  const pts = runs.get(1525)!;
  assert.equal(pts.length, 9);
  assert.ok(pts.every((p) => p[2] <= p[1] && p[1] <= p[3]));
  const r = resumirPronostico(pts, '2026-12-21T12:00:00Z', 8.9, 9.2, NOW)!;
  assert.equal(r.alerta, '2026-12-23T03:00:00.000Z');
  assert.equal(resumirPronostico(pts, '', 9.3, 9.2, NOW)!.alerta, null, 'ya está en alerta: no hay cruce');
  assert.equal(resumirPronostico(pts, '', 9, 9.2, NOW + 60 * 24 * H), undefined);
});

test('Cambio en 24 h, nombres, repetidas y raleo', () => {
  assert.equal(cambio24([[NOW - 25 * H, 1], [NOW - 10 * H, 5], [NOW, 1.5]]), 0.5);
  assert.equal(cambio24([[NOW - 10 * H, 5], [NOW, 1.5]]), null);
  assert.deepEqual(nombreRio('Santa Fe', 'PARANAMED'), { nombre: 'Santa Fe', rio: 'Paraná' });
  assert.deepEqual(nombreRio('Negro-Obra de Ctrl. Agua Abajo', null), { rio: 'Negro', nombre: 'Obra de Ctrl. Agua Abajo' });
  assert.deepEqual(nombreRio('Lag. La Picasa-Inter. Can. A22', ''), { rio: 'Laguna La Picasa', nombre: 'Inter. Can. A22' });
  assert.equal(prolijo('ESTANCIA LA TAPENAGA'), 'Estancia la Tapenaga');
  const a = est({ id: 'a' }), b = est({ id: 'b', lon: -58.831 });
  assert.deepEqual(sinRepetidas([a, b], new Set(['b'])).map((e) => e.id), ['a']);
  assert.equal(sinRepetidas([a, b], new Set()).length, 2);
  const xs = Array.from({ length: 1000 }, (_, i): [number, number] => [i, i === 500 ? 99 : 1]);
  const q = ralear(xs, 50);
  assert.ok(q.length <= 51 && q.some((p) => p[1] === 99) && q.at(-1)![0] === 999);
  assert.equal(estadoDe(7, 6.5, 7), 3);
  assert.equal(estadoDe(7, null, null), null);
  assert.equal(cambioTexto(-1.2), 'bajó 1,20 m');
});

test('Rios: si una fuente falla las otras siguen, y un dato viejo no dice "alerta"', async () => {
  const r = new Rios(async (u) => {
    if (u.includes('meteorologia.gov.py')) return fx('dmh.html');
    throw new Error('caído');
  });
  assert.equal(r.response(), null);
  await Promise.all([r.refreshDmh(), r.refreshSgb()]);
  const res = r.response()!;
  assert.deepEqual(res.fuentes.map((f) => f.ok), [false, true, false]);
  assert.ok(r.estaciones(Date.now() + 100 * 24 * H).every((e) => e.estado === null));
  assert.equal(await r.curva('ina-999'), null);
});

test('Lista: altas primero, suben sin la marea, sudestada y cerca', () => {
  const plata = est({ id: 'ina-52', nombre: 'San Fernando', rio: 'Luján', alerta: 3, evac: 3.5, h: 1, d24: 2, lon: -58.55, lat: -34.43, pr: { max: 3.2, t: new Date(NOW + 9 * H).toISOString(), emitido: '', alerta: new Date(NOW + 8 * H).toISOString() } });
  const xs = [est({ id: 'n' }), plata, est({ id: 'e', estado: 3, h: 7.9 }), est({ id: 'a', estado: 2, h: 6.6 })];
  assert.deepEqual(listar(xs, 'altos', null).map((e) => e.id), ['e', 'a', 'ina-52']);
  assert.ok(!listar(xs, 'suben', null).some((e) => e.id === 'ina-52'));
  assert.deepEqual(sudestada(xs, NOW).map((e) => e.id), ['ina-52']);
  assert.equal(altaCerca(xs, { lon: -58.8, lat: -27.5 }, NOW)!.id, 'e');
  assert.equal(altaCerca(xs, { lon: -64, lat: -31 }, NOW), null);
});

test('Notificación: avisa al subir de nivel, no repite, ni lejos, ni con datos viejos', () => {
  const base = { lon: -58.8, lat: -27.5, prefs: DEFAULT_PUSH_PREFS, features: [], storms: null, near: null, orillaKm: 1, url: 'u' };
  const mem = emptyMemory();
  const va = (rios: EstacionRio[], now = NOW, m = mem, x = {}) => check(m, { ...base, ...x, now, rios });
  const fresca = (o: Partial<EstacionRio>, now: number) => est({ ...o, t: new Date(now - H).toISOString() });
  assert.equal(va([est({})]).length, 0);
  const [p] = va([est({ estado: 2, h: 6.6 })]);
  assert.match(p.title, /Río crecido: Corrientes, en nivel de alerta/);
  assert.equal(p.body, 'Viene subiendo. Alejate de la orilla y hacele caso a Defensa Civil.');
  assert.equal(va([est({ estado: 2, h: 6.7 })]).length, 0, 'no repite');
  assert.equal(va([est({ estado: 0 })], NOW + H).length, 0);
  assert.equal(va([est({ estado: 2, h: 6.5 })], NOW + 2 * H).length, 0, 'justo en el límite no avisa a cada rato');
  assert.equal(va([est({ estado: 3, h: 7.1 })], NOW + 3 * H)[0].important, true, 'sube a evacuación');
  const lejos = NOW + 48 * H;
  va([fresca({ estado: 0 }, lejos)], lejos);
  assert.equal(va([fresca({ estado: 2, h: 6.6 }, lejos + H)], lejos + H).length, 1, 'otra crecida, días después');
  assert.equal(va([est({ estado: 3 })], NOW, emptyMemory(), { lon: -60 }).length, 0);
  assert.equal(va([est({ estado: 3, t: new Date(NOW - 60 * H).toISOString() })], NOW, emptyMemory()).length, 0);
  assert.equal(va([est({ estado: 3 })], NOW, emptyMemory(), { prefs: { ...DEFAULT_PUSH_PREFS, rios: false } }).length, 0);
  // Lejos de la orilla (o sin saberlo) no se avisa; otra estación de la misma crecida no es novedad.
  for (const orillaKm of [4, Infinity, null]) assert.equal(va([est({ estado: 3 })], NOW, emptyMemory(), { orillaKm }).length, 0);
  const m2 = emptyMemory();
  assert.equal(va([est({ estado: 3 })], NOW, m2).length, 1);
  assert.equal(va([est({ estado: 3 }), est({ id: 'ina-20', nombre: 'Barranqueras', estado: 3 })], NOW + H, m2).length, 0);
  const pr = { max: 3.2, t: new Date(NOW + 9 * H).toISOString(), emitido: '', alerta: new Date(NOW + 8 * H).toISOString() };
  const s = va([est({ id: 'ina-52', nombre: 'San Fernando', rio: 'Luján', pr })], NOW, emptyMemory());
  assert.match(s[0].title, /Posible sudestada: San Fernando llegaría/);
  assert.match(s[0].body, /^Sería el \S+ \d+ a las .*\. Alejate/);
});

test('Orilla: distancia al agua en una tesela real (Corrientes), con caché', async () => {
  const tesela = readFileSync(join(import.meta.dirname, 'fixtures/rios/corrientes-z11.pbf'));
  let n = 0;
  const o = new Orilla(async (u) => {
    n++;
    if (u.endsWith('/planet')) return Buffer.from(JSON.stringify({ tiles: ['https://tiles.openfreemap.org/p/{z}/{x}/{y}.pbf'] }));
    return u.includes('/11/689/1186.pbf') ? tesela : new Uint8Array();
  });
  assert.equal(await o.km(-58.85, -27.46), 0);
  const antes = n;
  await o.km(-58.85, -27.46);
  assert.equal(n, antes);
  await assert.rejects(new Orilla(async () => { throw new Error('caído'); }).km(-58, -27));
});
