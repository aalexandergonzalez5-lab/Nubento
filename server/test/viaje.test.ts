import assert from 'node:assert/strict';
import test from 'node:test';
import { masCercana } from '../geo/buscar.ts';
import { analizar, faltantes, puntos, simplificar, via, type DatosViaje } from '../viaje/analizar.ts';
import { Rutas, decodificar, type Recorrido } from '../viaje/rutas.ts';
import { recorte } from '../../src/viaje/linea.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { WarningFeature } from '../../shared/warnings.ts';

const NOW = Date.parse('2026-12-22T15:00:00Z');
/** Recta hacia el sur de ~222 km en 2,5 h (de 31°S a 33°S). */
const R: Recorrido = { m: 222_400, s: 9000, pasos: [{ pts: [[-60, -31], [-60, -33]], m: 222_400, s: 9000, ref: 'RN 11', nombre: '' }] };
const D = (x: Partial<DatosViaje> = {}): DatosViaje => ({ now: NOW, avisos: [], tormentas: { hora: NOW, lista: [] }, rayos: [], rios: [], estaciones: [], modelos: null, lugar: () => 'Acá', ...x });
const caja = (y1: number, y2: number) => [[[-61, y1], [-59, y1], [-59, y2], [-61, y2], [-61, y1]]];
const aviso = (p: object, y1: number, y2: number) => ({ type: 'Feature', id: 1, geometry: { type: 'Polygon', coordinates: caja(y1, y2) }, properties: { kind: 'alerta', level: 'naranja', event: 'TORMENTAS', onset: null, expires: null, ...p } }) as unknown as WarningFeature;
const tormenta = (lon: number, lat: number, motion: SatStorm['motion'], signals: unknown[] = []) =>
  ({ id: 't', lon, lat, cx: lon, cy: lat, hull: [[lon - 0.1, lat - 0.1], [lon + 0.1, lat - 0.1], [lon + 0.1, lat + 0.1], [lon - 0.1, lat + 0.1]], motion, signals, flashes10: 20, perMin: 2, minC: -65, big: false }) as unknown as SatStorm;

test('puntos: reparte las rectas largas y la hora de paso', () => {
  const ps = puntos(R, 10);
  assert.equal(ps[0].km, 0);
  assert.ok(ps.length >= 23 && ps.length <= 24);
  const m = ps.find((p) => p.km === 110)!;
  assert.ok(Math.abs(m.min - 74.2) < 1 && Math.abs(m.lat + 31.99) < 0.02);
  assert.ok(Math.abs(ps.at(-1)!.min - 150) < 0.1);
});

test('una alerta cuenta solo donde está y a la hora en que se pasa', () => {
  const f = aviso({}, -32.5, -32);
  const [t] = analizar(R, NOW, D({ avisos: [f] })).tramos;
  assert.equal(t.clase, 'oficial');
  assert.ok(t.desde >= 105 && t.desde <= 120 && t.hasta >= 160 && t.hasta <= 172, `${t.desde}-${t.hasta}`);
  const vencida = aviso({ expires: new Date(NOW + 30 * 60_000).toISOString() }, -32.5, -32);
  assert.equal(analizar(R, NOW, D({ avisos: [vencida] })).tramos.length, 0);
});

test('una tormenta que se mueve se cruza con el camino, como estimación, y no más allá de 90 min', () => {
  // A 1 h de viaje se pasa por 31,8°S. La tormenta está 60 km al oeste y va al este a 60 km/h.
  const s = tormenta(-60.63, -31.8, { kmh: 60, heading: 90 } as SatStorm['motion'], [1, 2]);
  const x = analizar(R, NOW, D({ tormentas: { hora: NOW, lista: [s] } }));
  assert.equal(x.nivel, 3);
  assert.equal(x.tramos[0].clase, 'estimado');
  assert.ok(x.tramos[0].desde <= 90 && x.tramos[0].hasta >= 88);
  assert.equal(analizar(R, NOW + 5 * 3600_000, D({ tormentas: { hora: NOW, lista: [s] } })).tramos.length, 0);
  assert.equal(analizar(R, NOW, D({ tormentas: { hora: NOW, lista: [tormenta(-60, -31.8, null)] } })).tramos.length, 0);
});

test('nunca dice que es seguro, y sin datos lo dice', () => {
  const lindo = analizar(R, NOW, D());
  assert.match(lindo.texto, /no quiere decir que no haya riesgos/);
  assert.equal(analizar(R, NOW, D({ avisos: null })).titulo, 'Todavía me faltan datos');
  const f = faltantes(D({ rayos: null }), NOW + 3 * 3600_000).join(' ');
  assert.match(f, /Cortes/);
  assert.match(f, /rayos no están completos/);
  for (const t of [lindo.titulo, lindo.texto, f]) assert.doesNotMatch(t, /segur[oa]s?\b/);
});

test('línea: decodifica, simplifica, recorta y nombra', () => {
  assert.deepEqual(decodificar('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  assert.equal(simplificar([[0, 0], [0, 1], [0, 2]]).length, 2);
  const c = recorte([[-60, -31], [-60, -33]], 50, 100);
  assert.ok(Math.abs(c[0][1] + 31.45) < 0.01 && Math.abs(c.at(-1)![1] + 31.9) < 0.01);
  assert.equal(via(R), 'RN 11');
});

test('servicio de rutas: caché, un solo pedido a la vez y pausa si pide frenar', async () => {
  let n = 0, estado = 200;
  let t = NOW;
  const pedir = (async () => (n++, new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 1, duration: 1, legs: [{ steps: [{ geometry: '_p~iF~ps|U', distance: 1, duration: 1 }] }] }] }), { status: estado }))) as unknown as typeof fetch;
  const esperas: number[] = [];
  const r = new Rutas(pedir, () => t, async (ms) => void esperas.push(ms));
  const a = { lon: -60, lat: -31 }, b = { lon: -61, lat: -32 };
  await Promise.all([r.entre(a, b), r.entre(a, b)]);
  await r.entre(a, b);
  assert.equal(n, 1);
  estado = 429;
  await assert.rejects(r.entre(b, a));
  await assert.rejects(r.entre(b, a), /pausa/);
  assert.equal(n, 2);
  estado = 200;
  t += 11 * 60_000;
  await r.entre(b, a);
  assert.equal(n, 3);
  await r.entre(a, { lon: -62, lat: -33 });
  assert.ok(esperas.at(-1)! >= 1000, 'no más de un pedido por segundo');
});

test('masCercana: la localidad de un punto, y nada en el mar', () => {
  assert.ok(masCercana(-60.7, -31.63)!.km < 5);
  assert.equal(masCercana(-50, -45), null);
});
