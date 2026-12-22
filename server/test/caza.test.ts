import assert from 'node:assert/strict';
import test from 'node:test';
import { cazarAhora, cazarDia, distanciaA, mirador, ordenar, LEJOS_KM, type DatosCaza, type Pueblo } from '../caza.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { WarningFeature } from '../../shared/warnings.ts';
import type { ModelsPointResponse } from '../../shared/modelos.ts';
import { celdasRayos } from '../celdas-rayos.ts';
import { entender } from '../../src/asistente/entender.ts';

const NOW = Date.parse('2026-12-22T18:00:00Z');
const KM = 1 / 111.32;
const cos = Math.cos((35 * Math.PI) / 180);
/** Punto a tantos km al este y al norte de 35°S 62°O. */
const en = (x: number, y: number) => ({ lon: -62 + (x * KM) / cos, lat: -35 + y * KM });
const T = (x: number, y: number, o: Partial<SatStorm> = {}): SatStorm => {
  const c = en(x, y), r = 10;
  return { id: 1, ...c, cx: c.lon, cy: c.lat, hull: [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => { const q = en(x + a, y + b); return [q.lon, q.lat]; }), motion: { kmh: 40, heading: 90 }, signals: ['ot'], flashes10: 50, perMin: 5, minC: -65, big: false, cool: null, place: 'Allá', ...o } as unknown as SatStorm;
};
const P = (nombre: string, x: number, y: number, cabecera = true): Pueblo => ({ nombre, provincia: 'Buenos Aires', ...en(x, y), cabecera });
const D = (o: Partial<DatosCaza> = {}): DatosCaza => ({ now: NOW, p: en(0, 0), sat: { hora: NOW, lista: [] }, rayos: [], celdas: { hora: NOW, lista: [] }, avisos: [], modelos: null, pueblos: () => [], dia: () => true, ...o });
const con = (lista: SatStorm[], o: Partial<DatosCaza> = {}) => D({ sat: { hora: NOW, lista }, ...o });
const mir = (d: DatosCaza) => mirador(d, ordenar(d)[0]);
const acp = (x: number, y: number) => {
  const c = [[-15, -15], [15, -15], [15, 15], [-15, 15], [-15, -15]].map(([a, b]) => { const q = en(x + a, y + b); return [q.lon, q.lat]; });
  return { type: 'Feature', id: 1, geometry: { type: 'Polygon', coordinates: [c] }, properties: { kind: 'acp', level: 'desconocido', event: 'TORMENTAS FUERTES', onset: null, expires: null } } as unknown as WarningFeature;
};

test('ordena por señales; un sistema grande pesa menos', () => {
  const xs = ordenar(con([T(60, 0, { id: 1, signals: [] }), T(80, 0, { id: 2, signals: ['ot', 'uv'] }), T(70, 0, { id: 3, signals: ['ot'], big: true }), T(50, 0, { id: 4, flashes10: 0 }), T(900, 0, { id: 5 })]));
  assert.deepEqual(xs.map((x) => x.s.nube!.id), [2, 3, 1]);
});

test('si donde está ya la ve de lejos y no viene, que se quede', () => {
  const m = mir(con([T(60, 0)]));
  assert.equal(m.tipo, 'aca');
});

test('nunca manda adelante de la tormenta ni a menos del margen, aunque el lugar quede cerca', () => {
  // La tormenta está 100 km al oeste y viene al este: donde está la persona se la cruza.
  const s = T(-60, 0);
  const pueblos = [P('Adelante', 30, 0), P('Pegado', -20, 25), P('Costado', 0, 58)];
  const m = mir(con([s], { pueblos: () => pueblos }));
  assert.notEqual(m.tipo, 'aca');
  if (m.tipo === 'ir') {
    assert.equal(m.l.nombre, 'Costado');
    for (let t = 0; t <= m.min + 45; t += 5) assert.ok(distanciaA(s, m.l, t) >= LEJOS_KM, `a los ${t} min`);
  }
});

test('manda a un lugar al costado cuando la tormenta queda lejos', () => {
  const d = con([T(110, 0)], { pueblos: () => [P('Bien', 45, 0), P('Encima', 100, 0)] });
  const m = mir(d);
  assert.ok(m.tipo === 'ir' && m.l.nombre === 'Bien', JSON.stringify(m));
  const r = cazarAhora(d);
  assert.match(r.puntos!.join(' '), /Andá a Bien/);
  assert.match(r.texto!, /No te acerques más/);
  // Con un ACP, otra tormenta o rayos en ese lugar, ya no.
  assert.equal(mir({ ...d, avisos: [acp(45, 0)] }).tipo, 'no');
  assert.equal(mir({ ...d, rayos: [en(45, 10)] }).tipo, 'no');
  assert.equal(mir({ ...d, sat: { hora: NOW, lista: [...d.sat!.lista, T(45, 30, { id: 9, signals: [] })] } }).tipo, 'no');
  // Tampoco si en el medio del viaje hay algo.
  assert.equal(mir({ ...d, avisos: [acp(22, 0)] }).tipo, 'no');
});

test('sin datos, de noche, sin rumbo, con rayos encima o muy lejos no recomienda ir', () => {
  const d = con([T(110, 0)], { pueblos: () => [P('Bien', 45, 0)] });
  for (const o of [{ rayos: null }, { avisos: null }, { dia: () => false }, { rayos: [en(5, 0)] }, { avisos: [acp(0, 0)] }, { sat: { hora: NOW, lista: [T(110, 0, { motion: null })] } }, { sat: { hora: NOW, lista: [T(250, 0)] } }] as Partial<DatosCaza>[]) {
    const m = mir({ ...d, ...o });
    assert.equal(m.tipo, 'no', JSON.stringify(Object.keys(o)));
    assert.doesNotMatch(JSON.stringify(cazarAhora({ ...d, ...o })), /Andá a/);
  }
  assert.match(cazarAhora({ ...d, sat: null }).titulo, /imagen de satélite/);
  assert.match(cazarAhora(D()).titulo, /No hay tormentas/);
});

test('ningún texto dice que es seguro', () => {
  const t = JSON.stringify([cazarAhora(con([T(60, 0)])), cazarAhora(con([T(110, 0)], { pueblos: () => [P('Bien', 45, 0)] })), cazarAhora(con([T(-20, 0)]))]);
  assert.doesNotMatch(t, /segur[oa]|sin riesgo/i);
});

test('otro día: zonas por ciudad, sin repetir las pegadas', () => {
  const dia = (cape: number) => ({ date: '2026-12-23', steps: 8, cape, ship: 0.5, shear: 20, shear01: 5, lr75: 7, pwat: 40, shearStorm: 20, windex: 10, tmax: 30, tmin: 20, peakHour: 17, gust: 8, precip: 10, partes: null, fzl: 4000 });
  const modelos = (_: number, lat: number) => ({ lon: 0, lat, generatedAt: '', models: ['ecmwf', 'gfs', 'icon'].map((id) => ({ id, name: id, run: null, capeKind: 'MU', error: null, days: [dia(lat < -36 ? 0 : 3000)] })) }) as unknown as ModelsPointResponse;
  const ciudades = [{ nombre: 'A', ...en(0, 0) }, { nombre: 'A2', ...en(20, 0) }, { nombre: 'B', ...en(400, 0) }];
  const r = cazarDia(D({ modelos }), '2026-12-23', 'mañana', ciudades);
  assert.equal(r.puntos!.length, 2);
  assert.match(r.titulo, /Mañana, lo mejor a menos de 350 km: A/);
  assert.match(cazarDia(D(), '2026-12-23', 'mañana', ciudades).titulo, /No tengo pronóstico/);
});

test('un sistema grande se abre en sus celdas, y a esas no se manda a nadie', () => {
  const celda = (x: number, y: number, perMin: number) => ({ ...en(x, y), r: 10, perMin, motion: { kmh: 50, heading: 90 } });
  const s = T(120, 0, { big: true, motion: null, areaKm2: 200_000, hull: [[-60, -60], [60, -60], [60, 60], [-60, 60]].map(([a, b]) => { const q = en(140 + a, b); return [q.lon, q.lat]; }) as [number, number][] });
  const d = con([s], { celdas: { hora: NOW, lista: [celda(120, 0, 20), celda(180, 30, 10)] }, pueblos: () => [P('Bien', 45, 0)] });
  const xs = ordenar(d);
  assert.equal(xs.length, 2);
  assert.ok(Math.abs(xs[0].km - 110) < 2, String(xs[0].km));
  assert.equal(xs[0].s.adentro, true);
  assert.match(JSON.stringify(mir(d)), /sistema grande/);
  assert.doesNotMatch(JSON.stringify(cazarAhora(d)), /Andá a/);
  // Una celda sin nube fría también cuenta como peligro.
  assert.equal(mir(con([T(110, 0)], { celdas: { hora: NOW, lista: [celda(45, 20, 5)] }, pueblos: () => [P('Bien', 45, 0)] })).tipo, 'no');
});

test('celdas por rayos: las separa y les saca el rumbo; una que recién nace no tiene', () => {
  let k = 1;
  const azar = () => (k = (k * 16807) % 2147483647) / 2147483647 - 0.5;
  const fl: { lon: number; lat: number; t: number }[] = [];
  for (let m = 0; m < 30; m += 0.1) {
    // Una va al este a 60 km/h (1 km por minuto); la otra, a 100 km, está quieta hace solo 8 minutos.
    fl.push({ ...en(-m + azar() * 12, azar() * 12), t: NOW - m * 60_000 });
    if (m < 8) fl.push({ ...en(azar() * 10, 100 + azar() * 10), t: NOW - m * 60_000 });
  }
  const cs = celdasRayos(fl, NOW);
  assert.equal(cs.length, 2);
  const a = cs.find((c) => Math.abs(c.lat + 35) < 0.2)!, b = cs.find((c) => c !== a)!;
  assert.ok(Math.abs(a.motion!.kmh - 60) <= 15 && Math.abs(a.motion!.heading - 90) <= 15, JSON.stringify(a.motion));
  assert.equal(b.motion, null);
  assert.deepEqual(celdasRayos([], NOW), []);
});

test('entiende las preguntas de caza', () => {
  for (const q of ['¿Qué tormenta cazo ahora?', '¿Dónde conviene cazar mañana?', '¿Dónde voy a cazar?', '¿Cuál tormenta es más favorable?', '¿Qué tormenta tiene más potencial?', '¿Cuál tormenta sigo?', '¿Desde dónde miro la tormenta?'])
    assert.equal(entender(q, NOW, () => null).temas[0], 'potencial', q);
  assert.equal(entender('¿Viene una tormenta?', NOW, () => null).temas[0], 'tormenta');
});
